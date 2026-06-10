export async function deriveKey(token: string): Promise<any> {
  const encoder = new TextEncoder();
  const data = encoder.encode(token);
  // Hash the token with SHA-256 to get 32 bytes key
  const hash = await crypto.subtle.digest('SHA-256', data);
  return await crypto.subtle.importKey(
    'raw',
    hash,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayload(plainText: string, token: string): Promise<{ payload: string; iv: string }> {
  const key = await deriveKey(token);
  // Generate random 12-byte IV
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const encodedData = encoder.encode(plainText);
  
  // Encrypt data
  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as any
    },
    key as any,
    encodedData
  );
  
  // Convert ArrayBuffers to base64
  const payloadBase64 = arrayBufferToBase64(ciphertextBuffer);
  const ivBase64 = arrayBufferToBase64(iv.buffer);
  
  return {
    payload: payloadBase64,
    iv: ivBase64
  };
}

export async function decryptPayload(payloadBase64: string, ivBase64: string, token: string): Promise<string> {
  const key = await deriveKey(token);
  const iv = base64ToArrayBuffer(ivBase64);
  const ciphertextBuffer = base64ToArrayBuffer(payloadBase64);
  
  // Decrypt data
  const decryptedBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv as any
    },
    key as any,
    ciphertextBuffer
  );
  
  const decoder = new TextDecoder();
  return decoder.decode(decryptedBuffer);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return globalThis.btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = globalThis.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

