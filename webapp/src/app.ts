import {
  EMPTY_VAULT_DATA,
  formatBitwardenPayload,
  parseBitwardenJson,
  syncBitwardenVaultApi, unlockCachedVault,
  saveVaultItems,
  loadVaultItems,
  decryptPassword,
  VaultData
} from './bitwarden';
import { encryptPayload } from './crypto';
import { BitwardenVaultItem, HardwareTransmissionMode } from './types';

// Matching ESP32-S3 BLE GATT Specifications
const SERVICE_UUID        = "5c1b9a0d-b5be-4a40-8c0a-000000000000";
const STATUS_CHAR_UUID    = "5c1b9a0d-b5be-4a40-8c0a-000000000001";
const PAIRING_CHAR_UUID   = "5c1b9a0d-b5be-4a40-8c0a-000000000002";
const CHARACTERISTIC_UUID = "5c1b9a0d-b5be-4a40-8c0a-000000000003";
const CONFIG_CHAR_UUID    = "5c1b9a0d-b5be-4a40-8c0a-000000000004";

let bluetoothDevice: BluetoothDevice | null = null;
let gattCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;
let currentVaultData: VaultData = { folders: [], items: [] };

let selectedVaultItem: BitwardenVaultItem | null = null;
let customSequence: string[] = [];

function log(message: string, isError = false) {
  const logOutput = document.getElementById('log-output');
  if (logOutput) {
    const entry = document.createElement('div');
    entry.className = `log-line ${isError ? 'log-err' : ''}`;
    const timestamp = new Date().toLocaleTimeString();
    entry.textContent = `[${timestamp}] ${message}`;
    logOutput.appendChild(entry);
    logOutput.scrollTop = logOutput.scrollHeight;
  }
  
  if (isError) {
    const logBtn = document.getElementById('log-toggle-btn');
    if (logBtn && document.getElementById('log-overlay')?.style.display !== 'block') {
      logBtn.classList.add('log-error-alert');
    }
  }
}

function updateBadge(status: 'disconnected' | 'connecting' | 'connected', deviceName?: string) {
  const btn = document.getElementById('header-connect-btn');
  const text = document.getElementById('header-connect-text');

  if (btn) {
    btn.classList.remove('hidden', 'disconnected', 'connecting', 'connected');
    btn.classList.add(status);
  }
  if (text) {
    text.textContent = status === 'connecting' ? 'Connecting...' : (status === 'connected' ? (deviceName || 'Connected') : 'Disconnected');
  }
}

async function clearHardwarePayload() {
  if (gattCharacteristic) {
    try {
      await gattCharacteristic.writeValueWithResponse(new Uint8Array([0xFF]).buffer);
      log('Cleared hardware volatile payload.');
    } catch (e: any) {
      log(`Failed to clear payload: ${e.message}`, true);
    }
  }
}

function updateVaultStatus(itemCount: number, sourceName: string) {
  const statusTag = document.getElementById('vault-status-tag');
  if (statusTag) {
    statusTag.textContent = `${sourceName} (${itemCount} item${itemCount === 1 ? '' : 's'})`;
  }
}

let pairingCharRef: BluetoothRemoteGATTCharacteristic | null = null;
let activeHardwareKey: Uint8Array | null = null;
let isDeviceUnpaired = false;
// Module-scoped provisioning state (avoids exposing secrets on window)
let pendingProvisioningKey: string | null = null;

function getActiveHardwareKey(): Uint8Array | null {
  return activeHardwareKey;
}

function saveHardwareKey(key: Uint8Array) {
  activeHardwareKey = key;
}

