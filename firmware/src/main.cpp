#include "Globals.h"
#include "BleManager.h"
#include "CryptoManager.h"
#include "KeyboardManager.h"


DeviceState currentState = STATE_UNPAIRED;
Preferences preferences;
uint8_t aesKey[32];
uint8_t volatileCipher[512];
size_t volatileCipherLen = 0;
bool pendingReboot = false;
unsigned long pendingRebootTime = 0;
int selectedSlot = -1;

// Cached PIN & device config — read once from NVS, refreshed after BLE config write
bool cachedPinEnabled = true;
String cachedPinV = "-...";
String cachedPin1 = "-..-";
String cachedPin2 = "--..";
String cachedKeymap = "";
uint32_t cachedRetypeTimeout = 10000;
unsigned long lastTypeTime = 0;



void setLED(uint8_t r, uint8_t g, uint8_t b)
{
  neopixelWrite(LED_PIN, r, g, b);
}

// ── LED Colour Palette ──────────────────────────────────────────────────────
// STATE_UNPAIRED      : Pulsing Cyan        (0, 50, 50)  – needs provisioning
// STATE_IDLE          : Dim White           (5,  5,  5)  – idle/ready
// STATE_PENDING_TX    : Amber               (60, 25,  0)  – payload loaded, waiting for PIN
// STATE_ENTERING_PIN  : Magenta flash       (60,  0, 60)  – morse input acknowledgement
// STATE_READY_TO_FIRE : Green  (slot 0)     (0, 60,  0)  – volatile payload armed
//                       Blue   (slot 1)     (0, 20, 60)  – offline slot 1 armed  (distinct from cyan)
//                       Purple (slot 2)     (40, 0, 60)  – offline slot 2 armed
// Typing success      : Teal               (0, 50, 30)  – actively typing via USB HID
// Paired OK           : Green flash        (0, 60,  0)  – BLE pair confirmed
// Decrypt fail        : Red flash          (60,  0,  0)  – wrong PIN / crypto error
// Factory reset warn  : Slow Red flash       (80,  0,  0)  – 5s hold warning
// Factory wipe        : Bright Red         (255, 0,  0) – 10s full wipe
// ─────────────────────────────────────────────────────────────────────────────

void setIdleLED()
{
  if (currentState == STATE_UNPAIRED)
    setLED(0, 50, 50);       // Cyan – unpaired
  else if (currentState == STATE_IDLE)
    setLED(5, 5, 5);         // Dim white – idle
  else if (currentState == STATE_PENDING_TX)
    setLED(60, 25, 0);       // Amber – payload waiting
  else if (currentState == STATE_READY_TO_FIRE)
  {
    if      (selectedSlot == 0) setLED(0, 60, 0);   // Green  – slot 0
    else if (selectedSlot == 1) setLED(0, 20, 60);  // Blue   – slot 1
    else if (selectedSlot == 2) setLED(40, 0, 60);  // Purple – slot 2
  }
}

// Scales the current state's idle colour to full brightness (hue preserved).
// Used for the press-acknowledgement flash. Factory reset uses its own colours.
void setPressLED()
{
  uint8_t r = 0, g = 0, b = 0;
  if      (currentState == STATE_UNPAIRED)     { r=0;  g=50; b=50; }
  else if (currentState == STATE_IDLE)         { r=5;  g=5;  b=5;  }
  else if (currentState == STATE_PENDING_TX)   { r=60; g=25; b=0;  }
  else if (currentState == STATE_ENTERING_PIN) { r=60; g=0;  b=60; }
  else if (currentState == STATE_READY_TO_FIRE)
  {
    if      (selectedSlot == 0) { r=0;  g=60; b=0;  }
    else if (selectedSlot == 1) { r=0;  g=20; b=60; }
    else if (selectedSlot == 2) { r=40; g=0;  b=60; }
  }
  uint8_t maxVal = max(r, max(g, b));
  if (maxVal == 0) { setLED(255, 255, 255); return; } // safety fallback
  // Integer-safe proportional scale: each channel → (channel * 255) / maxVal
  setLED((uint16_t)r * 255 / maxVal,
         (uint16_t)g * 255 / maxVal,
         (uint16_t)b * 255 / maxVal);
}

