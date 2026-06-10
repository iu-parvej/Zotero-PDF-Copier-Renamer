import { encryptPayload, decryptPayload } from "./crypto";

export function getPreferences() {
  const serverUrl = Zotero.Prefs.get("extensions.zotero.researchossync.serverUrl") as string || "http://localhost:3000";
  const apiToken = Zotero.Prefs.get("extensions.zotero.researchossync.apiToken") as string || "";
  return { serverUrl, apiToken };
}

async function handleResponseError(response: Response, apiToken: string): Promise<never> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed.payload && parsed.iv) {
      const decryptedStr = await decryptPayload(parsed.payload, parsed.iv, apiToken);
      let errorMsg = decryptedStr;
      try {
        const decryptedObj = JSON.parse(decryptedStr);
        errorMsg = decryptedObj.error || errorMsg;
      } catch (e) {}
      throw new Error(`Server returned ${response.status}: ${errorMsg}`);
    }
  } catch (e: any) {
    if (e.message && e.message.startsWith("Server returned")) {
      throw e;
    }
  }
  throw new Error(`Server returned ${response.status}: ${text}`);
}

export async function sendEncryptedRequest(path: string, body: any): Promise<any> {
  const { serverUrl, apiToken } = getPreferences();
  if (!apiToken) throw new Error("API Token is missing. Configure settings first.");
  
  // 1. Encrypt body
  const encrypted = await encryptPayload(JSON.stringify(body), apiToken);
  
  // 2. Fetch
  const url = `${serverUrl.replace(/\/$/, "")}${path}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiToken}`
    },
    body: JSON.stringify(encrypted)
  });
  
  if (!response.ok) {
    await handleResponseError(response, apiToken);
  }
  
  // 3. Decrypt response
  const responseJson: any = await response.json();
  if (!responseJson.payload || !responseJson.iv) {
    return responseJson; // In case server returned unencrypted (e.g. error)
  }
  
  const decryptedStr = await decryptPayload(responseJson.payload, responseJson.iv, apiToken);
  return JSON.parse(decryptedStr);
}

export async function sendEncryptedGetRequest(path: string): Promise<any> {
  const { serverUrl, apiToken } = getPreferences();
  if (!apiToken) throw new Error("API Token is missing. Configure settings first.");
  
  const url = `${serverUrl.replace(/\/$/, "")}${path}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${apiToken}`
    }
  });
  
  if (!response.ok) {
    await handleResponseError(response, apiToken);
  }
  
  const responseJson: any = await response.json();
  if (!responseJson.payload || !responseJson.iv) {
    return responseJson;
  }
  
  const decryptedStr = await decryptPayload(responseJson.payload, responseJson.iv, apiToken);
  return JSON.parse(decryptedStr);
}

export async function uploadPdf(fileBlob: Blob, filename: string): Promise<{ url: string; filename: string }> {
  const { serverUrl, apiToken } = getPreferences();
  if (!apiToken) throw new Error("API Token is missing. Configure settings first.");
  
  const formData = new (Zotero.getMainWindow() as any).FormData();
  formData.append("pdf", fileBlob, filename);
  
  const url = `${serverUrl.replace(/\/$/, "")}/api/extension/upload-pdf`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiToken}`
    },
    body: formData
  });
  
  if (!response.ok) {
    await handleResponseError(response, apiToken);
  }
  
  const responseJson: any = await response.json();
  if (!responseJson.payload || !responseJson.iv) {
    return responseJson;
  }
  
  const decryptedStr = await decryptPayload(responseJson.payload, responseJson.iv, apiToken);
  return JSON.parse(decryptedStr);
}
