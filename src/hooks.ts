declare const addon: any;
declare const ztoolkit: any;
declare const rootURI: string;
declare const Services: any;
declare const Components: any;
declare const PathUtils: any;
declare const IOUtils: any;
declare const ChromeUtils: any;

async function onStartup() {
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ]);

  await Promise.all(
    Zotero.getMainWindows().map((win) => onMainWindowLoad(win)),
  );

  addon.data.initialized = true;
  Zotero.debug("Zotero Attachment Copy: Startup completed");
}

async function onMainWindowLoad(win: _ZoteroTypes.MainWindow): Promise<void> {
  // Register menu item on the individual library items context menu
  ztoolkit.Menu.register("item", {
    tag: "menuitem",
    id: "zotero-itemmenu-attachmentcopy",
    label: "Copy Attachments to Folder...",
    commandListener: (ev: any) => {
      handleCopyAttachments().catch((err) => {
        Zotero.logError(err);
        win.alert("Zotero Attachment Copy Error: " + err.message);
      });
    },
    icon: `chrome://${addon.data.config.addonRef}/content/icons/favicon@0.5x.png`,
  });
  Zotero.debug("Zotero Attachment Copy: Menu item registered");
}

async function onMainWindowUnload(win: Window): Promise<void> {
  ztoolkit.unregisterAll();
}

function onShutdown(): void {
  ztoolkit.unregisterAll();
  addon.data.alive = false;
  // @ts-expect-error - Plugin instance is not typed
  delete Zotero[addon.data.config.addonInstance];
}

