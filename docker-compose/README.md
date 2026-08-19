# TheWardensKey Production Stack

This `docker-compose` folder contains everything you need to deploy TheWardensKey WebApp as a production-grade service via Docker, Portainer, or Komodo.

## What is included?
1. **The WebApp**: A lightweight Nginx Alpine container serving the compiled Progressive Web App (PWA).
2. **The Dynamic Proxy**: Nginx is pre-configured to natively intercept and dynamically route CORS requests, meaning you don't need a separate Node.js or Python backend.
3. **Hardened Headers**: Strict Content Security Policies (CSP), `nosniff`, and XSS protection are bundled automatically.
4. **Vaultwarden (Optional)**: A commented-out template for a complete, self-contained password ecosystem.

## Usage
Simply run the following command to build and launch the stack:
```bash
docker-compose up -d --build
```

The WebApp will be exposed on `http://localhost:8080`.

## ⚠️ CRITICAL: SSL/HTTPS Required!
Modern browsers strictly restrict the **Web Serial API** (Bluetooth/USB) and the **WebCrypto API** to "Secure Contexts" only. This means the WebApp **must** be accessed over `https://`. 

If you try to access the bridge over standard HTTP in a production environment (other than `localhost`), it will refuse to connect to your hardware key and will fail to decrypt your vault.

**You must place this container behind an SSL-terminating reverse proxy.**
Popular solutions include:
* **Cloudflare Tunnels** (Highly recommended, zero port-forwarding)
* **Nginx Proxy Manager** (NPM)
* **Traefik**

## Optional: Self-Hosted Vaultwarden
If you want to host your own Vaultwarden instance alongside the bridge:
1. Open `docker-compose.yml`
2. Uncomment the `vaultwarden` service, the `vw-data` volume, and the `bridge_network`.
3. Restart the stack. Vaultwarden will be available on port `8081`.
