#pragma once
#include <Arduino.h>

bool decryptAndType(const uint8_t* payload, size_t len);
String decryptConfigPayload(const uint8_t* payload, size_t len);
