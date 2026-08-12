# VaultNode - Developer Guide

## Architecture Overview

The project is split into two distinct components that operate independently and communicate via Web Bluetooth (BLE).

1. **Frontend (`/webapp`)**: A modern Progressive Web App (PWA) written in TypeScript and compiled with Webpack. It handles standard Bitwarden API communication, UI rendering, client-side payload encryption, and BLE pairing.
2. **Backend (`/firmware`)**: C++ firmware running on an ESP32-S3 microcontroller. It handles NimBLE Bluetooth connectivity, AES-GCM decryption, NVS (Non-Volatile Storage), and USB HID emulation.

---

## Local Development Environment

This repository includes a fully configured **VS Code Dev Container** to ensure all developers have an identical, isolated environment out of the box.

### Prerequisites
- Docker / Docker Desktop
- Visual Studio Code
- VS Code Dev Containers Extension (`ms-vscode-remote.remote-containers`)

### Getting Started
1. Clone the repository and open it in VS Code.
2. When prompted by VS Code, click **Reopen in Container** (or run `Dev Containers: Reopen in Container` from the Command Palette).
3. VS Code will automatically build the environment using the `.devcontainer` configuration. This provisions:
   - A primary development container pre-loaded with Node.js, Python, PlatformIO CLI, and C++ tools.
   - A local **Vaultwarden** server container (an open-source Bitwarden implementation) for safe local testing of vault APIs without touching your production Bitwarden account.
4. VS Code will automatically install the recommended extensions (PlatformIO IDE, ESLint, Prettier) inside the container.
5. All commands (e.g. `npm run build`, `pio run`) should be executed inside the VS Code integrated terminal *within* the container.
6. **Demo Data:** If you are strictly working on the WebApp UI and don't want to authenticate with Vaultwarden, the PWA will automatically load the hardcoded `DEMO_VAULT_DATA` (located in `src/bitwarden.ts`) if no active session is found. You can also export an unencrypted `.json` vault from Bitwarden and use the **Import JSON** button on the login screen to rapidly load test data without authenticating.

---

## 1. Web Application (`/webapp`)

The frontend is completely client-side. The compiled HTML, CSS, and JS bundle is flashed into the ESP32's `LittleFS` partition and served as a static site by the ESP32 WebServer ONLY if WiFi is configured. If WiFi is disabled, the WebApp can be hosted anywhere (e.g. GitHub Pages) and still function via Web Bluetooth!