void setup()
{
  Serial.begin(115200);
  delay(1000);
  neopixelWrite(LED_PIN, 0, 0, 0);
  setLED(60, 20, 0); // Startup: brief orange flash

  pinMode(BOOT_BUTTON_PIN, INPUT_PULLUP);
  pinMode(MECH_BUTTON_PIN, INPUT_PULLUP);

  initKeyboard();



  preferences.begin("bitwarden", false);
  if (preferences.getBytesLength("aes_key") == 32)
  {
    preferences.getBytes("aes_key", aesKey, 32);
    currentState = STATE_IDLE;
  }
  else
  {
    currentState = STATE_UNPAIRED;
  }

  String deviceName = preferences.getString("device_name", "bitwarden-bridge");


  setupBLE(deviceName);

  // Cache PIN & device config so loop() never hits NVS on every iteration
  cachedPinEnabled = preferences.getBool("pin_enabled", true);
  cachedPinV = preferences.getString("pin_v", "-...");
  cachedPin1 = preferences.getString("pin_1", "-..-");
  cachedPin2 = preferences.getString("pin_2", "--..");
  cachedKeymap = preferences.getString("keymap", "");
  cachedRetypeTimeout = preferences.getUInt("retype_timeout", 10) * 1000;

  setIdleLED();
}

bool isBtnPressed = false;
unsigned long btnPressStart = 0;
String currentPin = "";
unsigned long lastPinInputTime = 0;
int tapCount = 0;
unsigned long lastTapTime = 0;

void executeSlot(int slot)
{
  if (slot == 0 && volatileCipherLen > 0)
  {
    decryptAndType(volatileCipher, volatileCipherLen);
  }
  else if (slot == 1)
  {
    size_t len = preferences.getBytesLength("slot1");
    if (len > 0)
    {
      uint8_t *buf = (uint8_t *)malloc(len);
      preferences.getBytes("slot1", buf, len);
      decryptAndType(buf, len);
      free(buf);
    }
  }
  else if (slot == 2)
  {
    size_t len = preferences.getBytesLength("slot2");
    if (len > 0)
    {
      uint8_t *buf = (uint8_t *)malloc(len);
      preferences.getBytes("slot2", buf, len);
      decryptAndType(buf, len);
      free(buf);
    }
  }
}

