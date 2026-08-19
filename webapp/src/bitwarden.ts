import { BitwardenVaultItem, BitwardenFolder, HardwareTransmissionMode } from './types';
import { deriveMasterPasswordHash, getSymmetricKey, decryptString, decryptBuffer, decryptRsaBuffer, decryptRsaBufferExtended, base64ToUint8Array } from './crypto';
import { TOTP } from 'totp-generator';

const DEBUG_VAULT = false;

export interface VaultData {
  folders: BitwardenFolder[];
  items: BitwardenVaultItem[];
}

export const EMPTY_VAULT_DATA: VaultData = { folders: [], items: [] };


export function parseBitwardenJson(jsonText: string): VaultData {
  try {
    const data = JSON.parse(jsonText);
    const foldersRaw = data.folders || [];
    const itemsRaw = data.items || data.ciphers || [];
    
    const folders = foldersRaw.map((f: any) => ({
      id: f.id,
      name: f.name || 'Unnamed Folder'
    }));

    const items: BitwardenVaultItem[] = [];
    itemsRaw.forEach((item: any, idx: number) => {
      const login = item.login || {};
      const uri = login.uris?.[0]?.uri || item.uri || '';
      items.push({
        id: item.id || `imported-${idx}`,
        folderId: item.folderId || null,
        name: item.name || 'Unnamed Credential',
        uri: uri,
        username: login.username || '',
        encryptedPassword: login.password || '',
        totp: login.totp || ''
      });
    });

    return { folders, items };

  } catch (err: any) {
    throw new Error(`Failed to parse Bitwarden JSON vault: ${err.message}`);
  }
}

