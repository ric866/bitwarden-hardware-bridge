#pragma once
#include <Arduino.h>
#include <Preferences.h>

#define BOOT_BUTTON_PIN 0
#define MECH_BUTTON_PIN 8
#define LED_PIN 21

enum DeviceState {
  STATE_UNPAIRED,
  STATE_IDLE,
  STATE_PENDING_TX,
  STATE_ENTERING_PIN,
  STATE_READY_TO_FIRE
};

extern DeviceState currentState;
extern Preferences preferences;
extern uint8_t aesKey[32];
extern uint8_t volatileCipher[512];
extern size_t volatileCipherLen;
extern bool pendingReboot;
extern unsigned long pendingRebootTime;
extern int selectedSlot;
extern bool deviceConnected;

// Cached PIN & device config (defined in main.cpp, refreshed after BLE config write)
extern bool cachedPinEnabled;
extern String cachedPinV;
extern String cachedPin1;
extern String cachedPin2;
extern String cachedKeymap;
extern uint32_t cachedRetypeTimeout;
extern unsigned long lastTypeTime;

// In-progress PIN entry state (defined in main.cpp)
extern String currentPin;

void setLED(uint8_t r, uint8_t g, uint8_t b);
void setIdleLED();
void setPressLED();
