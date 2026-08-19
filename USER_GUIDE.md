# TheWardensKey Hardware Bridge - User Guide

Welcome to TheWardensKey! This hardware bridge acts as a physical companion to your Bitwarden password vault. It allows you to securely inject your passwords directly into your computer using a physical keystroke, without relying on clipboard managers or browser extensions.

## Features at a Glance

- **Direct Keystroke Injection:** Acts as a generic USB HID keyboard to type your credential strings (passwords, usernames, TOTPs).
- **Client-Side Encryption:** Credentials are encrypted in your browser and decrypted securely on the hardware right when you need them. The hardware bridge NEVER syncs your vault; your browser handles all vault communication and only sends the requested credentials to the bridge on demand.
- **Offline Slots:** Store up to 2 heavily encrypted credential strings in the hardware's non-volatile memory for on-the-go offline use.
- **Bluetooth Low Energy (BLE):** All communication is completely decoupled from your WiFi network.
- **Physical Security:** Requires a physical Morse-code style PIN to unlock and type.
- **Secure Configuration:** Bridge settings (PINs, Device Name, Keymaps) are managed entirely via your Bitwarden Vault.

---

## 1. Flashing the Hardware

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

## 2. Initial Setup & Pairing

When you first plug in the hardware bridge, it needs to be paired to your Bitwarden vault.

1. **Power the Bridge:** Plug the bridge into your PC. The LED will pulse **Cyan**, indicating it is unpaired and ready.
2. **Access the Web App:**
   - Load the TheWardensKey Progressive Web App (PWA) on your host PC or phone. Ensure the PWA is hosted on an **HTTPS** URL (e.g. GitHub Pages), as Web Bluetooth is blocked on standard HTTP.
3. **Connect via BLE:** In the Web App, click the "Connect to Bridge" button (or the connect button in the header) to securely connect to the bridge over Web Bluetooth.
4. **Provisioning JSON:** The Web App will provide a Provisioning JSON block containing a randomly generated 256-bit AES Hardware Security Key. It is stored in the item's password field **and** in a hidden custom field (`hw_aes_key`) for reliable retrieval.
5. **Import to Bitwarden:** Copy this JSON block and import it into your Bitwarden Vault (Tools -> Import Data -> Format: Bitwarden (json)).
6. **Verify & Pair:** Back in the Web App, click the "Verify & Pair" button. The app will fetch your vault, verify the key was imported successfully, and send it to the device to permanently pair it! The LED will **double-flash Green** and then settle on a dim **White** to indicate it is idle.

## 3. Managing Device Configuration

Your bridge is managed entirely through the newly imported Bitwarden vault item (default name: `TheWardensKey Bridge`).

1. Edit the item in Bitwarden and modify the **Custom Fields** to configure the bridge (all custom fields except `hw_aes_key` and `hw_device_id` are completely optional):
   - `pin_enabled`: `true` or `false` (enables/disables the physical security PINs).
   - `pin_v`: The Morse-code PIN for Volatile RAM (e.g. `-...`)
   - `pin_1`: The Morse-code PIN for Offline Slot 1 (e.g. `-..-`)
   - `pin_2`: The Morse-code PIN for Offline Slot 2 (e.g. `--..`)
   - `device_name`: The Bluetooth and mDNS name for the bridge.
   - `retype_timeout`: The duration in seconds (default `10`) that the bridge remains in the **READY TO FIRE** state after typing, allowing you to press again to re-type.
   - `map_<char>`: Custom character replacements for non-US keyboard layouts (e.g. a custom field named `map_@` with value `"` and `map_"` with value `@` to adapt to UK layout differences).
2. **Sync Configuration:** The next time you connect your bridge via BLE in the Web App, it will securely encrypt these custom fields and send them to the device. If you updated the device name, the bridge will automatically apply it on the next boot!

## 4. Local Caching & Offline Unlock

The Web App gives you the option to cache your vault locally for offline use!