export async function syncBitwardenVaultApi(
  env: string,
  serverUrl: string,
  useProxy: boolean,
  email: string,
  masterPassword: string,
  totpCode?: string,
  onProgress?: (msg: string) => void
): Promise<VaultData> {
  let targetDomain = serverUrl.trim().replace(/\/+$/, '');
  let spoofOrigin = targetDomain;

  if (env === 'bitwarden.eu') {
    targetDomain = 'https://bitwarden.eu';
    spoofOrigin = 'https://vault.bitwarden.eu';
  } else if (env === 'bitwarden.com') {
    targetDomain = 'https://bitwarden.com';
    spoofOrigin = 'https://vault.bitwarden.com';
  } else if (targetDomain && !targetDomain.startsWith('http')) {
    targetDomain = 'https://' + targetDomain;
    spoofOrigin = targetDomain;
  }

  const identityEndpoint = env === 'custom' 
    ? `${targetDomain}/identity/connect/token` 
    : `https://identity.${targetDomain.replace('https://', '')}/connect/token`;

  const syncEndpoint = env === 'custom' 
    ? `${targetDomain}/api/sync` 
    : `https://api.${targetDomain.replace('https://', '')}/sync`;

  const reqHeaders: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', 'Bitwarden-Client-Version': '2024.1.0' };
  let finalTokenEndpoint = identityEndpoint;
  let finalSyncEndpoint = syncEndpoint;
  let syncProxyTarget = targetDomain;

  if (useProxy) {
    try {
      const iUrl = new URL(identityEndpoint);
      finalTokenEndpoint = `/proxy${iUrl.pathname}`;
      reqHeaders['X-Proxy-Target'] = `${iUrl.protocol}//${iUrl.host}`;

      const sUrl = new URL(syncEndpoint);
      finalSyncEndpoint = `/proxy${sUrl.pathname}`;
      syncProxyTarget = `${sUrl.protocol}//${sUrl.host}`;
    } catch(e) {
      finalTokenEndpoint = '/proxy/identity/connect/token';
      finalSyncEndpoint = '/proxy/api/sync';
      reqHeaders['X-Proxy-Target'] = targetDomain;
      syncProxyTarget = targetDomain;
    }
    reqHeaders['X-Proxy-Origin'] = spoofOrigin;
  }

  const { hash: passwordHash, masterKeyBits } = await deriveMasterPasswordHash(email, masterPassword);

  const bodyParams = new URLSearchParams();
  bodyParams.append('grant_type', 'password');
  bodyParams.append('username', email);
  bodyParams.append('password', passwordHash);
  bodyParams.append('scope', 'api offline_access');
  bodyParams.append('client_id', 'web');
  bodyParams.append('deviceIdentifier', 'webapp-bridge');
  bodyParams.append('deviceName', 'Web App Bridge');
  bodyParams.append('deviceType', '9');
  
  if (totpCode) {
    bodyParams.append('twoFactorProvider', '0'); // 0 = Authenticator, but this often works for Email 2FA too.
    bodyParams.append('twoFactorToken', totpCode);
  }

  if (onProgress) onProgress('Authenticating with server...');
  const tokenRes = await fetch(finalTokenEndpoint, {
    method: 'POST',
    headers: reqHeaders,
    body: bodyParams.toString()
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    let errMsg = errText || 'Invalid credentials or server URL';
    try {
      const errJson = JSON.parse(errText);
      if (
        errJson.error === 'TwoFactorRequired' || 
        errJson.error === 'two_factor_required' ||
        (errJson.error === 'invalid_grant' && errJson.error_description === 'Two factor required.') ||
        (errText && errText.toLowerCase().includes('two factor'))
      ) {
        throw new Error('2FA_REQUIRED');
      }
      if (errJson.error_description) {
        errMsg = errJson.error_description;
      }
    } catch (e) {
      if (e instanceof Error && e.message === '2FA_REQUIRED') throw e;
    }
    throw new Error(`Bitwarden login failed (${tokenRes.status}): ${errMsg}`);
  }

  const tokenData = await tokenRes.json();
  const accessToken = tokenData.access_token;

  if (onProgress) onProgress('Downloading vault data...');
  const syncRes = await fetch(finalSyncEndpoint, {
    headers: { 
      Authorization: `Bearer ${accessToken}`, 'Bitwarden-Client-Version': '2024.1.0', 
      ...(useProxy ? { 'X-Proxy-Target': syncProxyTarget, 'X-Proxy-Origin': spoofOrigin } : {}) 
    }
  });

  if (!syncRes.ok) {
    throw new Error(`Failed to sync Bitwarden vault (${syncRes.status})`);
  }

  const syncData = await syncRes.json();
  
  const cacheLocalCheckbox = document.getElementById('bw-cache-local') as HTMLInputElement;
  if (cacheLocalCheckbox && cacheLocalCheckbox.checked) {
    localStorage.setItem('bw_cached_vault', JSON.stringify(syncData));
    localStorage.setItem('bw_cached_vault_email', email);
  } else if (cacheLocalCheckbox && !cacheLocalCheckbox.checked) {
    localStorage.removeItem('bw_cached_vault');
    localStorage.removeItem('bw_cached_vault_email');
  }
  
  return await decryptVaultData(syncData, masterKeyBits, onProgress);
}

export async function decryptVaultData(syncData: any, masterKeyBits: ArrayBuffer, onProgress?: (msg: string) => void): Promise<VaultData> {

  if (onProgress) onProgress('Decrypting items locally...');
  let symKey: ArrayBuffer | null = null;
  if (syncData.profile && syncData.profile.key) {
    try {
      symKey = await getSymmetricKey(masterKeyBits, syncData.profile.key);
      const bytes = new Uint8Array(symKey);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      
      // Store in sessionStorage so it survives a refresh, but is wiped when the tab closes.
      sessionStorage.setItem('bw_session_key', btoa(binary));
      
      const timeoutSelect = document.getElementById('bw-lock-timeout') as HTMLSelectElement;
      if (timeoutSelect) {
        sessionStorage.setItem('bw_lock_timeout', timeoutSelect.value);
      }
    } catch (e) {
      console.error("Failed to decrypt profile key", e);
    }
  }

  const foldersRaw = syncData.folders || syncData.Folders || syncData.profile?.folders || [];
  const folders = [];
  for (const f of foldersRaw) {
    let folderName = f.name || f.Name || 'Unnamed Folder';
    if (symKey && folderName.includes('|')) {
      folderName = await decryptString(folderName, symKey);
    }
    folders.push({
      id: f.id || f.Id,
      name: folderName
    });
  }

  const orgKeys: Record<string, ArrayBuffer> = {};
  let orgStatus = "OK";
  if (!syncData.profile?.privateKey && !syncData.profile?.PrivateKey) orgStatus = "NO_PRIVATE_KEY";

  const rawPrivateKey = syncData.profile?.privateKey || syncData.profile?.PrivateKey;
  if (symKey && rawPrivateKey) {
    try {
      const pkBytes = await decryptBuffer(rawPrivateKey, symKey);
      if (!pkBytes) orgStatus = "DECRYPT_BUFFER_FAILED";
      else {
        let rsaPrivateKeySha256: CryptoKey | null = null;
        let rsaPrivateKeySha1: CryptoKey | null = null;
        rsaPrivateKeySha256 = await window.crypto.subtle.importKey(
          'pkcs8', pkBytes.buffer as ArrayBuffer, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']
        ).catch(() => null);
        rsaPrivateKeySha1 = await window.crypto.subtle.importKey(
          'pkcs8', pkBytes.buffer as ArrayBuffer, { name: 'RSA-OAEP', hash: 'SHA-1' }, false, ['decrypt']
        ).catch(() => null);
        
        if (!rsaPrivateKeySha256 && !rsaPrivateKeySha1) orgStatus = "IMPORT_KEY_FAILED";
        else {

          const orgs = syncData.profile.organizations || syncData.profile.Organizations || syncData.organizations || syncData.Organizations || [];
          if (orgs.length === 0) orgStatus = "NO_ORGS_FOUND";

          for (const org of orgs) {
            const orgKeyStr = org.key || org.Key;
            if (orgKeyStr) {
              let orgSymKeyBytes: Uint8Array | null = null;
              if (orgKeyStr.startsWith('0.') || orgKeyStr.startsWith('2.')) {
                orgSymKeyBytes = await decryptBuffer(orgKeyStr, symKey);
                if (orgSymKeyBytes) {
                  try {
                    const text = new TextDecoder().decode(orgSymKeyBytes);
                    if (/^[A-Za-z0-9+/=]+$/.test(text) && text.length > 40) {
                      orgSymKeyBytes = base64ToUint8Array(text);
                    }
                  } catch(e) {}
                }
              } else {
                const isSha1 = orgKeyStr.startsWith('4.') || orgKeyStr.startsWith('6.');
                const keyToUse = isSha1 ? rsaPrivateKeySha1 : rsaPrivateKeySha256;
                if (keyToUse) {
                  orgSymKeyBytes = await decryptRsaBufferExtended(orgKeyStr, keyToUse);
                }
              }
              
              if (!orgSymKeyBytes) orgStatus = `DECRYPT_ORG_KEY_FAILED_${orgKeyStr.split('.')[0]}`;
              if (orgSymKeyBytes) {
                const orgId = org.id || org.Id;
                if (orgId) orgKeys[orgId] = orgSymKeyBytes.buffer as ArrayBuffer;
              }
            }
          }
        }
      }
    } catch(e) {
      console.warn('Failed to parse organizations', e);
    }
  }

  const ciphers = syncData.ciphers || syncData.Ciphers || syncData.profile?.ciphers || [];
  const items: BitwardenVaultItem[] = [];

  if (onProgress) onProgress('Decrypting vault data...');

  const chunkSize = 100;
  for (let i = 0; i < ciphers.length; i += chunkSize) {
    if (onProgress) onProgress(`Decrypting vault data... (${i}/${ciphers.length})`);
    
    // Yield to the event loop so the UI can render updates without freezing
    await new Promise(resolve => setTimeout(resolve, 0));

    const chunk = ciphers.slice(i, i + chunkSize);
    const chunkPromises = chunk.map(async (cipher: any, idxOffset: number) => {
      const idx = i + idxOffset;
      if (cipher.deletedDate != null) return null;
      
      const login = cipher.login || cipher.Login || {};
      const uris = login.uris || login.Uris || [];
      const uriRaw = uris[0]?.uri || uris[0]?.Uri || '';
      
      let itemName = cipher.name || cipher.Name || 'Unnamed Credential';
      let username = login.username || login.Username || '';
      let uri = uriRaw;
      let password = login.password || login.Password || '';
      let totp = login.totp || login.Totp || '';
      
      const orgId = cipher.organizationId || cipher.OrganizationId;
      const itemSymKey = (orgId && orgKeys[orgId]) ? orgKeys[orgId] : symKey;
      if (itemSymKey) {
        if (itemName.includes('|')) itemName = await decryptString(itemName, itemSymKey);
        if (username.includes('|')) username = await decryptString(username, itemSymKey);
        if (uri.includes('|')) uri = await decryptString(uri, itemSymKey);
        if (password.includes('|')) password = await decryptString(password, itemSymKey);
        if (totp.includes('|')) totp = await decryptString(totp, itemSymKey);
      }

      
      if (cipher.organizationId || cipher.OrganizationId) {
        if (DEBUG_VAULT) {
          itemName = `[${orgStatus}] ${itemName}`;
        }
      }


      const customFields: {name: string, value: string}[] = [];
      const fieldsRaw = cipher.fields || cipher.Fields || [];
      const fieldPromises = fieldsRaw.map(async (f: any) => {
        let fName = f.name || f.Name || '';
        let fValue = f.value || f.Value || '';
          if (itemSymKey) {
          if (fName.includes('|')) fName = await decryptString(fName, itemSymKey as ArrayBuffer);
          if (fValue.includes('|')) fValue = await decryptString(fValue, itemSymKey as ArrayBuffer);
        }
        if (fName && fValue) return { name: fName, value: fValue };
        return null;
      });
      
      const resolvedFields = (await Promise.all(fieldPromises)).filter(f => f !== null) as {name: string, value: string}[];
      if (resolvedFields.length > 0) {
        customFields.push(...resolvedFields);
      }

      return {
        id: cipher.id || cipher.Id || `cipher-${idx}`,
        folderId: cipher.folderId || cipher.FolderId || null,
        name: itemName,
        uri: uri,
        username: username,
        encryptedPassword: password,
        totp: totp,
        customFields: customFields.length > 0 ? customFields : undefined
      } as BitwardenVaultItem;
    });

    const resolvedChunk = (await Promise.all(chunkPromises)).filter(i => i !== null) as BitwardenVaultItem[];
    items.push(...resolvedChunk);
  }

  return { folders, items };
}


export async function saveVaultItems(data: VaultData): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('bitwardenVaultData', JSON.stringify(data));
  }
}

