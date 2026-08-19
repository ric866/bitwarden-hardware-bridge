# TheWardensKey - Bitwarden Hardware Password Bridge (ESP32-S3 USB HID)

A secure, multi-node hardware password bridge consisting of a **Bitwarden WebApp / PWA** and **ESP32-S3 Firmware**.

The webapp connects to your Bitwarden vault, decrypts your credentials securely in the browser using your Master Password, and then re-encrypts the selected payload using a unique AES-256-GCM hardware key. It transmits the payload directly to an ESP32-S3 microcontroller via Web Bluetooth (BLE). The hardware decrypts the credential string locally and types it out as a native USB HID Keyboard only after a physical PIN sequence is entered. The hardware bridge NEVER syncs your vault; your browser handles all vault communication and only sends the requested credentials to the bridge on demand.

---

## Key Features

- **Zero Host-Side Daemons**: Operates via Web Bluetooth directly from your browser. No host software agents, drivers, or local background daemons are required!
- **Bitwarden Vault Integration**: Managed entirely through your Bitwarden vault. Bridge configuration (PINs, Device Name, Retype Timeout) and AES keys are synced from your vault.
- **AES-256-GCM Encryption**: Encrypts credentials in the browser using the **Native Web Crypto API** prior to BLE transmission, ensuring the hardware never sees plaintext until physically triggered.
- **Zero-Knowledge JIT Decryption**: Bitwarden servers only store ciphertext. The browser downloads the vault and decrypts *metadata* (titles/URLs) in RAM. **Passwords remain encrypted in the browser's RAM** until the exact moment you click "Send to Bridge", at which point the password is Just-In-Time (JIT) decrypted and instantly re-encrypted with the Hardware AES Key before transmission.
- **Physical Morse-Code PIN**: Requires physical user presence via a Morse-code PIN entered on a physical button to unlock the payload and inject keystrokes.
- **Offline Slots**: Save up to 2 encrypted credential strings directly into the hardware's Non-Volatile Memory for true offline typing without a browser.
- **Anti-Phishing Hardware Bookmark**: Rapidly tapping the button 4 times acts as an un-phishable hardware bookmark, injecting your custom, private self-hosted WebApp URL directly into your browser to prevent typo-squatting.
- **Low Power BLE**: Operates purely as an ultra low-power BLE HID device, ensuring long battery life, with built-in auto-retry logic for connection stability.
- **JSON Provisioning**: Initial pairing generates a Bitwarden Vault JSON payload for immediate importing, completely removing the need to manage secret keys manually.

---

## Directory Structure

```
bitwarden-hardware-bridge/
├── .devcontainer/         # WSL / Docker VS Code Dev Container environment
│   ├── devcontainer.json  # Multi-container dev environment configuration
│   ├── docker-compose.yml # App + Local Bitwarden Vaultwarden server setup
│   └── Dockerfile         # Ubuntu 22.04 + Chrome + esptool + PlatformIO
├── webapp/                # Bitwarden WebApp / PWA
│   ├── package.json       # TypeScript & Webpack build tooling
│   ├── src/               # WebApp source files (app, bitwarden, crypto)
│   └── dist/              # Built WebApp bundle
├── firmware/              # ESP32-S3 PlatformIO Firmware
│   ├── platformio.ini     # ESP32-S3 DevKitC-1 with NimBLE & USB CDC/HID configuration
│   └── src/               # BLE GATT server & USB HID Keyboard firmware
└── README.md              # Repository documentation and setup guide
```

---

## Docker Compose (Production Ready)

If you want to host the WebApp bridge securely for yourself or others, use the provided Docker Compose stack:

```bash
cd docker-compose
docker-compose up -d --build
```
This deploys a highly-optimized Nginx container that serves the WebApp and acts as a hardened, dynamic CORS proxy. It natively intercepts preflight requests and spoofs origins, bypassing all Bitwarden CORS restrictions. See the `docker-compose/README.md` for critical SSL requirements and optional Vaultwarden integration.

---

## Command Quick Reference

| Action | Command | Description |
| :--- | :--- | :--- |
| **Build WebApp** | `cd webapp && npm run build` | Compiles TypeScript & Webpack bundle into `webapp/dist` |

| **Build Firmware** | `cd firmware && pio run` | Compiles ESP32-S3 firmware binary via PlatformIO |
| **Flash ESP32-S3** | `cd firmware && pio run -t upload` | Programs connected ESP32-S3 chip (Requires BOOT button sequence) |

---

## Getting Started

Check out the [User Guide](USER_GUIDE.md) for instructions on setting up your bridge, importing the provisioning JSON, and using the Morse Code PIN system.

For technical details and security architecture, refer to the [Architecture](ARCHITECTURE.md) and [Developer Guide](DEVELOPER_GUIDE.md) documents.
