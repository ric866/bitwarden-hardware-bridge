FROM mcr.microsoft.com/devcontainers/cpp:ubuntu-22.04

# Prevent interactive prompts during installation
ENV DEBIAN_FRONTEND=noninteractive


# Install system dependencies: Python, Node.js tools, USB serial tools
RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 \
        python3-pip \
        python3-venv \
        curl \
        wget \
        git \
        build-essential \
        libudev-dev \
        usbutils \
        openssl \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*


# Install Python tools: esptool (ESP32 flasher), PlatformIO, Antigravity SDK
RUN python3 -m pip install --no-cache-dir \
    esptool \
    platformio

# Ensure user 'vscode' belongs to 'dialout' and 'plugdev' groups for ESP32 hardware USB flashing
RUN usermod -aG dialout,plugdev vscode || true

# Pre-create Antigravity configuration directory for persistent state
RUN mkdir -p /home/vscode/.gemini && chown -R vscode:vscode /home/vscode/.gemini
