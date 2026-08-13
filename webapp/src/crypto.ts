import * as forge from 'node-forge';

/**
 * Node-Forge Crypto Engine for Bitwarden Hardware Bridge
 * 
 * Replaces window.crypto.subtle because the WebCrypto API is
 * blocked in insecure HTTP contexts (which the ESP32 serves over its AP).
 */

function stringToUint8Array(str: string): Uint8Array {
  const arr = new Uint8Array(str.length);
  for(let i=0; i<str.length; i++) arr[i] = str.charCodeAt(i);
  return arr;
}

function uint8ArrayToString(arr: Uint8Array): string {
  let str = '';
  for(let i=0; i<arr.length; i++) str += String.fromCharCode(arr[i]);
  return str;
}

export function getHardwareKeyFromHex(hex: string | undefined | null): Uint8Array | null {
  if (!hex || hex.length !== 64) return null;
  const arr = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    arr[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

/**
 * Encrypt credential text with AES-256-GCM.
 * Packs output into binary buffer: [12-byte IV][Ciphertext + 16-byte Auth Tag]
 */
export async function encryptPayload(plaintext: string, keyBytes: Uint8Array): Promise<Uint8Array> {
  const keyStr = uint8ArrayToString(keyBytes);
  const ivBytes = new Uint8Array(12);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(ivBytes);
  } else {
    // Fallback if completely unavailable
    for (let i = 0; i < 12; i++) ivBytes[i] = Math.floor(Math.random() * 256);
  }
  
  const ivStr = uint8ArrayToString(ivBytes);
  
  const cipher = forge.cipher.createCipher('AES-GCM', keyStr);
  cipher.start({ iv: ivStr });
  cipher.update(forge.util.createBuffer(forge.util.encodeUtf8(plaintext)));
  cipher.finish();
  
  const ciphertext = stringToUint8Array(cipher.output.getBytes());
  const tag = stringToUint8Array(cipher.mode.tag.getBytes());
  
  const packet = new Uint8Array(ivBytes.length + ciphertext.length + tag.length);
  packet.set(ivBytes, 0);
  packet.set(ciphertext, ivBytes.length);
  packet.set(tag, ivBytes.length + ciphertext.length);
  
  return packet;
}

export async function deriveMasterPasswordHash(email: string, masterPassword: string): Promise<{ hash: string; masterKeyBits: ArrayBuffer }> {
  return new Promise((resolve, reject) => {
    // Step 1: masterKeyBits (PBKDF2-HMAC-SHA256, 600000 iter)
    // Use async pbkdf2 to prevent locking up the browser
    forge.pkcs5.pbkdf2(
      forge.util.encodeUtf8(masterPassword),
      forge.util.encodeUtf8(email.toLowerCase()),
      600000,
      32,
      forge.md.sha256.create(),
      (err, masterKeyStr) => {
        if (err) return reject(err);
        
        // Step 2: hash (PBKDF2-HMAC-SHA256, 1 iter)
        forge.pkcs5.pbkdf2(
          masterKeyStr,
          forge.util.encodeUtf8(masterPassword),
          1,
          32,
          forge.md.sha256.create(),
          (err2, hashStr) => {
            if (err2) return reject(err2);
            
            const masterKeyBytes = stringToUint8Array(masterKeyStr);
            resolve({ 
              hash: forge.util.encode64(hashStr), 
              masterKeyBits: masterKeyBytes.buffer as ArrayBuffer 
            });
          }
        );
      }
    );
  });
}

export async function getSymmetricKey(masterKeyBits: ArrayBuffer, profileKeyStr: string): Promise<ArrayBuffer> {
  const masterKeyBytes = new Uint8Array(masterKeyBits);
  const masterKeyStr = uint8ArrayToString(masterKeyBytes);
  
  // HKDF Expand equivalent using HMAC directly
  // hmac(masterKey, 'enc' + 0x01)
  const hmac = forge.hmac.create();
  hmac.start('sha256', masterKeyStr);
  const info = forge.util.encodeUtf8('enc');
  hmac.update(info + String.fromCharCode(1));
  const encKeyStr = hmac.digest().getBytes();
  
  const parts = profileKeyStr.split('|');
  const typeIv = parts[0].split('.');
  const ivStr = forge.util.decode64(typeIv[1]);
  const ctStr = forge.util.decode64(parts[1]);
  
  const decipher = forge.cipher.createDecipher('AES-CBC', encKeyStr);
  decipher.start({ iv: ivStr });
  decipher.update(forge.util.createBuffer(ctStr));
  if (!decipher.finish()) {
    throw new Error('Symmetric key decryption failed');
  }
  
  const symKeyStr = decipher.output.getBytes();
  return stringToUint8Array(symKeyStr).buffer as ArrayBuffer;
}

export async function decryptString(encStr: string | null | undefined, symKey: ArrayBuffer): Promise<string> {
  if (!encStr || !encStr.includes('|')) return encStr || '';
  try {
    const symKeyBytes = new Uint8Array(symKey).slice(0, 32);
    const symKeyStr = uint8ArrayToString(symKeyBytes);
    
    const parts = encStr.split('|');
    const typeIv = parts[0].split('.');
    const ivStr = forge.util.decode64(typeIv[1]);
    const ctStr = forge.util.decode64(parts[1]);
    
    const decipher = forge.cipher.createDecipher('AES-CBC', symKeyStr);
    decipher.start({ iv: ivStr });
    decipher.update(forge.util.createBuffer(ctStr));
    if (!decipher.finish()) {
      throw new Error('String decryption failed');
    }
    
    return forge.util.decodeUtf8(decipher.output.getBytes());
  } catch (e) {
    return `[Decryption Failed: ${encStr.slice(0, 20)}...]`;
  }
}