### Key Technologies
- **TypeScript** (`src/app.ts`, `src/bitwarden.ts`, `src/crypto.ts`)
- **Webpack** (bundles everything into `app.js` and minifies assets)
- **Node-Forge** (handles secure client-side encryption. We do not use the Web Crypto API because it is restricted on non-HTTPS origins, which applies to the ESP32's local IP address).
- **Web Bluetooth API** (handles pairing and secure communication with the device without requiring WiFi or network access).

### Client-Side Encryption Flow
The cornerstone of the security model relies on the fact that the Bitwarden Master Password and the Hardware AES Key **never** leave the browser unencrypted.
1. The user imports a Provisioning JSON into Bitwarden which contains a randomly generated 256-bit AES Hardware Key.
2. The user authenticates with Bitwarden directly from the browser (`syncBitwardenVaultApi`).
3. The PWA pulls the AES key securely from the vault item.
4. When a user clicks a credential to send it to the bridge, `crypto.ts` encrypts the selected credential string (password, username, or TOTP) using AES-256-GCM with a random 12-byte IV. Note that the hardware bridge NEVER syncs the vault; the browser handles all vault communication and only sends the requested credentials to the bridge on demand.
5. The encrypted payload (IV + Ciphertext + Auth Tag) is transmitted to the bridge over a GATT Characteristic write.

### Development & Build
To build the frontend:
```bash
cd webapp
npm install
npm run build
```
This outputs the compiled files into `../firmware/data`, which is the directory PlatformIO uses to build the LittleFS image.

---

## 2. Firmware (`/firmware`)

The firmware is written using the Arduino framework on top of ESP-IDF, managed by PlatformIO.

### Key Components (`src/main.cpp`)
- **NimBLE**: Provides a highly optimized, low-memory Bluetooth Low Energy GATT Server.
- **WebServer / LittleFS**: Serves the PWA static files (if WiFi is enabled).
- **Preferences**: An Arduino wrapper for ESP-IDF's NVS (Non-Volatile Storage). Used for persisting the hardware pairing key, configuration variables, and Offline Slots.
- **USB HID (Keyboard)**: Emulates a standard USB keyboard. Built natively into the ESP32-S3 architecture.
- **mbedTLS**: Performs the on-device AES-GCM decryption.

### Just-In-Time (JIT) Decryption
The ESP32 stores payloads in an encrypted state (either in `volatileCipher` RAM or in `preferences` NVS). 
**The payload is strictly decrypted ONLY when the user physically presses the button.**
1. `decryptAndType()` is called.
2. The payload is separated into IV, Cipher, and Tag.
3. Decryption happens on the heap into a temporary `plaintext` buffer.
4. `Keyboard.print((char*)plaintext)` executes the USB keystrokes.
5. `memset(plaintext, 0, plaintext_len)` wipes the plaintext from RAM instantly.
6. The buffer is freed.

### Hardware Button Logic (Morse Code Engine)
The device relies on a "Morse Code" styled finite state machine for physical PIN unlocking. 
- Input from either `MECH_BUTTON_PIN` or `BOOT_BUTTON_PIN` is tracked using `millis()`.
- A press >400ms registers as a Long Press (`-`). A shorter press registers as a Tap (`.`).
- If the sequence matches a predefined PIN (loaded from NVS), the respective slot (Volatile, Slot 1, Slot 2) is decrypted and typed.

### Flashing the Device
Because the ESP32-S3 Native USB port is used for HID Keyboard emulation, **automatic software resets via the serial flasher will fail** if the firmware is active. 

**Mandatory Bootloader Sequence:**
1. Unplug device.
2. Hold BOOT button.
3. Plug device in.
4. Release BOOT button.

To compile and upload:
```bash
cd firmware
# Upload WebApp files to LittleFS partition
pio run -t uploadfs 
# Upload Firmware
pio run -t upload
```

### BLE GATT Services
- **Service UUID:** `5c1b9a0d-b5be-4a40-8c0a-000000000000`
- `STATUS_UUID` (`...0001`): Read pairing state, `pinEnabled` flag, and `deviceId` UUID.
- `PAIR_UUID` (`...0002`): Write a 68-byte binary payload: `[32-byte AES key][36-byte ASCII device_id UUID]` to pair. Legacy 32-byte (key only) also accepted.
- `TYPE_UUID` (`...0003`): Write an encrypted payload (first byte is slot ID, 0=Volatile, 1/2=Offline).
- `CONFIG_UUID` (`...0004`): Write an AES-GCM encrypted JSON payload containing PIN and WiFi configuration.

---

## 3. Public Web Hosting (Docker)

If WiFi is disabled on the ESP32 (which significantly saves power and increases security), the WebApp can be hosted on any static site hosting service or via Docker. Because the bridge operates entirely over the browser's Web Bluetooth API, the WebApp can be served from the public internet and still pair directly with your local ESP32!

**Note:** The Web Bluetooth API strictly requires **HTTPS**.

### `docker-compose.yml` (Standalone Port Mapping)
If you are using a reverse proxy (like Pangolin, Traefik, or Nginx Proxy Manager) to handle your HTTPS SSL termination, you can use this lightweight `docker-compose.yml` to serve the compiled static files using `nginx:alpine`:

```yaml
version: '3.8'

services:
  vaultnode-webapp:
    image: nginx:alpine
    container_name: vaultnode-webapp
    restart: unless-stopped
    ports:
      # Map host port 8080 to container port 80.
      # Point your reverse proxy (e.g. Pangolin) to this port.
      - "8080:80"
    volumes:
      # Mount the static files from your /dist folder into Nginx's default public directory
      - ./dist:/usr/share/nginx/html:ro
```

**Deployment Steps:**
1. Copy the compiled `webapp/dist/` contents into a folder named `dist/` next to your `docker-compose.yml`.
2. Run `docker-compose up -d`.
3. Configure your reverse proxy to route traffic to `http://<your-server-ip>:8080` and enforce HTTPS.
4. Because the WebApp includes a `manifest.json` and Service Worker, it will act as an installable PWA when visited via the secure proxy URL!
