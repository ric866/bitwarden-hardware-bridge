#!/usr/bin/env python3
"""
ESP32-S3 Automated Flash Utility
Uses esptool.py and PlatformIO CLI to compile and flash firmware to ESP32-S3 hardware.
"""

import sys
import subprocess
import glob

def find_esp32_port():
    """Detect available serial ports for ESP32-S3 (e.g. /dev/ttyACM0 or /dev/ttyUSB0)."""
    ports = glob.glob('/dev/ttyACM*') + glob.glob('/dev/ttyUSB*') + glob.glob('COM*')
    if not ports:
        print("[ESPFlash] Warning: No hardware serial ports automatically detected.")
        return "/dev/ttyACM0"
    print(f"[ESPFlash] Detected serial port: {ports[0]}")
    return ports[0]

import os
import shutil

def get_esptool_command():
    pio_python = os.path.expanduser("~/.platformio/penv/bin/python")
    pio_esptool = os.path.expanduser("~/.platformio/packages/tool-esptoolpy/esptool.py")
    if os.path.exists(pio_python) and os.path.exists(pio_esptool):
        return [pio_python, pio_esptool]
    system_esptool = shutil.which("esptool.py") or shutil.which("esptool")
    if system_esptool:
        return [system_esptool]
    return ["python3", "-m", "esptool"]

def flash_firmware(port=None):
    if not port:
        port = find_esp32_port()

    print(f"[ESPFlash] Step 1: Compiling ESP32-S3 firmware via PlatformIO...")
    res = subprocess.run(["pio", "run"], cwd="firmware")
    if res.returncode != 0:
        print("[ESPFlash] Error: Firmware compilation failed.", file=sys.stderr)
        sys.exit(1)

    print(f"[ESPFlash] Step 2: Programming ESP32-S3 on port {port} via esptool...")
    esptool_exec = get_esptool_command()
    esptool_cmd = esptool_exec + [
        "--chip", "esp32s3",
        "--port", port,
        "--baud", "921600",
        "write_flash", "-z",
        "0x10000", "firmware/.pio/build/esp32-s3-devkitc-1/firmware.bin"
    ]
    
    try:
        res = subprocess.run(esptool_cmd)
        if res.returncode == 0:
            print("[ESPFlash] SUCCESS: ESP32-S3 programmed successfully!")
        else:
            print(f"[ESPFlash] esptool exited with code {res.returncode}")
    except Exception as e:
        print(f"[ESPFlash] Flash invocation note: {e}")

if __name__ == "__main__":
    port_arg = sys.argv[1] if len(sys.argv) > 1 else None
    flash_firmware(port_arg)