1. **Enable Caching:** On the login screen, check the **"Cache vault locally for offline use"** box before syncing.
2. **Secure Local Storage:** Upon successful sync, the bridge stores the heavily-encrypted Bitwarden payload in your browser's local storage.
3. **Offline Unlock:** The next time you open the bridge (even without an internet connection), the Server URL, Email, and 2FA fields will be hidden. Simply type your Master Password, and the bridge will derive the decryption key locally to unlock the vault. Zero network requests required!
4. **Inactivity Timeout:** You can configure a Vault Timeout (5, 15, or 60 minutes). After inactivity, the decryption key is wiped from RAM. You only need your Master Password to unlock it again.
5. **Full Logout:** Clicking the Logout button in the header will permanently delete the local cache and reload the application.

## 5. Using the Vault

1. Navigate to the **Vault** tab in the Web App.
2. The Web App will automatically sync with your Bitwarden Vault if you logged in during pairing.
3. Your vault folders will appear. Browse or search for the credential you want to use.
4. Click on a credential to expand it. You will see several options:
   - **Type Now:** Securely encrypts the selected credential string and sends it via BLE to the device's temporary memory (Volatile RAM) for immediate typing.
   - **Save to Slot 1 / 2:** Securely encrypts the selected credential string and saves it to the device's permanent storage over BLE. You can access this credential later, even when you don't have the Web App open!

## 4. Hardware Operation

You interact with the bridge using the large **Mechanical Key** (or the BOOT button, which functions identically).

### The "READY TO FIRE" State & Re-typing Window

Unlike previous versions, successfully entering a PIN (or selecting a slot) will not instantly type the password and lock. Instead, it places the device into a **READY TO FIRE** state.
In this state, the LED changes to a solid color representing the chosen slot:

- **Solid Green:** Volatile RAM Payload (Slot 0)
- **Solid Deep Blue:** Offline Slot 1
- **Solid Purple:** Offline Slot 2

Once in this state:

- **Single Click:** Types out the credential string. The LED will turn **Teal** while keystrokes are being sent. After typing, the LED returns to the solid slot colour and remains armed for the configured `retype_timeout` window (default 10 seconds), allowing you to single-click again to re-type.
- **Hold (Long Press):** Cancels the operation immediately, clears the payload from Volatile memory if applicable, and returns to Idle.

### Standard Typing (PIN Disabled)

If you set `pin_enabled` to `false`, you can select slots using multi-clicks:

1. **1 Click:** Selects Volatile Payload -> Enters _READY TO FIRE_ (Green)
2. **2 Clicks:** Selects Offline Slot 1 -> Enters _READY TO FIRE_ (Deep Blue)
3. **3 Clicks:** Selects Offline Slot 2 -> Enters _READY TO FIRE_ (Purple)

After a brief pause, the LED will light up. You can then **Click to type** or **Hold to cancel**.

### Secure Unlocking (PIN Enabled)

If you have PIN security enabled, the device is locked by default.

- A `.` represents a short tap.
- A `-` represents a long hold (approx. half a second).

1. **Initiate Unlock:** Tap or hold the key for the first character of your PIN. The LED will briefly flash **Magenta** to acknowledge the press.
2. **Enter Sequence:** Tap or hold the key to finish your configured sequence (e.g. `.` `.` `.`).
3. **Match Found:** If the PIN matches your Volatile Payload, Slot 1, or Slot 2, the LED will turn to the corresponding solid colour (Green, Deep Blue, or Purple), entering the **READY TO FIRE** state.
4. **Fire or Cancel:** Click to type it out, or Hold to cancel.
5. **Failure:** If you get the PIN wrong, or wait longer than 1.5 seconds between taps, the device will **double-flash Red** and lock up again.

### Factory Reset

If you lose your Bitwarden vault item or want to unpair the bridge:

1. Press and **HOLD** the boot button on the device.
2. After 5 seconds, the LED will flash **Red**. Keep holding!
3. After 10 seconds, the LED will turn bright **Red** and erase all internal preferences. The device will reboot into the unpaired state (Pulsing **Cyan** LED).

---

## LED Status Reference

