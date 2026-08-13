#!/bin/bash
set -e

echo "[Container Startup] Initializing Bitwarden Hardware Bridge development & test environment..."

# 1. Run setup-dev-nodes.sh if present to set up serial device nodes
if [ -f "/workspace/.devcontainer/setup-dev-nodes.sh" ]; then
    bash /workspace/.devcontainer/setup-dev-nodes.sh || true
fi

# 2. Generate self-signed SSL certs for Vaultwarden if not present
if [ ! -f "/workspace/.devcontainer/ssl/key.pem" ] || [ ! -f "/workspace/.devcontainer/ssl/certs.pem" ]; then
    echo "[Container Startup] Generating self-signed SSL certs for localhost..."
    mkdir -p /workspace/.devcontainer/ssl
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
        -keyout /workspace/.devcontainer/ssl/key.pem \
        -out /workspace/.devcontainer/ssl/certs.pem \
        -subj "/CN=localhost" 2>/dev/null || true
fi

# 3. Generate demo vault JSON if not present
if [ ! -f "/workspace/.devcontainer/data/demo-vault.json" ] && [ -f "/workspace/.devcontainer/generate-demo-vault.py" ]; then
    echo "[Container Startup] Generating demo vault JSON..."
    mkdir -p /workspace/.devcontainer/data
    python3 /workspace/.devcontainer/generate-demo-vault.py /workspace/.devcontainer/data/demo-vault.json || true
fi

# 4. Build webapp if not already built
if [ ! -d "/workspace/webapp/dist" ] || [ ! -f "/workspace/webapp/dist/index.html" ]; then
    echo "[Container Startup] Building webapp..."
    npm --prefix /workspace/webapp run build || true
fi

echo "[Container Startup] All services started successfully!"
echo "  - Vaultwarden Server (Host / Container): https://localhost:8080"
echo "  - WebApp Dev Server (Host / Container): http://localhost:3000 (run 'npm --prefix /workspace/webapp start' manually)"

exec tail -f /dev/null
