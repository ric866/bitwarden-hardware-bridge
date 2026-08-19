/**
 * WebCrypto Engine for VaultNode
 * 
 * Replaces node-forge with the native browser WebCrypto API for massive
 * performance gains now that the WebApp runs in a Secure Context (HTTPS).
 */

function stringToUint8Array(str: string): Uint8Array {
  const arr = new Uint8Array(str.length);
  for(let i=0; i<str.length; i++) arr[i] = str.charCodeAt(i);
  return arr;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

/**
 * Encrypt credential text with AES-256-GCM.
 * Packs output into binary buffer: [12-byte IV][Ciphertext + 16-byte Auth Tag]
 */
export async function encryptPayload(plaintext: string, keyBytes: Uint8Array): Promise<Uint8Array> {
  const ivBytes = new Uint8Array(12);
  window.crypto.getRandomValues(ivBytes);
  
  const key = await window.crypto.subtle.importKey(
    'raw',
    keyBytes as any,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  
  const encodedText = new TextEncoder().encode(plaintext);
  
  // encrypt returns ciphertext + tag appended automatically in WebCrypto
  const encrypted = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes as any, tagLength: 128 },
    key,
    encodedText as any
  );
  
  const encryptedBytes = new Uint8Array(encrypted);
  
  const packet = new Uint8Array(ivBytes.length + encryptedBytes.length);
  packet.set(ivBytes, 0);
  packet.set(encryptedBytes, ivBytes.length);
  
  return packet;
}

export async function deriveMasterPasswordHash(email: string, masterPassword: string): Promise<{ hash: string; masterKeyBits: ArrayBuffer }> {
  const encoder = new TextEncoder();
  const passBytes = encoder.encode(masterPassword);
  const saltBytes = encoder.encode(email.toLowerCase());
  
  const baseKey = await window.crypto.subtle.importKey(
    'raw', passBytes as any, { name: 'PBKDF2' }, false, ['deriveKey', 'deriveBits']
  );
  
  const masterKeyBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as any,
      iterations: 600000,
      hash: 'SHA-256'
    },
    baseKey,
    256 // 32 bytes
  );
  
  const masterKeyCrypto = await window.crypto.subtle.importKey(
    'raw', masterKeyBits, { name: 'PBKDF2' }, false, ['deriveBits']
  );
  
  const hashBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: passBytes as any,
      iterations: 1,
      hash: 'SHA-256'
    },
    masterKeyCrypto,
    256 // 32 bytes
  );
  
  return {
    hash: uint8ArrayToBase64(new Uint8Array(hashBits)),
    masterKeyBits: masterKeyBits
  };
}

export async function getSymmetricKey(masterKeyBits: ArrayBuffer, profileKeyStr: string): Promise<ArrayBuffer> {
  const parts = profileKeyStr.split('|');
  const typeIv = parts[0].split('.');
  const encType = parseInt(typeIv[0], 10);
  const ivStr = typeIv[1];
  const ctStr = parts[1];

  let actualEncKeyBits = masterKeyBits;
  if (encType === 2) {
    const masterKey = await window.crypto.subtle.importKey(
      'raw', masterKeyBits, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const info = new TextEncoder().encode('enc\x01');
    actualEncKeyBits = await window.crypto.subtle.sign('HMAC', masterKey, info as any);
  }

  const encKey = await window.crypto.subtle.importKey(
    'raw', actualEncKeyBits, { name: 'AES-CBC' }, false, ['decrypt']
  );

  const ivBytes = base64ToUint8Array(ivStr);
  const ctBytes = base64ToUint8Array(ctStr);

  const symKeyBits = await window.crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: ivBytes as any },
    encKey,
    ctBytes.buffer as ArrayBuffer
  );

  return symKeyBits;
}

export async function decryptString(encStr: string | null | undefined, symKey: ArrayBuffer): Promise<string> {
  if (!encStr || !encStr.includes('|')) return encStr || '';
  try {
    const symKeyBytes = new Uint8Array(symKey).slice(0, 32);
    const key = await window.crypto.subtle.importKey(
      'raw', symKeyBytes as any, { name: 'AES-CBC' }, false, ['decrypt']
    );
    
    const parts = encStr.split('|');
    const typeIv = parts[0].split('.');
    const ivStr = typeIv[1];
    const ctStr = parts[1];
    
    const ivBytes = base64ToUint8Array(ivStr);
    const ctBytes = base64ToUint8Array(ctStr);
    
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-CBC', iv: ivBytes as any },
      key,
      ctBytes.buffer as ArrayBuffer
    );
    
    return new TextDecoder().decode(decrypted);
  } catch (e) {
    return `[Decryption Failed: ${encStr.slice(0, 20)}...]`;
  }
}

export async function decryptBuffer(encStr: string | null | undefined, symKey: ArrayBuffer): Promise<Uint8Array | null> {
  if (!encStr || !encStr.includes('|')) return null;
  try {
    const symKeyBytes = new Uint8Array(symKey).slice(0, 32);
    const key = await window.crypto.subtle.importKey(
      'raw', symKeyBytes as any, { name: 'AES-CBC' }, false, ['decrypt']
    );
    
    const parts = encStr.split('|');
    const typeIv = parts[0].split('.');
    const ivStr = typeIv[1];
    const ctStr = parts[1];
    
    const ivBytes = base64ToUint8Array(ivStr);
    const ctBytes = base64ToUint8Array(ctStr);
    
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-CBC', iv: ivBytes as any },
      key,
      ctBytes.buffer as ArrayBuffer
    );
    
    return new Uint8Array(decrypted);
  } catch (e) {
    return null;
  }
}

export async function decryptRsaBuffer(encStr: string | null | undefined, rsaPrivateKey: CryptoKey): Promise<Uint8Array | null> {
  if (!encStr || !encStr.includes('.')) return null;
  try {
    const parts = encStr.split('.');
    const encType = parseInt(parts[0], 10);
    // For types 3, 4, 5, 6, the ciphertext is the part after the dot. (If there are pipes, it's just the first pipe part, or the whole thing)
    // Actually, type 3 and 4 format is usually `3.ciphertext` or `4.ciphertext`
    let ctStr = parts[1];
    if (ctStr.includes('|')) {
      ctStr = ctStr.split('|')[0];
    }
    const ctBytes = base64ToUint8Array(ctStr);
    
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      rsaPrivateKey,
      ctBytes.buffer as ArrayBuffer
    );
    
    return new Uint8Array(decrypted);
  } catch (e) {
    return null;
  }
}

export async function decryptRsaBufferExtended(encStr: string | null | undefined, rsaPrivateKey: CryptoKey): Promise<Uint8Array | null> {
  const decrypted = await decryptRsaBuffer(encStr, rsaPrivateKey);
  if (!decrypted) return null;
  // If the decrypted bytes are actually a UTF-8 string containing Base64, decode it!
  try {
    const text = new TextDecoder().decode(decrypted);
    // Check if it looks like Base64 (only valid b64 chars)
    if (/^[A-Za-z0-9+/=]+$/.test(text)) {
      return base64ToUint8Array(text);
    }
  } catch(e) {
    // Not valid UTF-8
  }
  return decrypted;
}
