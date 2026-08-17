import evdev
import sys

def main():
    devices = [evdev.InputDevice(path) for path in evdev.list_devices()]
    
    keyboard_devices = []
    for device in devices:
        # Check if device has keyboard capabilities (EV_KEY and KEY_A)
        if evdev.ecodes.EV_KEY in device.capabilities():
            if evdev.ecodes.KEY_A in device.capabilities()[evdev.ecodes.EV_KEY]:
                keyboard_devices.append(device)
    
    if not keyboard_devices:
        print("No keyboard devices found. Are you running as root or is the USB passed through correctly?")
        sys.exit(1)
        
    print("Found the following keyboard devices:")
    for i, device in enumerate(keyboard_devices):
        print(f"[{i}] {device.path} - {device.name}")
        
    if len(keyboard_devices) > 1:
        choice = input("Enter the number of the device to monitor (default 0): ")
        try:
            choice_idx = int(choice)
            device = keyboard_devices[choice_idx]
        except (ValueError, IndexError):
            device = keyboard_devices[0]
    else:
        device = keyboard_devices[0]
        
    print(f"\nMonitoring {device.name} at {device.path}...")
    print("Press Ctrl+C to exit.\n")
    
    try:
        # Grab the device to prevent keystrokes from going to the console
        device.grab()
        for event in device.read_loop():
            if event.type == evdev.ecodes.EV_KEY:
                key_event = evdev.categorize(event)
                state = "DOWN" if key_event.keystate == 1 else "UP" if key_event.keystate == 0 else "HOLD"
                print(f"{state:4} | {key_event.keycode} | Code: {key_event.scancode}")
    except KeyboardInterrupt:
        print("\nExiting...")
    except Exception as e:
        print(f"Error reading device: {e}")
    finally:
        try:
            device.ungrab()
        except Exception:
            pass

if __name__ == "__main__":
    main()
