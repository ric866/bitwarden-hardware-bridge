#pragma once
#include <Arduino.h>

void initKeyboard();
void typeDecryptedPayload(const char* plaintext, size_t len);
void typeString(const String& str);
