#include "KeyboardManager.h"
#include "Globals.h"
#include "USB.h"
#include "USBHIDKeyboard.h"

USBHIDKeyboard Keyboard;

void initKeyboard() {
  Keyboard.begin();
  USB.begin();
}

// Helper function for precision blocking delays
void blocking_delay(uint32_t ms) {
  delayMicroseconds(ms * 1000);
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
      blocking_delay(20);
      Keyboard.press(keycode);
      blocking_delay(30);
      Keyboard.release(keycode);
      blocking_delay(150);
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

    if (c == '\t') {
      blocking_delay(20);
      Keyboard.press(KEY_TAB);
      blocking_delay(30); // 30ms physical hold time
      Keyboard.release(KEY_TAB);
      blocking_delay(150); // Focus shift time
    } else if (c == '\n') {
      blocking_delay(20);
      Keyboard.press(KEY_RETURN);
      blocking_delay(30);
      Keyboard.release(KEY_RETURN);
      blocking_delay(150);
    } else {
      Keyboard.write(c);
      blocking_delay(10); // Throttle normal typing to ~50 WPM
    }
  }
}

void typeString(const String& str) {
  Keyboard.print(str);
}