- **Brief Orange (at boot):** Device is starting up. Normal — clears within 1 second.
- **Pulsing Cyan:** Device is unpaired. Needs a Provisioning JSON import from the Web App.
- **Dim White:** Idle. Connected via BLE or waiting for payloads.
- **Solid Amber:** Payload loaded and waiting. Enter your Morse-code PIN to arm it.
- **Magenta flash (on press):** Morse-code character acknowledged during PIN entry.
- **Bright flash (any state):** Whenever you press the button, the LED briefly flashes the full-brightness version of the current state's colour as a physical acknowledgement.
- **Solid Green:** READY TO FIRE (Volatile Payload / Slot 0).
- **Solid Deep Blue:** READY TO FIRE (Offline Slot 1).
- **Solid Purple:** READY TO FIRE (Offline Slot 2).
- **Teal:** Actively typing — USB HID keystrokes being sent to host PC (applies to credentials and the 4-tap Hardware URL Bookmark).
- **Green double-flash:** BLE pairing confirmed successfully.
- **Red double-flash:** Error — incorrect PIN, decryption failure, or connection issue.
- **Slow Red flash:** Factory Reset warning — keep holding! (5 second mark)
- **Bright Red:** Factory wipe complete — device will reboot into unpaired state.

---

## 5. Testing & Development

If you are developing for TheWardensKey or just want to test the Web App without linking your real Bitwarden account, a complete local testing environment is provided via Docker.

1. **Dev Container:** Open the repository in VS Code and select "Reopen in Container". This will automatically spin up a secure, isolated development environment.
2. **Local Vaultwarden:** A local instance of Vaultwarden (an open-source Bitwarden compatible server) will be started alongside the dev container.
3. **Self-Signed SSL:** Web Bluetooth requires a secure context (HTTPS). The dev container automatically generates self-signed SSL certificates so the local Vaultwarden server can be accessed securely.
4. **Demo Data Script:** During startup, a Python script (`generate-demo-vault.py`) automatically generates a large `demo-vault.json` file populated with over 50 realistic dummy credentials, folders, and custom fields. You can import this file directly into your local Vaultwarden instance or via the "Import JSON" feature in the Web App to test search, folders, and hardware integration instantly!

---

## 5. Troubleshooting: Missing TAB or ENTER Keys

If you notice that `TAB` or `ENTER` keys are being "dropped" or swallowed by your host computer when typing a long sequence, but work perfectly fine otherwise, you are likely experiencing an **OS Autocomplete Hook**.

Modern operating systems (Windows, macOS) and applications (like browsers or Notepad++) actively monitor fast, continuous streams of keystrokes to generate predictive text, spellcheck, or autocomplete suggestions. When an autocomplete engine calculates a suggestion for a word you are currently typing, it temporarily "hooks" or intercepts the next control key (like `TAB` or `ENTER`). The OS uses that key to blindly accept the invisible autocomplete suggestion, preventing the key from ever reaching the application! 

If you encounter this (e.g., your username types perfectly, but the `TAB` is swallowed by the OS):
1. **The Punctuation Trick:** Punctuation marks (like `!`, `@`, or `_`) instantly break the OS word-boundary and dismiss the autocomplete hook. If you can end your username with a punctuation mark, the following `TAB` or `ENTER` will execute flawlessly.
2. **The `+ ESC` sequence:** You can use the Sequence Builder in the Web App to manually insert an `ESC` key right before your `TAB` or `ENTER` (e.g. `[Username] -> [ESC] -> [TAB] -> [Password] -> [ENTER]`). The `ESC` key forces the OS to dismiss any pending autocomplete dialogs before the `TAB` is sent.

---

## 6. Understanding CORS & The Reverse Proxy Toggle

If you use the official Bitwarden Cloud servers (`bitwarden.com` or `bitwarden.eu`), you will encounter Cross-Origin Resource Sharing (CORS) blocks if you host the PWA on your own custom domain. The official Bitwarden API explicitly rejects requests from third-party websites to prevent credential theft.

To solve this, the WebApp includes a **Universal Dynamic Proxy** feature, controlled by the `Route via reverse proxy (Bypasses CORS)` checkbox on the login screen.

