import sys

with open('/workspace/USER_GUIDE.md', 'r') as f:
    content = f.read()

content = content.replace(
    '## 1. Initial Setup & Pairing',
    '''## 1. Flashing the Hardware

Before you can use TheWardensKey, you must flash the firmware to your ESP32-S3 microcontroller.

1. **Install PlatformIO:** Ensure you have VS Code installed with the [PlatformIO extension](https://platformio.org/install/ide?install=vscode).
2. **Open the Firmware Folder:** Open the `firmware/` directory in VS Code.
3. **Enter Bootloader Mode:** 
   - Connect the ESP32-S3 to your PC via USB.
   - Press and hold the **BOOT** button on the board.
   - While holding BOOT, press and release the **EN** (or RST) button.
   - Finally, release the BOOT button. The device is now in flash mode.
4. **Upload Firmware:** In PlatformIO, click the **Upload** arrow (or run `pio run -t upload`).
5. **Restart:** Once the flash completes, press the **EN** (RST) button once to reboot the board into the new firmware. The LED should begin pulsing Cyan.

---

## 2. Initial Setup & Pairing'''
)

content = content.replace('## 2. Managing Device Configuration', '## 3. Managing Device Configuration')

content = content.replace(
    '''## 2.5 Web App Vault Lock

The Web App stores your Bitwarden decryption key in the browser's **sessionStorage** (cleared automatically when the tab is closed). You can configure an inactivity timeout in the login form:

- **5 / 15 / 60 Minutes / Never** — after the chosen period of inactivity, the key is wiped and the vault locks.
- The BLE Connect and Refresh buttons are hidden while the vault is locked.
- To unlock, click the Refresh (↻) button in the header (if visible) or simply reload the page and re-authenticate.

## 3. Using the Vault''',
    '''## 4. Local Caching & Offline Unlock

The Web App gives you the option to cache your vault locally for offline use!

1. **Enable Caching:** On the login screen, check the **"Cache vault locally for offline use"** box before syncing.
2. **Secure Local Storage:** Upon successful sync, the bridge stores the heavily-encrypted Bitwarden payload in your browser's local storage.
3. **Offline Unlock:** The next time you open the bridge (even without an internet connection), the Server URL, Email, and 2FA fields will be hidden. Simply type your Master Password, and the bridge will derive the decryption key locally to unlock the vault. Zero network requests required!
4. **Inactivity Timeout:** You can configure a Vault Timeout (5, 15, or 60 minutes). After inactivity, the decryption key is wiped from RAM. You only need your Master Password to unlock it again.
5. **Full Logout:** Clicking the Logout button in the header will permanently delete the local cache and reload the application.

## 5. Using the Vault'''
)

with open('/workspace/USER_GUIDE.md', 'w') as f:
    f.write(content)
