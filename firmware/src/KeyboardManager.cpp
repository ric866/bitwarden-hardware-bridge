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
    
    // Add a slight delay after special keys to allow the OS to process them
    if (c == '\n' || c == '\t') {
      delay(50);
    }
  }
}
