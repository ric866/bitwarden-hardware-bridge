#include "KeyboardManager.h"
#include "Globals.h"
#include "USB.h"
#include "USBHIDKeyboard.h"

USBHIDKeyboard Keyboard;

void initKeyboard() {
  Keyboard.begin();
  USB.begin();
}

void typeDecryptedPayload(const char* plaintext, size_t len) {
  size_t mapLen = cachedKeymap.length();

  for (size_t i = 0; i < len; i++) {
    char c = plaintext[i];
    
    // Intercept inline delay commands (e.g. \x1F500\x1F = delay 500ms)
    if (c == '\x1F') {
      i++;
      String delayStr = "";
      while (i < len && plaintext[i] != '\x1F') {
        delayStr += plaintext[i];
        i++;
      }
      if (delayStr.length() > 0) {
        long ms = delayStr.toInt();
        if (ms > 0) delay(ms);
      }
      continue;
    }

    // Intercept raw keycode commands (\x1E + 1 byte keycode)
    if (c == '\x1E' && i + 1 < len) {
      uint8_t keycode = plaintext[i + 1];
      i++;
      Keyboard.write(keycode);
      delay(50);
      continue;
    }

    // Dynamic character substitution if keymap pairs exist
    if (mapLen >= 2) {
      for (size_t k = 0; k + 1 < mapLen; k += 2) {
        if (c == cachedKeymap[k]) {
          c = cachedKeymap[k + 1];
          break;
        }
      }
    }

    Keyboard.write(c);

    // Slight delay to prevent USB host from dropping keystrokes (especially on re-types)
    delay(15);
    
    // Add an additional delay after special keys to allow the OS to process them (focus shifting takes time)
    if (c == '\n' || c == '\t') {
      delay(150);
    }
  }
}

void typeString(const String& str) {
  Keyboard.print(str);
}