async function connectBLEDevice(retries: number = 2) {
  try {
    updateBadge('connecting');

    if (!bluetoothDevice) {
      log('Scanning for VaultNode devices...');
      // Filter by our service UUID — only VaultNode devices appear in the browser chooser.
      // Device name is intentionally not used; identity comes from the deviceId in NVS.
      bluetoothDevice = await navigator.bluetooth.requestDevice({
        filters: [{ services: [SERVICE_UUID] }]
      });
      log(`Device selected: ${bluetoothDevice.name || 'VaultNode'}`);
      bluetoothDevice.addEventListener('gattserverdisconnected', onDisconnected);
    } else {
      if (bluetoothDevice.gatt?.connected) {
        log(`Reusing active connection to: ${bluetoothDevice.name || 'VaultNode'}`);
      } else {
        log(`Reconnecting to: ${bluetoothDevice.name || 'VaultNode'}...`);
      }
    }

    log('Connecting to GATT Server...');
    const gattServer = bluetoothDevice.gatt?.connected ? bluetoothDevice.gatt : await bluetoothDevice.gatt?.connect();
    if (!gattServer) throw new Error('Failed to connect to GATT Server.');

    log(`Connected. Querying Service ${SERVICE_UUID}...`);
    const service = await gattServer.getPrimaryService(SERVICE_UUID);

    log('Reading device status...');
    let statusCharRef: BluetoothRemoteGATTCharacteristic;
    try {
      statusCharRef = await service.getCharacteristic(STATUS_CHAR_UUID);
      pairingCharRef = await service.getCharacteristic(PAIRING_CHAR_UUID);
    } catch (e) {
      throw new Error('Status or Pairing characteristics not found — is this a VaultNode?');
    }

    // Parse status — single read, extract all fields
    const statusView = await statusCharRef.readValue();
    const statusJsonStr = new TextDecoder('utf-8').decode(statusView.buffer);
    let statusDeviceId: string | null = null;
    try {
      const statusObj = JSON.parse(statusJsonStr);
      isDeviceUnpaired = (statusObj.paired === false);
      statusDeviceId = statusObj.deviceId || null;
    } catch (e) {
      isDeviceUnpaired = (statusView.getUint8(0) === 0x00);
    }
    
    let displayDeviceName = bluetoothDevice.name || 'VaultNode';

    if (isDeviceUnpaired) {
      log('Device is UNPAIRED. Generating provisioning entry...');
      const dialog = document.getElementById('provisioning-dialog') as HTMLDialogElement;
      const jsonOutput = document.getElementById('prov-json-output') as HTMLTextAreaElement;

      const newKey = crypto.getRandomValues(new Uint8Array(32));
      const base64Key = btoa(String.fromCharCode.apply(null, Array.from(newKey)));
      pendingProvisioningKey = base64Key;

      // Generate stable device UUID — stored in Bitwarden + NVS
      const deviceId = crypto.randomUUID ? crypto.randomUUID() : (
        '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c: any) =>
          (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
        )
      );

      const bwJson = {
        folders: [],
        items: [{
          type: 1,
          name: bluetoothDevice.name || 'TheWardensKey Bridge',
          login: { password: base64Key },
          fields: [
            { name: 'wardenskey_target', value: 'esp32-s3',                           type: 0 },
            { name: 'hw_aes_key',       value: base64Key,                             type: 1 },
            { name: 'hw_device_id',     value: deviceId,                              type: 0 },
            { name: 'device_name',      value: bluetoothDevice.name || 'wardenskey',  type: 0 },
            { name: 'wardenskey_url',   value: window.location.origin,                type: 0 },

            { name: 'pin_enabled',      value: 'true',                                type: 0 },
            { name: 'pin_v',            value: '-...',                                type: 1 },
            { name: 'pin_1',            value: '-..-',                                type: 1 },
            { name: 'pin_2',            value: '--..',                                type: 1 },
            { name: 'retype_timeout',   value: '10',                                  type: 0 },
            { name: 'map_=',            value: '=',                                   type: 0 }
          ]
        }]
      };

      if (jsonOutput) jsonOutput.value = JSON.stringify(bwJson, null, 2);
      localStorage.setItem('hw_device_id_pending', deviceId);
      if (dialog) dialog.showModal();
      return; // Halt connection flow; wait for user to interact with the dialog.

    } else {
      log('Device is PAIRED. Matching vault entry by device ID...');

      // Auto-match vault entry by deviceId — no pre-selection required
      let keyVal: string | null = null;
      let matchedItem: BitwardenVaultItem | null = null;
      if (statusDeviceId) {
        const match = currentVaultData.items.find(i =>
          i.customFields?.some(cf => cf.name === 'hw_device_id' && cf.value === statusDeviceId)
        );
        if (match) {
          matchedItem = match;
          const configName = match.customFields?.find(cf => cf.name === 'device_name')?.value;
          if (configName) displayDeviceName = configName;
          
          keyVal = match.customFields?.find(cf => cf.name === 'hw_aes_key')?.value || null;
          if (!keyVal) keyVal = await decryptPassword(match);
          log(`Matched vault entry: "${match.name}"`);
        } else {
          log('Warning: No vault entry found for this device ID. Re-provision or re-sync vault.', true);
        }
      }

      if (!keyVal) {
        throw new Error('No key available — authenticate with your vault first, or re-provision this device.');
      }

      try {
        const binaryString = atob(keyVal);
        const keyBytes = new Uint8Array(32);
        for (let i = 0; i < 32; i++) keyBytes[i] = binaryString.charCodeAt(i);
        saveHardwareKey(keyBytes);
        if (statusDeviceId) localStorage.setItem('hw_device_id', statusDeviceId);
        log('Hardware key loaded. Session authenticated.');

          // Config sync over BLE if matched item is present
          if (matchedItem) {
            try {
              const configObj: Record<string, any> = {};
              let keymapPairs = '';

              matchedItem.customFields?.forEach(cf => {
                if (cf.name.startsWith('map_') && cf.name.length > 4 && cf.value) {
                  const srcChar = cf.name.substring(4);
                  keymapPairs += srcChar[0] + cf.value[0];
                } else if (cf.name !== 'hw_aes_key' && cf.name !== 'hw_device_id' && cf.name !== 'wardenskey_target') {
                  if (cf.name === 'pin_enabled') {
                    configObj[cf.name] = (cf.value === 'true' || cf.value === '1');
                  } else {
                    configObj[cf.name] = cf.value;
                  }
                }
              });

              if (keymapPairs.length > 0) {
                configObj['keymap'] = keymapPairs;
              }

              if (Object.keys(configObj).length > 0) {
                log('Syncing vault configuration to device over BLE...');
                const configChar = await service.getCharacteristic(CONFIG_CHAR_UUID);
                const configJsonStr = JSON.stringify(configObj);
                const encryptedConfig = await encryptPayload(configJsonStr, keyBytes);
                await configChar.writeValueWithResponse(encryptedConfig.buffer as ArrayBuffer);
                log('Device configuration successfully synced.');
              }
            } catch (cfgErr: any) {
              log(`Config sync notice: ${cfgErr.message}`, true);
            }
          }

      } catch (e: any) {
        throw new Error(`Key error: ${e.message}`);
      }
    }

    log('Acquiring payload characteristic...');
    gattCharacteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);

    log('BLE GATT Channel Ready!');
    updateBadge('connected', displayDeviceName);
    updateSendButtonState();

  } catch (error: any) {
    if (retries > 0 && bluetoothDevice) {
      log(`BLE drop detected during handshake. Auto-retrying... (${retries} left)`, true);
      setTimeout(() => connectBLEDevice(retries - 1), 1500);
      return;
    }
    
    log(`Connection Error: ${error.message}`, true);
    updateBadge('disconnected');
    gattCharacteristic = null;
  }
}

