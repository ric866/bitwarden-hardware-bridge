import {
  EMPTY_VAULT_DATA,
  formatBitwardenPayload,
  parseBitwardenJson,
  syncBitwardenVaultApi,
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
}

function updateBadge(status: 'disconnected' | 'connecting' | 'connected') {
  const badge = document.getElementById('status-badge');
  if (badge) {
    badge.className = `badge ${status}`;
    badge.textContent = status.toUpperCase();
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
let selectedNodeKey: string | null = null;

function getActiveHardwareKey(): Uint8Array | null {
  return activeHardwareKey;
}

function saveHardwareKey(key: Uint8Array) {
  activeHardwareKey = key;
}

async function connectBLEDevice(targetName: string | null = null) {
  try {

    log('Requesting ESP32-S3 Web Bluetooth Device via Web Bluetooth Native Chooser...');
    updateBadge('connecting');

    let options: any;
    if (targetName) {
      options = {
        filters: [{ name: targetName }],
        optionalServices: [SERVICE_UUID]
      };
    } else {
      options = {
        acceptAllDevices: true,
        optionalServices: [SERVICE_UUID]
      };
    }
    bluetoothDevice = await navigator.bluetooth.requestDevice(options);

    log(`Device selected: ${bluetoothDevice.name || 'ESP32-S3-HIDBridge'}`);
    bluetoothDevice.addEventListener('gattserverdisconnected', onDisconnected);

    log('Connecting to GATT Server...');
    const gattServer = await bluetoothDevice.gatt?.connect();

    if (!gattServer) {
      throw new Error('Failed to connect to GATT Server.');
    }

    log(`Connected. Querying Service ${SERVICE_UUID}...`);
    const service = await gattServer.getPrimaryService(SERVICE_UUID);

    log('Verifying pairing status with device...');
    let statusCharRef: BluetoothRemoteGATTCharacteristic;
    try {
      statusCharRef = await service.getCharacteristic(STATUS_CHAR_UUID);
      pairingCharRef = await service.getCharacteristic(PAIRING_CHAR_UUID);
    } catch (e) {
      throw new Error('Pairing or Status Characteristics not found!');
    }
    
    const statusView = await statusCharRef.readValue();
    const decoder = new TextDecoder('utf-8');
    const statusJsonStr = decoder.decode(statusView.buffer);
    try {
      const statusObj = JSON.parse(statusJsonStr);
      isDeviceUnpaired = (statusObj.paired === false);
    } catch (e) {
      // Fallback for older firmware
      isDeviceUnpaired = (statusView.getUint8(0) === 0x00);
    }

    if (isDeviceUnpaired) {
      log('Device reported it is UNPAIRED. Generating provisioning JSON...');
      const dialog = document.getElementById('provisioning-dialog') as HTMLDialogElement;
      const jsonOutput = document.getElementById('prov-json-output') as HTMLTextAreaElement;
      
      const newKey = crypto.getRandomValues(new Uint8Array(32));
      const base64Key = btoa(String.fromCharCode.apply(null, Array.from(newKey)));
      pendingProvisioningKey = base64Key;
      
      // Generate a stable device identifier UUID (stored in BW + NVS)
      const deviceId = crypto.randomUUID ? crypto.randomUUID() : (
        [1e7].concat([-1e3,-4e3,-8e3,-1e11] as any[]).join('-').replace(/[018]/g, (c: any) =>
          (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
        )
      );
      const bwJson = {
        folders: [],
        items: [{
          type: 1,
          name: bluetoothDevice.name || 'vaultnode-bridge',
          login: { password: base64Key },
          fields: [
            { name: "vaultnode_target", value: "esp32-s3",                          type: 0 },
            { name: "hw_aes_key",       value: base64Key,                            type: 1 }, // hidden
            { name: "hw_device_id",    value: deviceId,                             type: 0 },
            { name: "device_name",      value: bluetoothDevice.name || "vaultnode", type: 0 },
            { name: "wifi_ssid",        value: "",                                  type: 0 },
            { name: "wifi_password",    value: "",                                  type: 1 }, // hidden
            { name: "pin_enabled",      value: "true",                              type: 0 },
            { name: "pin_v",            value: "-...",                              type: 1 },
            { name: "pin_1",            value: "-..-",                              type: 1 },
            { name: "pin_2",            value: "--..",                              type: 1 }
          ]
        }]
      };
      
      if (jsonOutput) jsonOutput.value = JSON.stringify(bwJson, null, 2);
      // Stash the device_id so verifyProvBtn can include it in the 68-byte pairing payload
      localStorage.setItem('hw_device_id_pending', deviceId);
      if (dialog) dialog.showModal();
    } else {
      log('Device is PAIRED. Attempting to unlock session...');

      // Try to auto-match this device against vault entries using its unique deviceId
      let statusDeviceId: string | null = null;
      try {
        const statusObj = JSON.parse(new TextDecoder('utf-8').decode((await statusCharRef.readValue()).buffer));
        statusDeviceId = statusObj.deviceId || null;
      } catch (e) { /* ignore — already parsed above */ }

      const keyVal = selectedNodeKey;
      if (!keyVal) {
        log('Error: Paired device detected, but no key was loaded from the vault item!', true);
      } else {
        try {
          const binaryString = atob(keyVal);
          const keyBytes = new Uint8Array(32);
          for (let i = 0; i < 32; i++) keyBytes[i] = binaryString.charCodeAt(i);
          saveHardwareKey(keyBytes);
          if (statusDeviceId) localStorage.setItem('hw_device_id', statusDeviceId);
          log('Key authenticated for this session.');
        } catch (e: any) {
          log(`Invalid key from vault: ${e.message}`, true);
        }
      }
    }

    log('Acquiring GATT Characteristic...');
    gattCharacteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);

    log('BLE GATT Channel Ready!');
    updateBadge('connected');
    updateSendButtonState();

  } catch (error: any) {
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

function renderVaultTree(data: VaultData) {
  currentVaultData = data;
  const treeContainer = document.getElementById('vault-tree');
  if (!treeContainer) return;

  treeContainer.innerHTML = '';

  const rootItems = data.items.filter(i => !i.folderId);
  const groupedItems = new Map<string, BitwardenVaultItem[]>();
  
  data.items.forEach(i => {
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
    itemsDiv.style.display = 'none'; // Collapsed by default
    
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
    itemsDiv.style.display = 'none'; // Collapsed by default
    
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
      span.className = `seq-block ${['tab', 'enter'].includes(step) ? 'special' : ''}`;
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
    }
  }

  // Restore previous server and email
  const bwServerInput = document.getElementById('bw-server-url') as HTMLInputElement;
  const bwEmailInput = document.getElementById('bw-email') as HTMLInputElement;
  const bwPasswordInput = document.getElementById('bw-password') as HTMLInputElement;
  
  if (bwServerInput && localStorage.getItem('bw-server-url')) {
    bwServerInput.value = localStorage.getItem('bw-server-url')!;
  }
  if (bwEmailInput && localStorage.getItem('bw-email')) {
    bwEmailInput.value = localStorage.getItem('bw-email')!;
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
    let serverUrl = bwServerInput.value;
    const email = bwEmailInput.value;
    const password = bwPasswordInput.value;
    const totpInput = document.getElementById('bw-totp') as HTMLInputElement;
    const totpGroup = document.getElementById('bw-totp-group');
    const btn = document.getElementById('sync-api-btn') as HTMLButtonElement;

    if (!email || !password) return;

    if (serverUrl.includes('localhost') || serverUrl.includes('127.0.0.1')) {
      serverUrl = '';
    }

    btn.disabled = true;
    const originalText = btn.textContent;
    btn.textContent = 'Authenticating...';
    
    let hasError = false;
    let is2fa = false;

    try {
      const data = await syncBitwardenVaultApi(serverUrl, email, password, totpInput.value, (msg) => {
        btn.textContent = msg;
      });
      
      localStorage.setItem('bw-server-url', bwServerInput.value);
      localStorage.setItem('bw-email', email);

      currentVaultData = data;
      await saveVaultItems(data);
      
      document.getElementById('auth-view')?.classList.add('hidden');
      document.getElementById('explorer-view')?.classList.remove('hidden');
      document.getElementById('header-refresh-btn')?.classList.remove('hidden');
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
        btn.textContent = 'Submit 2FA Code';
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
        if (logBtn) logBtn.classList.add('active');
      } else {
        logOverlay.style.display = 'none';
        if (logBtn) logBtn.classList.remove('active');
      }
    }
  });

  // Lock Vault — wipes session key, keeps cached vault data, shows auth screen
  // BLE connection is intentionally kept alive so re-auth is seamless
  document.getElementById('lock-btn')?.addEventListener('click', () => {
    sessionStorage.removeItem('bw_session_key');
    sessionStorage.removeItem('bw_lock_timeout');
    log('Vault locked. BLE connection maintained.');
    document.getElementById('explorer-view')?.classList.add('hidden');
    document.getElementById('auth-view')?.classList.remove('hidden');
    document.getElementById('header-refresh-btn')?.classList.add('hidden');
    document.getElementById('header-connect-btn')?.classList.add('hidden');
  });

  // Log Out — wipes session key AND all cached vault data, full reload
  document.getElementById('logout-btn')?.addEventListener('click', () => {
    sessionStorage.removeItem('bw_session_key');
    sessionStorage.removeItem('bw_lock_timeout');
    localStorage.removeItem('bitwardenVaultData');
    localStorage.removeItem('bw-server-url');
    localStorage.removeItem('bw-email');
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
      } else if (action) {
        addToSequence(action);
      }
    });
  });

  // Refresh / Sync Button
  document.getElementById('header-refresh-btn')?.addEventListener('click', () => {
    const authView = document.getElementById('auth-view');
    const explorerView = document.getElementById('explorer-view');
    if (authView && explorerView) {
      explorerView.classList.add('hidden');
      authView.classList.remove('hidden');
      log('Switching to sync view to refresh vault/unlock.');
    }
  });

  // Auto-lock based on PAGE visibility/focus, not system-wide mouse/keyboard activity.
  // The timer starts when the page is hidden or loses focus, and resets when the user returns.
  let lockTimeoutId: any = null;

  function triggerLock() {
    if (!sessionStorage.getItem('bw_session_key')) return; // Already locked
    sessionStorage.removeItem('bw_session_key');
    sessionStorage.removeItem('bw_lock_timeout');
    log('Vault auto-locked due to inactivity.');
    document.getElementById('explorer-view')?.classList.add('hidden');
    document.getElementById('auth-view')?.classList.remove('hidden');
    document.getElementById('header-refresh-btn')?.classList.add('hidden');
    document.getElementById('header-connect-btn')?.classList.add('hidden');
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
  const verifyProvBtn = document.getElementById('verify-prov-btn');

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
    const base64Key = pendingProvisioningKey;
    if (!base64Key) return;
    
    let keyBytes: Uint8Array;
    try {
      const binaryString = atob(base64Key);
      if (binaryString.length !== 32) throw new Error('Invalid key length');
      keyBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        keyBytes[i] = binaryString.charCodeAt(i);
      }
    } catch (err: any) {
      log(`Invalid Key format: ${err.message}`, true);
      return;
    }

    if (isDeviceUnpaired && pairingCharRef) {
      log('Writing key + device ID to ESP32 to pair...');
      // Build 68-byte payload: [32-byte AES key][36-byte ASCII device_id UUID]
      const storedDeviceId = localStorage.getItem('hw_device_id_pending') || '';
      const deviceIdBytes = new TextEncoder().encode(storedDeviceId.padEnd(36, '\0').substring(0, 36));
      const pairPayload = new Uint8Array(68);
      pairPayload.set(keyBytes, 0);
      pairPayload.set(deviceIdBytes, 32);
      await pairingCharRef.writeValueWithResponse(pairPayload.buffer as ArrayBuffer);
      log('Pairing Complete! Device is now paired with device ID.');
      isDeviceUnpaired = false;
    }

    log('Key authenticated for this session.');
    saveHardwareKey(keyBytes);
    pendingProvisioningKey = null;
    
    dialog?.close();
  });

  let selectedPickerNodeItem: BitwardenVaultItem | null = null;
  
  async function showNodePicker() {
    const dialog = document.getElementById('node-picker-dialog') as HTMLDialogElement;
    const nodeList = document.getElementById('node-list');
    const connectBtn = document.getElementById('connect-ble-node-btn') as HTMLButtonElement;
    
    if (!dialog || !nodeList) return;
    
    nodeList.innerHTML = '';
    selectedPickerNodeItem = null;
    if (connectBtn) connectBtn.disabled = true;
    
    dialog.showModal();
    
    const storedDeviceId = localStorage.getItem('hw_device_id');
    
    const nodeItems = currentVaultData.items.filter(i => 
      i.customFields?.some(cf => cf.name.toLowerCase() === 'vaultnode_target')
    );
    
    if (nodeItems.length === 0) {
      nodeList.innerHTML = '<div style="padding: 15px; text-align: center; color: var(--text-hint);">No VaultNode items found. Make sure you are authenticated.</div>';
      return;
    }

    // If exactly one node matches the stored device_id, auto-select it
    if (storedDeviceId) {
      const autoMatch = nodeItems.find(i =>
        i.customFields?.some(cf => cf.name === 'hw_device_id' && cf.value === storedDeviceId)
      );
      if (autoMatch && nodeItems.length === 1) {
        // Only one device in vault and it matches — skip picker entirely
        selectedPickerNodeItem = autoMatch;
        let keyVal = autoMatch.customFields?.find(cf => cf.name === 'hw_aes_key')?.value;
        if (!keyVal) keyVal = await decryptPassword(autoMatch);
        if (keyVal) selectedNodeKey = keyVal;
        (document.getElementById('node-picker-dialog') as HTMLDialogElement)?.close();
        connectBLEDevice(autoMatch.customFields?.find(cf => cf.name === 'device_name')?.value || autoMatch.name);
        return;
      }
    }

    nodeItems.forEach(item => {
      const div = document.createElement('div');
      div.className = 'node-item';
      div.style.cssText = 'padding: 10px; border-radius: 6px; border: 1px solid var(--card-border); cursor: pointer; transition: background 0.2s;';
      div.innerHTML = `<strong>${item.name}</strong><br><small style="color: var(--text-hint);">Click to select</small>`;
      
      div.addEventListener('click', async () => {
        document.querySelectorAll('.node-item').forEach(el => (el as HTMLElement).style.background = 'transparent');
        div.style.background = 'rgba(255,255,255,0.1)';
        selectedPickerNodeItem = item;
        if (connectBtn) connectBtn.disabled = false;
        
        // Auto-load config
        let keyVal = item.customFields?.find(cf => cf.name === 'hw_aes_key')?.value;
        if (!keyVal) {
          keyVal = await decryptPassword(item);
        }
        
        if (keyVal) {
           selectedNodeKey = keyVal;
           log(`Loaded pairing key from vault item.`);
        }
      });
      
      nodeList.appendChild(div);
    });
  }

  document.getElementById('header-connect-btn')?.addEventListener('click', () => {
    if (currentVaultData.items.length > 0) showNodePicker();
    else connectBLEDevice();
  });
  
  document.getElementById('close-picker-btn')?.addEventListener('click', () => {
    (document.getElementById('node-picker-dialog') as HTMLDialogElement)?.close();
  });
  
  document.getElementById('pair-new-btn')?.addEventListener('click', () => {
    (document.getElementById('node-picker-dialog') as HTMLDialogElement)?.close();
    connectBLEDevice(null);
  });
  
  document.getElementById('connect-ble-node-btn')?.addEventListener('click', () => {
    (document.getElementById('node-picker-dialog') as HTMLDialogElement)?.close();
    const deviceName = selectedPickerNodeItem?.customFields?.find(cf => cf.name === 'device_name')?.value
      || selectedPickerNodeItem?.name
      || null;
    connectBLEDevice(deviceName);
  });
  
  connectBtn?.addEventListener('click', () => {
    if (currentVaultData.items.length > 0) showNodePicker();
    else connectBLEDevice();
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
