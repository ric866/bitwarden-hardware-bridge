#pragma once
#include <Arduino.h>

void setupBLE(const String& deviceName);
bool applyConfig(const String& body);