function onDisconnected() {
  log('ESP32-S3 Device Disconnected.', true);
  updateBadge('disconnected');
  gattCharacteristic = null;
  updateSendButtonState();
}

function renderVaultTree(data: VaultData, query: string = '') {
  currentVaultData = data;
  const treeContainer = document.getElementById('vault-tree');
  if (!treeContainer) return;

  treeContainer.innerHTML = '';

  const lowerQuery = query.toLowerCase();
  const filterItem = (item: BitwardenVaultItem) => {
    if (!lowerQuery) return true;
    return (item.name && item.name.toLowerCase().includes(lowerQuery)) ||
           (item.username && item.username.toLowerCase().includes(lowerQuery)) ||
           (item.uri && item.uri.toLowerCase().includes(lowerQuery));
  };

  const filteredItems = data.items.filter(filterItem);
  const rootItems = filteredItems.filter(i => !i.folderId);
  const groupedItems = new Map<string, BitwardenVaultItem[]>();
  
  filteredItems.forEach(i => {
    if (i.folderId) {
      if (!groupedItems.has(i.folderId)) groupedItems.set(i.folderId, []);
      groupedItems.get(i.folderId)!.push(i);
    }
  });

  const createItemNode = (item: BitwardenVaultItem) => {
    const div = document.createElement('div');
    div.className = 'tree-item';
    div.textContent = `🔑 ${item.name}`;
    div.title = item.username || item.uri;
    div.dataset.id = item.id;
    div.addEventListener('click', () => selectItem(item.id));
    return div;
  };

  data.folders.forEach(folder => {
    const folderItems = groupedItems.get(folder.id) || [];
    if (folderItems.length === 0) return;

    const folderDiv = document.createElement('div');
    folderDiv.className = 'tree-folder';
    
    const titleDiv = document.createElement('div');
    titleDiv.className = 'tree-folder-title';
    titleDiv.innerHTML = `📁 ${folder.name}`;
    
    const itemsDiv = document.createElement('div');
    itemsDiv.className = 'tree-items';
    // If there is a search query and items exist in this folder, expand it by default
    itemsDiv.style.display = query ? 'block' : 'none';
    
    folderItems.forEach(item => {
      itemsDiv.appendChild(createItemNode(item));
    });

    titleDiv.addEventListener('click', () => {
      itemsDiv.style.display = itemsDiv.style.display === 'none' ? 'block' : 'none';
    });

    folderDiv.appendChild(titleDiv);
    folderDiv.appendChild(itemsDiv);
    treeContainer.appendChild(folderDiv);
  });

  if (rootItems.length > 0) {
    const rootDiv = document.createElement('div');
    rootDiv.className = 'tree-folder';
    
    const titleDiv = document.createElement('div');
    titleDiv.className = 'tree-folder-title';
    titleDiv.innerHTML = `📁 No Folder`;
    
    const itemsDiv = document.createElement('div');
    itemsDiv.className = 'tree-items';
    itemsDiv.style.display = query ? 'block' : 'none';

    
    rootItems.forEach(item => {
      itemsDiv.appendChild(createItemNode(item));
    });

    titleDiv.addEventListener('click', () => {
      itemsDiv.style.display = itemsDiv.style.display === 'none' ? 'block' : 'none';
    });

    rootDiv.appendChild(titleDiv);
    rootDiv.appendChild(itemsDiv);
    treeContainer.appendChild(rootDiv);
  }
}

function selectItem(itemId: string) {
  document.querySelectorAll('.tree-item').forEach(el => el.classList.remove('selected'));
  const selectedEl = document.querySelector(`.tree-item[data-id="${itemId}"]`);
  if (selectedEl) selectedEl.classList.add('selected');

  selectedVaultItem = currentVaultData.items.find(i => i.id === itemId) || null;
  customSequence = [];
  
  const detailsPanel = document.getElementById('item-details');
  if (!detailsPanel || !selectedVaultItem) return;
  
  detailsPanel.classList.remove('hidden');
  
  document.getElementById('selected-item-name')!.textContent = selectedVaultItem.name;
  document.getElementById('selected-item-uri')!.textContent = selectedVaultItem.uri || 'No URI';

  const fieldsContainer = document.getElementById('item-fields')!;
  fieldsContainer.innerHTML = '';
  
  if (selectedVaultItem.username) {
    const btn = document.createElement('button');
    btn.className = 'btn-small';
    btn.textContent = '+ Username';
    btn.onclick = () => addToSequence('username');
    fieldsContainer.appendChild(btn);
  }
  
  if (selectedVaultItem.encryptedPassword) {
    const btn = document.createElement('button');
    btn.className = 'btn-small';
    btn.textContent = '+ Password';
    btn.onclick = () => addToSequence('password');
    fieldsContainer.appendChild(btn);
  }
  
  if (selectedVaultItem.totp) {
    const btn = document.createElement('button');
    btn.className = 'btn-small';
    btn.textContent = '+ TOTP';
    btn.onclick = () => addToSequence('totp');
    fieldsContainer.appendChild(btn);
  }

  updateSequenceUI();
}

