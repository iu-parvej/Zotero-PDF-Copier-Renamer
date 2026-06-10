import * as api from "../utils/api";

export function getItemsToSync(selectedItems: any[], selectedCollection: any): any[] {
  const flatItems: any[] = [];
  
  function collectFromCollection(collection: any) {
    const childItems = collection.getChildItems();
    for (const item of childItems) {
      if (item.isRegularItem()) {
        flatItems.push(item);
      }
    }
    const subCols = collection.getChildCollections();
    for (const subCol of subCols) {
      collectFromCollection(subCol);
    }
  }
  
  if (selectedItems && selectedItems.length > 0) {
    for (const item of selectedItems) {
      if (item.isRegularItem()) {
        flatItems.push(item);
      }
    }
  } else if (selectedCollection) {
    collectFromCollection(selectedCollection);
  }
  
  return flatItems;
}

export function openSyncDialog() {
  const zoteroPane = Zotero.getActiveZoteroPane();
  if (!zoteroPane) {
    Zotero.getMainWindow().alert("No active Zotero pane found.");
    return;
  }
  
  const selectedItems = zoteroPane.getSelectedItems();
  const selectedCollection = zoteroPane.getSelectedCollection();
  
  const flatItems = getItemsToSync(selectedItems, selectedCollection);
  
  if (flatItems.length === 0) {
    Zotero.getMainWindow().alert("No papers selected or found in the selected collection to sync.");
    return;
  }
  
  // Verify configuration
  const { serverUrl, apiToken } = api.getPreferences();
  if (!serverUrl || !apiToken) {
    const confirmed = Zotero.getMainWindow().confirm(
      "Research OS Sync has not been configured yet.\n\nWould you like to open Settings now to add your credentials?"
    );
    if (confirmed) {
      (Zotero.PreferencePanes as any).open(addon.data.config.addonID);
    }
    return;
  }
  
  // Open dialog
  const mainWin = Zotero.getMainWindow();
  const dialogUrl = `chrome://${addon.data.config.addonRef}/content/dialog.xhtml`;
  
  mainWin.openDialog(
    dialogUrl,
    "researchossync-sync-dialog",
    "chrome,centerscreen,resizable=yes,width=550,height=500",
    {
      Zotero,
      addon,
      items: flatItems,
      api
    }
  );
}