export async function loadVaultItems(): Promise<VaultData> {
  if (typeof localStorage !== 'undefined') {
    const data = localStorage.getItem('bitwardenVaultData');
    if (data) {
      try {
        const parsed = JSON.parse(data);
        if (parsed.items && Array.isArray(parsed.items)) return parsed;
      } catch (e) {}
    }
  }
  return EMPTY_VAULT_DATA;
}

/**
 * Finds a vault item matching the domain of a target URL.
 */
export function findMatchingVaultItem(items: BitwardenVaultItem[], targetUrl: string): BitwardenVaultItem | null {
  if (!targetUrl) return null;
  try {
    const targetHost = new URL(targetUrl).hostname.toLowerCase();
    return (
      items.find(item => {
        if (!item.uri) return false;
        try {
          const itemHost = new URL(item.uri.startsWith('http') ? item.uri : `https://${item.uri}`).hostname.toLowerCase();
          return targetHost.includes(itemHost) || itemHost.includes(targetHost);
        } catch {
          return targetUrl.toLowerCase().includes(item.uri.toLowerCase());
        }
      }) || null
    );
  } catch {
    return null;
  }
}

/**
 * Formats a Bitwarden vault item payload based on transmission mode.
 */
export async function formatBitwardenPayload(
  item: BitwardenVaultItem,
  mode: HardwareTransmissionMode,
  sequence?: string[]
): Promise<string> {
  const plaintextPassword = await decryptPassword(item);
  
  if (mode === 'custom_sequence' && sequence) {
    let payload = '';
    for (const step of sequence) {
      if (step === 'username') payload += item.username || '';
      else if (step === 'password') payload += plaintextPassword;
      else if (step === 'totp') payload += await resolveTotp(item.totp || '');
      else if (step === 'tab') payload += '\t';
      else if (step === 'enter') payload += '\n';
      else if (step === 'space') payload += ' ';
      else if (step.startsWith('custom:')) payload += step.substring(7);
      else if (step.startsWith('delay:')) {
        const ms = step.substring(6);
        payload += String.fromCharCode(0x1F) + ms + String.fromCharCode(0x1F);
      }
      else if (step.startsWith('special:')) {
        const key = step.substring(8);
        const codeMap: Record<string, number> = {
          'up': 0xDA,
          'down': 0xD9,
          'left': 0xD8,
          'right': 0xD7,
          'esc': 0xB1,
          'win': 0x83
        };
        if (codeMap[key]) {
          payload += String.fromCharCode(0x1E) + String.fromCharCode(codeMap[key]);
        }
      }
      else if (step.startsWith('cf:')) {
        const cfIndex = parseInt(step.split(':')[1]);
        if (item.customFields && item.customFields[cfIndex]) {
          payload += item.customFields[cfIndex].value;
        }
      }
    }
    return payload;
  }

  switch (mode) {
    case 'password_only':
      return plaintextPassword;
    case 'username_tab_password':
      return `${item.username}\t${plaintextPassword}\n`;
    case 'totp_only':
      return await resolveTotp(item.totp || '');
  }
  return '';
}