function addToSequence(step: string) {
  customSequence.push(step);
  updateSequenceUI();
}

function updateSequenceUI() {
  const blocksContainer = document.getElementById('sequence-blocks')!;
  blocksContainer.innerHTML = '';
  
  if (customSequence.length === 0) {
    blocksContainer.innerHTML = '<span class="empty-sequence">No fields added</span>';
  } else {
    customSequence.forEach(step => {
      const span = document.createElement('span');
      span.className = `seq-block ${['tab', 'enter', 'space'].includes(step) || step.startsWith('special:') || step.startsWith('delay:') ? 'special' : ''}`;
      span.textContent = step.toUpperCase();
      blocksContainer.appendChild(span);
    });
  }

  const payloadPreview = document.getElementById('custom-payload') as HTMLInputElement;
  if (payloadPreview) {
    let previewStr = '';
    customSequence.forEach(step => {
      if (step === 'username') previewStr += selectedVaultItem?.username || '';
      else if (step === 'password') previewStr += '••••••••';
      else if (step === 'totp') previewStr += '••• •••';
      else if (step === 'tab') previewStr += ' [TAB] ';
      else if (step === 'enter') previewStr += ' [ENTER] ';
      else if (step === 'space') previewStr += ' [SPACE] ';
      else if (step.startsWith('custom:')) previewStr += step.substring(7);
      else if (step.startsWith('delay:')) previewStr += ` [DELAY ${step.substring(6)}ms] `;
    });
    payloadPreview.value = previewStr;
  }
  
  updateSendButtonState();
}

function updateSendButtonState() {
  const sendBtn = document.getElementById('send-btn') as HTMLButtonElement;
  const slot1Btn = document.getElementById('save-slot-1-btn') as HTMLButtonElement;
  const slot2Btn = document.getElementById('save-slot-2-btn') as HTMLButtonElement;
  
  const canSend = gattCharacteristic && selectedVaultItem && customSequence.length > 0;
  
  if (sendBtn) sendBtn.disabled = !canSend;
  if (slot1Btn) slot1Btn.disabled = !canSend;
  if (slot2Btn) slot2Btn.disabled = !canSend;
}

