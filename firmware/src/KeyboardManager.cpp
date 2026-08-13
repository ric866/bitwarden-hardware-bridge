#include "KeyboardManager.h"
#include "USB.h"
#include "USBHIDKeyboard.h"

USBHIDKeyboard Keyboard;

void initKeyboard() {
  Keyboard.begin();
  USB.begin();
}

void typeDecryptedPayload(const char* plaintext, size_t len) {
  for (size_t i = 0; i < len; i++) {
    char c = plaintext[i];
    Keyboard.write(c);
    
    // Add a slight delay after special keys to allow the OS to process them
    if (c == '\n' || c == '\t') {
      delay(50);
    }
  }
}