async function resolveTotp(totpSeed: string): Promise<string> {
  if (!totpSeed) return '';
  try {
    let secret = totpSeed;
    // Extract secret if it's an otpauth URI
    if (totpSeed.startsWith('otpauth://')) {
      const url = new URL(totpSeed);
      secret = url.searchParams.get('secret') || totpSeed;
    }
    // totp-generator expects a base32 string
    const result = await TOTP.generate(secret);
    return result.otp;
  } catch (e) {
    console.warn("Failed to generate TOTP", e);
    return "[TOTP ERROR]";
  }
}

export async function decryptPassword(item: BitwardenVaultItem): Promise<string> {
  if (!item.encryptedPassword) return '';
  const sessionKeyB64 = sessionStorage.getItem('bw_session_key');
  if (sessionKeyB64 && item.encryptedPassword.includes('|')) {
    const binary = atob(sessionKeyB64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return await decryptString(item.encryptedPassword, bytes.buffer);
  }
  return item.encryptedPassword;
}

export async function unlockCachedVault(password: string, onProgress?: (msg: string) => void): Promise<VaultData | null> {
  const cachedDataRaw = localStorage.getItem('bw_cached_vault');
  const cachedEmail = localStorage.getItem('bw_cached_vault_email');
  
  if (!cachedDataRaw || !cachedEmail) return null;
  
  let syncData;
  try {
    syncData = JSON.parse(cachedDataRaw);
  } catch(e) {
    return null;
  }
  
  if (onProgress) onProgress('Deriving key locally...');
  const { masterKeyBits } = await deriveMasterPasswordHash(cachedEmail, password);
  
  return await decryptVaultData(syncData, masterKeyBits, onProgress);
}