async function sendEncryptedBitwardenPayload(slot: number = 0, btnId: string = 'send-btn') {
  if (!selectedVaultItem || customSequence.length === 0 || !gattCharacteristic) {
    log('Cannot send: Missing selection or connection.', true);
    return;
  }

  const hwKey = getActiveHardwareKey();
  if (!hwKey) {
    log('No active hardware key! Please "Pair New Bridge".', true);
    return;
  }

  const btn = document.getElementById(btnId) as HTMLButtonElement;
  const originalHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span>Encrypting...</span>`;
  }

  try {
    log('JIT Decrypting credential from RAM ciphertext...');
    const payloadText = await formatBitwardenPayload(selectedVaultItem, 'custom_sequence', customSequence);
    
    log('Encrypting payload via AES-256-GCM locally...');
    const encryptedBytes = await encryptPayload(payloadText, hwKey);
    log(`Encrypted binary size: ${encryptedBytes.length} bytes (12-byte IV + Ciphertext).`);

    if (btn) btn.innerHTML = `<span>Transmitting...</span>`;
    log(`Transmitting payload${slot > 0 ? ` for offline slot ${slot}` : ''} over BLE...`);
    const blePayload = new Uint8Array(1 + encryptedBytes.length);
    blePayload[0] = slot;
    blePayload.set(encryptedBytes, 1);
    await gattCharacteristic.writeValueWithResponse(blePayload.buffer as ArrayBuffer);

    if (slot > 0) {
      log(`SUCCESS: Payload saved securely to Offline Slot ${slot}.`);
      if (btn) btn.innerHTML = `<span>Success! Saved to Slot ${slot}</span>`;
    } else {
      log('SUCCESS: Bitwarden payload typed via USB HID Keyboard!');
      if (btn) btn.innerHTML = `<span>Success! Sent to Bridge</span>`;
    }
    
    setTimeout(() => {
      if (btn) {
        btn.innerHTML = originalHtml;
        updateSendButtonState();
      }
    }, 2000);

  } catch (error: any) {
    log(`Transmission Failed: ${error.message}`, true);
    if (btn) {
      btn.innerHTML = `<span>Failed!</span>`;
      setTimeout(() => {
        btn.innerHTML = originalHtml;
        updateSendButtonState();
      }, 2000);
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const connectBtn = document.getElementById('connect-btn');
  const sendBtn = document.getElementById('send-btn');
  const clearLogBtn = document.getElementById('clear-log-btn');
  
  const syncApiBtn = document.getElementById('sync-api-btn');
  const importJsonBtn = document.getElementById('import-json-btn');
  const resetVaultBtn = document.getElementById('reset-vault-btn');
  const jsonFileInput = document.getElementById('json-file-input') as HTMLInputElement;
  const vaultSearchInput = document.getElementById('vault-search') as HTMLInputElement;

  if (vaultSearchInput) {
    vaultSearchInput.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      if (currentVaultData) {
        renderVaultTree(currentVaultData, target.value);
      }
    });
  }
  // Initial Vault Loading
  currentVaultData = await loadVaultItems();
  const hasItems = currentVaultData.items.length > 0;
  updateVaultStatus(currentVaultData.items.length, hasItems ? 'Bitwarden Vault' : 'No Vault — Authenticate to sync');
  if (hasItems) renderVaultTree(currentVaultData);
  
  const hasSessionKey = !!sessionStorage.getItem('bw_session_key');
  if (hasItems) {
    if (hasSessionKey) {
      document.getElementById('auth-view')?.classList.add('hidden');
      document.getElementById('explorer-view')?.classList.remove('hidden');
      document.getElementById('header-refresh-btn')?.classList.remove('hidden');
      document.getElementById('header-connect-btn')?.classList.remove('hidden');
    } else {
      log('Vault is locked. Please authenticate to unlock and sync.');
      document.getElementById('auth-view')?.classList.remove('hidden');
      document.getElementById('explorer-view')?.classList.add('hidden');
      document.getElementById('header-refresh-btn')?.classList.add('hidden');
      document.getElementById('header-connect-btn')?.classList.add('hidden');
    const pwInput = document.getElementById('bw-password') as HTMLInputElement;
    const totpInput = document.getElementById('bw-totp') as HTMLInputElement;
    const btn = document.getElementById('sync-api-btn') as HTMLButtonElement;
    if (pwInput) pwInput.value = '';
    if (totpInput) totpInput.value = '';
    if (btn) btn.textContent = 'Authenticate & Fetch';
    }
  }

  // Restore previous server and email
  const bwServerEnvSelect = document.getElementById('bw-server-env') as HTMLSelectElement;
  const bwServerInput = document.getElementById('bw-server-url') as HTMLInputElement;
  const proxyContainer = document.getElementById('proxy-toggle-container') as HTMLDivElement;
  
  // @ts-ignore
  if (process.env.NODE_ENV !== 'development') {
    proxyContainer.style.display = 'none';
  }
  bwServerEnvSelect.addEventListener('change', () => {
    if (bwServerEnvSelect.value === 'custom') {
      bwServerInput.style.display = 'block';
      bwServerInput.required = true;
      proxyContainer.style.display = 'none';
    } else {
      bwServerInput.style.display = 'none';
      bwServerInput.required = false;
      // @ts-ignore
      if (process.env.NODE_ENV === 'development') {
        proxyContainer.style.display = 'flex';
      }
    }
  });
  
  if (bwServerEnvSelect && localStorage.getItem('bw-server-env')) {
    bwServerEnvSelect.value = localStorage.getItem('bw-server-env')!;
    bwServerEnvSelect.dispatchEvent(new Event('change'));
  }
  if (localStorage.getItem('bw-requires-2fa') === 'true') {
    const totpGroup = document.getElementById('bw-totp-group');
    if (totpGroup) totpGroup.style.display = 'block';
  }

  const bwEmailInput = document.getElementById('bw-email') as HTMLInputElement;
  const bwPasswordInput = document.getElementById('bw-password') as HTMLInputElement;
  
  if (bwServerInput && localStorage.getItem('bw-server-url')) {
    bwServerInput.value = localStorage.getItem('bw-server-url')!;
  }
  if (bwEmailInput && localStorage.getItem('bw-email')) {
    bwEmailInput.value = localStorage.getItem('bw-email')!;
  }

  let isCachedMode = false;
  if (localStorage.getItem('bw_cached_vault')) {
    isCachedMode = true;
    if (bwServerEnvSelect) bwServerEnvSelect.parentElement!.style.display = 'none';
    if (bwEmailInput) bwEmailInput.parentElement!.style.display = 'none';
    const totpGroup = document.getElementById('bw-totp-group');
    if (totpGroup) totpGroup.style.display = 'none';
    const cacheLocalCheck = document.getElementById('bw-cache-local') as HTMLInputElement;
    if (cacheLocalCheck) {
      cacheLocalCheck.checked = true;
      cacheLocalCheck.parentElement!.style.display = 'none';
    }
    const syncBtn = document.getElementById('sync-api-btn');
    if (syncBtn) syncBtn.textContent = 'Unlock Local Vault';
  }

  // Trigger sync on enter
  bwPasswordInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      syncApiBtn?.click();
    }
  });

  // Sync Live Bitwarden API Event
  document.getElementById('bw-auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const env = bwServerEnvSelect.value;
    const serverUrl = bwServerInput.value;
    const email = bwEmailInput.value;
    const password = bwPasswordInput.value;
    const totpInput = document.getElementById('bw-totp') as HTMLInputElement;
    const totpGroup = document.getElementById('bw-totp-group');
    const btn = document.getElementById('sync-api-btn') as HTMLButtonElement;

    if (!email || !password) return;


    btn.disabled = true;
    const originalText = btn.textContent;
    btn.textContent = 'Authenticating...';
    
    let hasError = false;
    let is2fa = false;

    try {
      let data;
      if (isCachedMode) {
        const res = await unlockCachedVault(password, (msg: string) => {
          btn.textContent = msg;
        });
        if (!res) throw new Error('Local cache corrupted or missing.');
        data = res;
      } else {
        const useProxy = (document.getElementById('bw-use-proxy') as HTMLInputElement)?.checked || false;
        data = await syncBitwardenVaultApi(env, serverUrl, useProxy, email, password, totpInput.value, (msg: string) => {
          btn.textContent = msg;
        });
        
        localStorage.setItem('bw-server-env', env);
        localStorage.setItem('bw-server-url', serverUrl);
        if (totpInput.value) {
          localStorage.setItem('bw-requires-2fa', 'true');
        } else {
          localStorage.removeItem('bw-requires-2fa');
        }
        localStorage.setItem('bw-email', email);
      }

      currentVaultData = data;
      await saveVaultItems(data);
      
      document.getElementById('auth-view')?.classList.add('hidden');
      document.getElementById('explorer-view')?.classList.remove('hidden');
      document.getElementById('header-lock-btn')?.classList.remove('hidden');
      document.getElementById('header-logout-btn')?.classList.remove('hidden');
      document.getElementById('header-connect-btn')?.classList.remove('hidden');
      
      renderVaultTree(data);
      
    } catch (error: any) {
      hasError = true;
      if (error.message === '2FA_REQUIRED') {
        is2fa = true;
        log('Two-Factor Authentication is required.', true);
        if (totpGroup) {
          totpGroup.style.display = 'block';
          totpInput.focus();
        }
        btn.textContent = 'Submit';
      } else {
        log(error.message, true);
        btn.textContent = 'Failed';
        setTimeout(() => { btn.textContent = originalText; }, 3000);
      }
    } finally {
      if (!is2fa) {
        btn.disabled = false;
        if (!hasError) btn.textContent = originalText;
      } else {
        btn.disabled = false;
      }
    }
  });

  // Password toggle
  document.getElementById('toggle-password-btn')?.addEventListener('click', () => {
    const pwdInput = document.getElementById('bw-password') as HTMLInputElement;
    if (pwdInput) {
      pwdInput.type = pwdInput.type === 'password' ? 'text' : 'password';
    }
  });

  // Log overlay toggle
  document.getElementById('log-toggle-btn')?.addEventListener('click', () => {
    const logOverlay = document.getElementById('log-overlay');
    const logBtn = document.getElementById('log-toggle-btn');
    if (logOverlay) {
      if (logOverlay.style.display === 'none') {
        logOverlay.style.display = 'block';
        if (logBtn) {
          logBtn.classList.add('active');
          logBtn.classList.remove('log-error-alert'); // Clear error flash when viewed
        }
      } else {
        logOverlay.style.display = 'none';
        if (logBtn) logBtn.classList.remove('active');
      }
    }
  });

  // Lock Vault — wipes session key, keeps cached vault data, shows auth screen
  // BLE connection is intentionally kept alive so re-auth is seamless
  document.getElementById('header-lock-btn')?.addEventListener('click', () => {
    sessionStorage.removeItem('bw_session_key');
    sessionStorage.removeItem('bw_lock_timeout');
    clearHardwarePayload(); // Wipe volatile credentials on lock
    log('Vault locked. BLE connection maintained.');
    document.getElementById('explorer-view')?.classList.add('hidden');
    document.getElementById('auth-view')?.classList.remove('hidden');
    document.getElementById('header-lock-btn')?.classList.add('hidden');
    document.getElementById('header-logout-btn')?.classList.add('hidden');
    document.getElementById('header-connect-btn')?.classList.add('hidden');
    const pwInput = document.getElementById('bw-password') as HTMLInputElement;
    const totpInput = document.getElementById('bw-totp') as HTMLInputElement;
    const btn = document.getElementById('sync-api-btn') as HTMLButtonElement;
    if (pwInput) pwInput.value = '';
    if (totpInput) totpInput.value = '';
    
    if (localStorage.getItem('bw_cached_vault')) {
      isCachedMode = true;
      if (btn) btn.textContent = 'Unlock Local Vault';
      if (bwServerEnvSelect) bwServerEnvSelect.parentElement!.style.display = 'none';
      if (bwEmailInput) bwEmailInput.parentElement!.style.display = 'none';
      const totpGroup = document.getElementById('bw-totp-group');
      if (totpGroup) totpGroup.style.display = 'none';
      const cacheLocalCheck = document.getElementById('bw-cache-local') as HTMLInputElement;
      if (cacheLocalCheck) {
        cacheLocalCheck.checked = true;
        cacheLocalCheck.parentElement!.style.display = 'none';
      }
    } else {
      isCachedMode = false;
      if (btn) btn.textContent = 'Authenticate & Fetch';
    }
  });

  // Log Out — wipes session key AND all cached vault data, full reload
  document.getElementById('header-logout-btn')?.addEventListener('click', () => {
    sessionStorage.removeItem('bw_session_key');
    sessionStorage.removeItem('bw_lock_timeout');
    localStorage.removeItem('bitwardenVaultData');
    localStorage.removeItem('bw_cached_vault');
    localStorage.removeItem('bw_cached_vault_email');
    // We intentionally do not remove bw-server-url, bw-server-env, or bw-email so the user doesn't have to re-type them on their personal device
    if (bluetoothDevice?.gatt?.connected) bluetoothDevice.gatt.disconnect();
    log('Logged out and cleared all local data.');
    location.reload();
  });

  // Import JSON Event
  importJsonBtn?.addEventListener('click', () => jsonFileInput?.click());
  jsonFileInput?.addEventListener('change', async (event: any) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = parseBitwardenJson(text);
      log(`Successfully imported ${data.items.length} items from Bitwarden JSON!`);

      await saveVaultItems(data);
      updateVaultStatus(data.items.length, 'Imported JSON');
      renderVaultTree(data);

    } catch (err: any) {
      log(`JSON Import Error: ${err.message}`, true);
    }
  });


  // Sequence controls
  document.querySelectorAll('.sequence-controls button').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const action = (e.target as HTMLButtonElement).dataset.action;
      if (action === 'clear') {
        customSequence = [];
        updateSequenceUI();
      } else if (action) {
        addToSequence(action);
      }
    });
  });

  // Sequence controls
  document.querySelectorAll('.sequence-actions button').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const action = (e.target as HTMLButtonElement).dataset.action;
      if (action === 'clear') {
        customSequence = [];
        updateSequenceUI();
      } else if (action === 'custom') {
        const text = prompt('Enter custom text to type:');
        if (text) {
          // encode colons so they don't break our payload format
          const safeText = text.replace(/:/g, ' '); 
          addToSequence('custom:' + safeText);
        }
      } else if (action === 'delay') {
        const ms = prompt('Enter delay in milliseconds (e.g. 500):', '500');
        if (ms && !isNaN(Number(ms))) {
          addToSequence('delay:' + parseInt(ms, 10));
        }
      } else if (action) {
        addToSequence(action);
      }
    });
  });


  // Auto-lock based on PAGE visibility/focus, not system-wide mouse/keyboard activity.
  // The timer starts when the page is hidden or loses focus, and resets when the user returns.
  let lockTimeoutId: any = null;

  function triggerLock() {
    if (!sessionStorage.getItem('bw_session_key')) return; // Already locked
    sessionStorage.removeItem('bw_session_key');
    sessionStorage.removeItem('bw_lock_timeout');
    clearHardwarePayload(); // Wipe volatile credentials on lock
    log('Vault auto-locked due to inactivity.');
    document.getElementById('explorer-view')?.classList.add('hidden');
    document.getElementById('auth-view')?.classList.remove('hidden');
    document.getElementById('header-lock-btn')?.classList.add('hidden');
    document.getElementById('header-logout-btn')?.classList.add('hidden');
    document.getElementById('header-connect-btn')?.classList.add('hidden');
    const pwInput = document.getElementById('bw-password') as HTMLInputElement;
    const totpInput = document.getElementById('bw-totp') as HTMLInputElement;
    const btn = document.getElementById('sync-api-btn') as HTMLButtonElement;
    if (pwInput) pwInput.value = '';
    if (totpInput) totpInput.value = '';
    if (btn) btn.textContent = 'Authenticate & Fetch';
  }

  function startLockTimer() {
    if (lockTimeoutId) clearTimeout(lockTimeoutId);
    const timeoutMins = parseInt(sessionStorage.getItem('bw_lock_timeout') || '15', 10);
    if (timeoutMins > 0) {
      lockTimeoutId = setTimeout(triggerLock, timeoutMins * 60 * 1000);
    }
  }

  function cancelLockTimer() {
    if (lockTimeoutId) { clearTimeout(lockTimeoutId); lockTimeoutId = null; }
  }

  // Start timer when the tab is hidden or window loses focus
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      startLockTimer();
    } else {
      cancelLockTimer(); // User came back — cancel the pending lock
    }
  });

  window.addEventListener('blur', startLockTimer);   // Window lost focus (e.g. alt-tab)
  window.addEventListener('focus', cancelLockTimer); // User returned to the window

  const copyJsonBtn = document.getElementById('copy-json-btn');
  const cancelProvBtn = document.getElementById('cancel-prov-btn');
  const verifyProvBtn = document.getElementById('verify-prov-btn') as HTMLButtonElement;

  copyJsonBtn?.addEventListener('click', () => {
    const jsonOutput = document.getElementById('prov-json-output') as HTMLTextAreaElement;
    if (jsonOutput) {
      navigator.clipboard.writeText(jsonOutput.value);
      copyJsonBtn.textContent = 'Copied!';
      setTimeout(() => copyJsonBtn.textContent = 'Copy', 2000);
    }
  });

  cancelProvBtn?.addEventListener('click', () => {
    (document.getElementById('provisioning-dialog') as HTMLDialogElement)?.close();
    if (bluetoothDevice && bluetoothDevice.gatt?.connected) {
      bluetoothDevice.gatt.disconnect();
    }
  });

  verifyProvBtn?.addEventListener('click', async () => {
    const dialog = document.getElementById('provisioning-dialog') as HTMLDialogElement;
    const verifySection = document.getElementById('prov-verify-section');
    const verifyPasswordInput = document.getElementById('prov-verify-password') as HTMLInputElement;
    const verifyError = document.getElementById('prov-verify-error');
    
    // Step 1: Unhide the verification section
    if (verifySection && verifySection.style.display === 'none') {
      verifySection.style.display = 'flex';
      verifyProvBtn.textContent = 'Sync & Pair';
      return;
    }

    const base64Key = pendingProvisioningKey;
    if (!base64Key) return;
    
    // Step 2: Validate password and fetch vault to confirm entry exists
    const masterPassword = verifyPasswordInput?.value;
    if (!masterPassword) {
      if (verifyError) {
        verifyError.textContent = 'Please enter your master password.';
        verifyError.style.display = 'block';
      }
      return;
    }
    
    if (verifyProvBtn) {
      verifyProvBtn.textContent = 'Syncing...';
      verifyProvBtn.disabled = true;
    }
    
    try {
      const env = localStorage.getItem('bw-server-env') || 'bitwarden.com';
      const serverUrl = localStorage.getItem('bw-server-url') || '';
      const useProxy = (document.getElementById('bw-use-proxy') as HTMLInputElement)?.checked || false;
      const email = localStorage.getItem('bw-email') || '';
      
      const newVault = await syncBitwardenVaultApi(env, serverUrl, useProxy, email, masterPassword, undefined, (msg: string) => {
        if (verifyError) {
          verifyError.style.color = 'var(--text-muted)';
          verifyError.textContent = msg;
          verifyError.style.display = 'block';
        }
      });
      
      // Check if the device ID we generated is actually in this vault
      const storedDeviceId = localStorage.getItem('hw_device_id_pending') || '';
      const match = newVault.items.find(i =>
        i.customFields?.some(cf => cf.name === 'hw_device_id' && cf.value === storedDeviceId)
      );
      
      if (!match) {
        throw new Error('Entry not found! Did you save the JSON in Bitwarden?');
      }
      
      // We found it! The user successfully saved it in Bitwarden. Let's finish pairing!
      if (verifyError) {
        verifyError.style.color = 'var(--text-muted)';
        verifyError.textContent = 'Entry verified! Pairing to hardware...';
      }
      
      let keyBytes: Uint8Array;
      const binaryString = atob(base64Key);
      if (binaryString.length !== 32) throw new Error('Invalid key length');
      keyBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        keyBytes[i] = binaryString.charCodeAt(i);
      }

      if (isDeviceUnpaired && pairingCharRef) {
        if (!bluetoothDevice?.gatt?.connected) {
           log('BLE disconnected while waiting. Reconnecting...');
           const gattServer = await bluetoothDevice!.gatt!.connect();
           const service = await gattServer.getPrimaryService(SERVICE_UUID);
           pairingCharRef = await service.getCharacteristic(PAIRING_CHAR_UUID);
        }
        
        log('Writing key + device ID to ESP32 to pair...');
        const deviceIdBytes = new TextEncoder().encode(storedDeviceId.padEnd(36, '\0').substring(0, 36));
        const pairPayload = new Uint8Array(68);
        pairPayload.set(keyBytes, 0);
        pairPayload.set(deviceIdBytes, 32);
        
        await pairingCharRef.writeValueWithResponse(pairPayload.buffer as ArrayBuffer);
        log('Pairing Complete! Device is now paired with device ID.');
        isDeviceUnpaired = false;
      }

      // Update local vault data immediately since we just fetched it!
      currentVaultData = newVault;
      saveVaultItems(newVault);
      renderVaultTree(newVault);
      
      saveHardwareKey(keyBytes);
      localStorage.setItem('hw_device_id', storedDeviceId);
      pendingProvisioningKey = null;
      dialog?.close();
      
      // Clean up UI for next time
      verifySection!.style.display = 'none';
      verifyProvBtn!.textContent = "I've added it";
      verifyProvBtn!.disabled = false;
      verifyPasswordInput.value = '';
      verifyError!.style.display = 'none';
      
      log('Provisioning successful. Re-connecting with new identity...');
      connectBLEDevice();

    } catch (error: any) {
      if (verifyError) {
        verifyError.style.color = 'var(--danger)';
        verifyError.textContent = error.message;
        verifyError.style.display = 'block';
      }
      if (verifyProvBtn) {
        verifyProvBtn.textContent = 'Sync & Pair';
        verifyProvBtn.disabled = false;
      }
    }
  });

  document.getElementById('header-connect-btn')?.addEventListener('click', () => {
    connectBLEDevice();
  });

  connectBtn?.addEventListener('click', () => {
    connectBLEDevice();
  });
  
  sendBtn?.addEventListener('click', () => sendEncryptedBitwardenPayload(0, 'send-btn'));
  document.getElementById('save-slot-1-btn')?.addEventListener('click', () => sendEncryptedBitwardenPayload(1, 'save-slot-1-btn'));
  document.getElementById('save-slot-2-btn')?.addEventListener('click', () => sendEncryptedBitwardenPayload(2, 'save-slot-2-btn'));

  clearLogBtn?.addEventListener('click', () => {
    const logOutput = document.getElementById('log-output');
    if (logOutput) logOutput.innerHTML = '';
  });

  log('Bitwarden Hardware Bridge initialized with Native Web BLE & Vaultwarden Integration.');
});