async function handleCopyAttachments() {
  let importedServices: any;
  let importedPathUtils: any;
  let importedIOUtils: any;
  
  try {
    importedServices = ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs").Services;
    importedPathUtils = ChromeUtils.importESModule("resource://gre/modules/PathUtils.sys.mjs").PathUtils;
    importedIOUtils = ChromeUtils.importESModule("resource://gre/modules/IOUtils.sys.mjs").IOUtils;
  } catch (err: any) {
    Zotero.logError(err);
    importedServices = typeof Services !== 'undefined' ? Services : null;
    importedPathUtils = typeof PathUtils !== 'undefined' ? PathUtils : null;
    importedIOUtils = typeof IOUtils !== 'undefined' ? IOUtils : null;
  }

  // 1. Get Zotero pane and main window
  const pane = Zotero.getActiveZoteroPane();
  if (!pane) {
    Zotero.logError(new Error("Zotero Attachment Copy: ZoteroPane is not active."));
    return;
  }
  
  const window = pane.window || Zotero.getMainWindow() || (importedServices ? importedServices.wm.getMostRecentWindow("navigator:browser") : null);
  if (!window) {
    Zotero.logError(new Error("Zotero Attachment Copy: Main window not found."));
    return;
  }

  const items = pane.getSelectedItems();
  if (!items || items.length === 0) {
    window.alert("Please select at least one paper reference.");
    return;
  }
  
  const regularItems = items.filter(item => item.isRegularItem());
  if (regularItems.length === 0) {
    window.alert("Please select reference items (attachments or notes cannot be copied directly).");
    return;
  }

  try {
    // 2. Open Folder Picker
    const fp = Components.classes["@mozilla.org/filepicker;1"]
                 .createInstance(Components.interfaces.nsIFilePicker);
    try {
      // @ts-expect-error - browsingContext is present on Gecko 125+ / Zotero 9+
      fp.init(window.browsingContext, "Select Destination Folder", Components.interfaces.nsIFilePicker.modeGetFolder);
    } catch (e) {
      fp.init(window, "Select Destination Folder", Components.interfaces.nsIFilePicker.modeGetFolder);
    }

    fp.open(async (result: number) => {
      try {
        if (result !== Components.interfaces.nsIFilePicker.returnOK) {
          return;
        }

        const folder = fp.file;
        const destPath = folder.path;
        Zotero.debug("Zotero Attachment Copy: Chosen destination path: " + destPath);

        // 3. Initialize Progress Window
        const pw = new Zotero.ProgressWindow({ closeOnClick: true });
        pw.closeOnClick = true;
        pw.changeHeadline("Copying PDF Attachments...");
        
        // Add a clean graphical progress bar
        const itemProgress = new pw.ItemProgress(
          "chrome://zotero/skin/zotero_z_32px.png",
          "Preparing selected items..."
        );
        
        pw.show();

        let totalCopied = 0;
        let totalFailed = 0;
        const totalPapers = regularItems.length;

        // Iterate through selected papers
        for (let i = 0; i < totalPapers; i++) {
          const item = regularItems[i];
          const title = item.getField('title') || 'Untitled';
          const sanitizedTitle = sanitizeFileName(title);

          // Update live progress bar and description text dynamically
          const pct = Math.round((i / totalPapers) * 100);
          itemProgress.setProgress(pct);
          itemProgress.setText(`Copying ${i + 1} of ${totalPapers}: ${title}`);

          try {
            const attachmentIDs = item.getAttachments();
            if (!attachmentIDs || attachmentIDs.length === 0) {
              continue;
            }

            const attachments = Zotero.Items.get(attachmentIDs).filter((x: any): x is any => !!x);
            const pdfAttachments = attachments.filter(att => att.isPDFAttachment());

            if (pdfAttachments.length === 0) {
              continue;
            }

            for (let j = 0; j < pdfAttachments.length; j++) {
              const att = pdfAttachments[j];
              const srcPath = await att.getFilePathAsync();

              if (!srcPath || !(await importedIOUtils.exists(srcPath))) {
                pw.addDescription(`Failed: ${title} (PDF file not found)`);
                totalFailed++;
                continue;
              }

              // Determine destination file name
              let destFileName = sanitizedTitle + ".pdf";
              if (pdfAttachments.length > 1) {
                destFileName = `${sanitizedTitle}_(${j + 1}).pdf`;
              }

              let finalDestPath = importedPathUtils.join(destPath, destFileName);

              // Avoid overwriting by checking if file already exists
              let overwriteCount = 0;
              while (await importedIOUtils.exists(finalDestPath)) {
                overwriteCount++;
                if (pdfAttachments.length > 1) {
                  destFileName = `${sanitizedTitle}_(${j + 1}_${overwriteCount}).pdf`;
                } else {
                  destFileName = `${sanitizedTitle}_(${overwriteCount}).pdf`;
                }
                finalDestPath = importedPathUtils.join(destPath, destFileName);
              }

              // Copy file using modern IOUtils.copy
              Zotero.debug(`Zotero Attachment Copy: Copying from "${srcPath}" to "${finalDestPath}"`);
              await importedIOUtils.copy(srcPath, finalDestPath);
              totalCopied++;
            }
          } catch (err: any) {
            Zotero.logError(err);
            pw.addDescription(`Failed: ${title} - ${err.message}`);
            totalFailed++;
          }
        }

        // Complete progress display
        pw.changeHeadline("Copy Completed!");
        itemProgress.setProgress(100);
        itemProgress.setText(`Successfully copied ${totalCopied} PDF(s).`);
        
        if (totalFailed > 0) {
          pw.addDescription(`Failed or missing: ${totalFailed} PDF(s).`);
        }
        
        // Auto-close after 5 seconds (5000 ms) using both Zotero and JS timers
        pw.startCloseTimer(5000);
        setTimeout(() => {
          try {
            pw.close();
          } catch (e) {
            // Ignore if already closed
          }
        }, 5000);
      } catch (innerErr: any) {
        Zotero.logError(innerErr);
        window.alert("Zotero Attachment Copy: Copying failed - " + innerErr.message);
      }
    });
  } catch (e: any) {
    Zotero.logError(e);
    window.alert("Zotero Attachment Copy: Folder picker failed - " + e.message);
  }
}

function sanitizeFileName(title: string): string {
  if (!title) return 'Untitled';
  // Replace invalid characters on Windows/macOS/Linux: \ / : * ? " < > |
  let sanitized = title.replace(/[\/\\:*?"<>|]/g, "_").trim();
  // Trim length to avoid OS limits (keep filename under 120 characters)
  if (sanitized.length > 120) {
    sanitized = sanitized.substring(0, 120).trim();
  }
  return sanitized || 'Untitled';
}

async function onNotify(
  event: string,
  type: string,
  ids: Array<string | number>,
  extraData: { [key: string]: any },
) {
  // Global notify handler
}

async function onPrefsEvent(type: string, data: { [key: string]: any }) {
  // Preferences pane events handler
}

function onShortcuts(type: string) {
  // Keyboard shortcut dispatcher
}

function onDialogEvents(type: string) {
  // Dialog events dispatcher
}

export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onNotify,
  onPrefsEvent,
  onShortcuts,
  onDialogEvents,
};