- **In Local Development (npm start):** Checking this box routes your requests through the local Webpack Dev Server, which dynamically spoofs the CORS headers and seamlessly connects you to the official Bitwarden Cloud (or any custom Vaultwarden server).
- **In Production:** If you are self-hosting the PWA in production (e.g., on a NAS or homelab), checking this box will cause the PWA to send API requests to relative paths (like `/proxy/identity...`). You can then configure your own NGINX or Traefik reverse proxy to intercept those `/proxy` requests and forward them to Bitwarden, completely solving the CORS issue without needing a public proxy!

### NGINX Configuration Example for Production
If you deploy this PWA behind NGINX, you can seamlessly handle the dynamic proxy routing by adding the following location block to your server configuration. This perfectly mirrors the dynamic CORS-spoofing behavior of the local development server.

```nginx
location /proxy/ {
    # Extract the target URL and origin from the headers injected by the PWA
    set $proxy_target $http_x_proxy_target;
    set $proxy_origin $http_x_proxy_origin;

    if ($proxy_target = "") {
        return 400 "Missing X-Proxy-Target header";
    }

    # Note: Using variables in proxy_pass requires a resolver to be configured in your server block (e.g., `resolver 1.1.1.1;`)

    # Strip the /proxy/ prefix before forwarding
    rewrite ^/proxy/(.*) /$1 break;

    # Forward the request to Bitwarden
    proxy_pass $proxy_target;

    # Spoof the Origin header to bypass Bitwarden Cloud CORS restrictions
    proxy_set_header Origin $proxy_origin;

    # Standard SSL proxy headers
    proxy_ssl_server_name on;
    proxy_pass_request_headers on;
    proxy_set_header Host $proxy_host;
}
```

If you are using a self-hosted **Vaultwarden** instance, you do not need the proxy. You can simply configure Vaultwarden's `ALLOW_ORIGINS` environment variable to include the domain where you host TheWardensKey.

---

## 7. Security & Anti-Phishing (CRITICAL)

TheWardensKey uses Bitwarden's zero-knowledge encryption architecture. This means your vault is downloaded **encrypted**, and the WebApp MUST have your Master Password to decrypt your credentials locally before sending them to the hardware.

**Because the WebApp requires your Master Password to function, Phishing is your primary threat.**
If an attacker creates a typo-squatted clone of the WebApp (e.g. `vaultn0de.io`), and you accidentally visit it and type your Master Password, the attacker instantly steals your password and your vault.

Because a malicious execution environment cannot be trusted to warn you, we strongly recommend the following strategies:

### Strategy 1: Private Self-Hosting (Recommended)

Because the WebApp is purely static HTML/CSS/JS with no backend server, you should self-host the `webapp/dist` folder on a secret, private URL (e.g. your own GitHub Pages, Cloudflare Pages, or a local NAS). A phisher cannot typo-squat you if they don't know your private domain.

### Strategy 2: "Add to Home Screen" (PWA Installation)

Once you visit the authentic URL (or your private self-hosted URL) on your Desktop or Mobile device, click **"Install App"** (Chrome/Edge) or **"Add to Home Screen"** (iOS/Android).
This creates a standalone app icon. **Only launch the WebApp using this icon.** By never using a browser URL bar, you eliminate the risk of typo-squatting entirely.

### Strategy 3: The Hardware URL Bookmark

To guarantee you always visit the correct URL when on a new PC, the ESP32 acts as a physical, un-phishable bookmark.

- **Rapidly tap the button exactly 4 times.**
- The hardware will automatically type the URL into your browser and press Enter!

_Note: For security and predictability, there is no default fallback URL. The device will only type a URL if you have explicitly configured one._

To configure your custom self-hosted URL:

1. When you first pair the device (or by manually adding it later), ensure your Bitwarden item has a custom field named `wardenskey_url` (e.g., `https://vault.my-private-nas.com`).
2. Connect your bridge via BLE in the WebApp to sync the configuration.
3. Your hardware will now securely type your custom, private URL whenever you use the 4-tap sequence!