void loop()
{

  if (pendingReboot && millis() - pendingRebootTime > 2000)
    ESP.restart();

  bool bootLow = (digitalRead(BOOT_BUTTON_PIN) == LOW);
  bool mechLow = (digitalRead(MECH_BUTTON_PIN) == LOW);
  bool btnState = bootLow || mechLow;

  if (btnState)
  {
    if (!isBtnPressed)
    {
      isBtnPressed = true;
      btnPressStart = millis();
      // Acknowledge press: full-brightness version of current state colour
      setPressLED();
      delay(25);
      setIdleLED();
    }
    else
    {
      unsigned long held = millis() - btnPressStart;
      if (held >= 10000 && bootLow)
      {
        // Wipe confirmed — solid bright red, clear NVS, restart
        setLED(255, 0, 0);
        preferences.clear();
        delay(2000); // Hold red visibly before restarting
        ESP.restart();
      }
      else if (held >= 5000 && bootLow)
      {
        // Warning window (5-10s): slow red flash to signal danger
        setLED(80, 0, 0);
        delay(300);
        setLED(0, 0, 0);
        delay(300);
      }
    }
  }
  else
  {
    if (isBtnPressed)
    {
      isBtnPressed = false;
      unsigned long duration = millis() - btnPressStart;
      setIdleLED(); // Restore LED after any factory-reset flash

      if (duration > 50)
      { // Ignore sub-50ms bounces
        bool isLongPress = (duration >= 400);
        
        // Universal tap tracking
        if (!isLongPress) {
            tapCount++;
            lastTapTime = millis();
        } else {
            tapCount = 0;
        }

        if (currentState == STATE_READY_TO_FIRE)
        {
          if (isLongPress)
          {
            // Long press = cancel; do NOT wipe volatile payload (persist until power cycle or replace)
            currentState = (volatileCipherLen > 0) ? STATE_PENDING_TX : STATE_IDLE;
            lastTypeTime = 0;
            setIdleLED();
          }
          else
          {
            // Short press = fire (remains in READY_TO_FIRE for re-typing)
            executeSlot(selectedSlot);
            lastTypeTime = millis();
            setIdleLED();
          }
        }
        else if (cachedPinEnabled)
        {
          if (currentState == STATE_ENTERING_PIN)
          {
            // Morse character acknowledged — flash Magenta on release, then brief off
            setLED(60, 0, 60);
            delay(60);
            setLED(0, 0, 0);
            delay(80);
            currentPin += (isLongPress ? "-" : ".");
            lastPinInputTime = millis();

            if (currentPin == cachedPinV)
            {
              selectedSlot = 0;
              currentState = STATE_READY_TO_FIRE;
              currentPin = "";
              lastTypeTime = 0;
            }
            else if (currentPin == cachedPin1)
            {
              selectedSlot = 1;
              currentState = STATE_READY_TO_FIRE;
              currentPin = "";
              lastTypeTime = 0;
            }
            else if (currentPin == cachedPin2)
            {
              selectedSlot = 2;
              currentState = STATE_READY_TO_FIRE;
              currentPin = "";
              lastTypeTime = 0;
            }
            setIdleLED();
          }
          else if (currentState == STATE_PENDING_TX || currentState == STATE_IDLE)
          {
            // First character of PIN — transition into PIN entry mode
            currentState = STATE_ENTERING_PIN;
            setLED(60, 0, 60);
            delay(60);
            setLED(0, 0, 0);
            delay(80);
            currentPin = (isLongPress ? "-" : ".");
            lastPinInputTime = millis();
            setIdleLED();
          }
        }
        else
        {
          // Long press shortcut for slot 0 (when PIN disabled)
          if (isLongPress && (currentState == STATE_IDLE || currentState == STATE_PENDING_TX))
          {
            selectedSlot = 0;
            currentState = STATE_READY_TO_FIRE;
            lastTypeTime = 0;
            setIdleLED();
          }
        }
      }
    }
  }

  // Universal tap timeout evaluation
  if (tapCount > 0 && millis() - lastTapTime > 600)
  {
    if (tapCount == 4)
    {
      // ALWAYS type URL on exactly 4 taps (if configured)
      String url = preferences.getString("wardenskey_url", "");
      if (url.length() > 0) {
        setLED(0, 50, 30); // Teal
        typeString(url);
        typeString("\n");
        setIdleLED();
      }
      
      // Reset any pending PIN entry state
      if (currentState == STATE_ENTERING_PIN) {
        currentPin = "";
        currentState = (volatileCipherLen > 0) ? STATE_PENDING_TX : STATE_IDLE;
      }
    }
    else if (!cachedPinEnabled)
    {
      // If PIN is disabled, process other taps for offline slots
      if (tapCount == 1)
      {
        selectedSlot = 0;
        currentState = STATE_READY_TO_FIRE;
        lastTypeTime = 0;
      }
      else if (tapCount == 2)
      {
        selectedSlot = 1;
        currentState = STATE_READY_TO_FIRE;
        lastTypeTime = 0;
      }
      else if (tapCount >= 3)
      {
        selectedSlot = 2; // Restored to 3 taps
        currentState = STATE_READY_TO_FIRE;
        lastTypeTime = 0;
      }
    }
    
    tapCount = 0;
    setIdleLED();
  }

  // PIN entry timeout
  if (currentState == STATE_ENTERING_PIN && millis() - lastPinInputTime > 1500)
  {
    currentPin = "";
    currentState = (volatileCipherLen > 0) ? STATE_PENDING_TX : STATE_IDLE;
    // Red double-flash = PIN timeout
    setLED(60, 0, 0);
    delay(150);
    setLED(0, 0, 0);
    delay(80);
    setLED(60, 0, 0);
    delay(150);
    setIdleLED();
  }

  // Re-type timeout evaluation (armed slot returns to idle after timeout)
  if (currentState == STATE_READY_TO_FIRE && lastTypeTime > 0 && millis() - lastTypeTime > cachedRetypeTimeout)
  {
    currentState = (volatileCipherLen > 0) ? STATE_PENDING_TX : STATE_IDLE;
    lastTypeTime = 0;
    setIdleLED();
  }

  // LED Pulsing logic for Idle/Unpaired states
  static unsigned long lastPulseUpdate = 0;
  static bool wasPulsing = false;
  if (!isBtnPressed && currentState != STATE_ENTERING_PIN)
  {
    bool shouldPulse = (currentState == STATE_UNPAIRED || (currentState == STATE_IDLE && !deviceConnected));
    if (shouldPulse)
    {
      if (millis() - lastPulseUpdate > 30) // ~33 FPS
      {
        lastPulseUpdate = millis();
        long t = millis() % 2000;
        float factor = (t < 1000) ? (t / 1000.0) : ((2000 - t) / 1000.0);
        
        if (currentState == STATE_UNPAIRED)
          setLED(0, 10 + 40 * factor, 10 + 40 * factor); // Cyan pulse
        else
          setLED(1 + 4 * factor, 1 + 4 * factor, 1 + 4 * factor); // Dim white pulse
      }
      wasPulsing = true;
    }
    else if (wasPulsing)
    {
      wasPulsing = false;
      setIdleLED();
    }
  }
}
