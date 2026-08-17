# TheWardensKey Hardware Tests

This directory contains scripts and tools for debugging and verifying the hardware bridge's operation at a low level.

## `test_keyboard.py`

This script intercepts and prints raw USB Human Interface Device (HID) events directly from the Linux `/dev/input/` subsystem. It is extremely useful for verifying that the ESP32 firmware is outputting exact keystroke sequences and for analyzing millisecond-precision timing logic (to diagnose OS-level debouncing or dropped packets).

### Requirements

You must run this script in an environment with access to the physical USB input devices (such as a Linux host machine or a Docker container with the USB device passed through).

1. Install the `evdev` Python package:
   ```bash
   sudo apt update
   sudo apt install python3-evdev
   # or
   pip3 install evdev
   ```

### Usage

1. Plug in TheWardensKey device to your machine.
2. Ensure the USB device is passed through to your container (if using Docker).
3. Run the script as `root` (required to grab exclusive access to the `/dev/input/eventX` interface):
   ```bash
   sudo python3 test_keyboard.py
   ```
4. If multiple keyboards are detected, the script will prompt you to select the correct one.
5. Once running, trigger a credential injection from the device (e.g., tap your PIN or click the button). 
6. The script will intercept the keystrokes (preventing them from typing into your terminal) and print a highly detailed millisecond-by-millisecond timing log of every `DOWN` and `UP` HID event.
7. Press `Ctrl+C` to exit and release the USB device.
