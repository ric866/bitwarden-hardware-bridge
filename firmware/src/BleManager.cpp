
#include "BleManager.h"
#include "Globals.h"
#include "CryptoManager.h"
#include <NimBLEDevice.h>
#include <WiFi.h>

#define BLE_SERVICE_UUID        "5c1b9a0d-b5be-4a40-8c0a-000000000000"
#define BLE_CHAR_STATUS_UUID    "5c1b9a0d-b5be-4a40-8c0a-000000000001"
#define BLE_CHAR_PAIR_UUID      "5c1b9a0d-b5be-4a40-8c0a-000000000002"
#define BLE_CHAR_TYPE_UUID      "5c1b9a0d-b5be-4a40-8c0a-000000000003"
#define BLE_CHAR_CONFIG_UUID    "5c1b9a0d-b5be-4a40-8c0a-000000000004"

bool deviceConnected = false;

bool applyConfig(const String& body) {
    bool rebootNeeded = false;

    // Explicit bi-directional check so "pin_enabled":false actually disables the PIN
    bool pinTrue  = (body.indexOf("\"pin_enabled\":true")  != -1) ||
                    (body.indexOf("\"pin_enabled\": true")  != -1);
    bool pinFalse = (body.indexOf("\"pin_enabled\":false") != -1) ||
                    (body.indexOf("\"pin_enabled\": false") != -1);
    bool pin_enabled = pinTrue && !pinFalse;
    preferences.putBool("pin_enabled", pin_enabled);

    int dn_start = body.indexOf("\"device_name\":\"");
    if (dn_start != -1) {
      dn_start += 15;
      int dn_end = body.indexOf("\"", dn_start);
      String newName = body.substring(dn_start, dn_end);
      String oldName = preferences.getString("device_name", "wardenskey");
      // Name change requires reboot so BLE advertising + mDNS hostname both update
      if (newName.length() > 0 && newName != oldName) rebootNeeded = true;
      preferences.putString("device_name", newName);
    }
    
    int v_start = body.indexOf("\"pin_v\":\"");
    if (v_start != -1) {
      v_start += 9;
      int v_end = body.indexOf("\"", v_start);
      preferences.putString("pin_v", body.substring(v_start, v_end));
    }
    
    int p1_start = body.indexOf("\"pin_1\":\"");
    if (p1_start != -1) {
      p1_start += 9;
      int p1_end = body.indexOf("\"", p1_start);
      preferences.putString("pin_1", body.substring(p1_start, p1_end));
    }
    
    int p2_start = body.indexOf("\"pin_2\":\"");
    if (p2_start != -1) {
      p2_start += 9;
      int p2_end = body.indexOf("\"", p2_start);
      preferences.putString("pin_2", body.substring(p2_start, p2_end));
    }
    


    int rt_start = body.indexOf("\"retype_timeout\":\"");
    if (rt_start == -1) rt_start = body.indexOf("\"retype_timeout\":");
    if (rt_start != -1) {
      int val_start = body.indexOf(":", rt_start) + 1;
      while (val_start < (int)body.length() && (body[val_start] == ' ' || body[val_start] == '"')) val_start++;
      int val_end = val_start;
      while (val_end < (int)body.length() && body[val_end] >= '0' && body[val_end] <= '9') val_end++;
      if (val_end > val_start) {
        uint32_t sec = body.substring(val_start, val_end).toInt();
        preferences.putUInt("retype_timeout", sec);
      }
    }

    int km_start = body.indexOf("\"keymap\":\"");
    if (km_start != -1) {
      km_start += 10;
      int km_end = body.indexOf("\"", km_start);
      preferences.putString("keymap", body.substring(km_start, km_end));
    }
    
    int url_start = body.indexOf("\"wardenskey_url\":\"");
    if (url_start != -1) {
      url_start += 18;
      int url_end = body.indexOf("\"", url_start);
      preferences.putString("wardenskey_url", body.substring(url_start, url_end));
    }
    
    return rebootNeeded;
}

NimBLECharacteristic* pStatusChar = nullptr;

void updateStatusChar() {
    if (!pStatusChar) return;
    String deviceId = preferences.getString("device_id", "");
    String json = "{";
    json += "\"paired\":"    + String(currentState != STATE_UNPAIRED ? "true" : "false") + ",";
    json += "\"pinEnabled\":" + String(cachedPinEnabled ? "true" : "false") + ",";
    json += "\"deviceId\":\"" + (deviceId.length() > 0 ? deviceId : WiFi.macAddress()) + "\"";
    json += "}";
    pStatusChar->setValue((const uint8_t*)json.c_str(), json.length());
}

class BleConfigCallbacks: public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar) {
        if (currentState == STATE_UNPAIRED) return;
        std::string value = pChar->getValue();
        String decrypted = decryptConfigPayload((const uint8_t*)value.data(), value.length());
        
        if (decrypted.length() > 0) {
            bool requiresReboot = applyConfig(decrypted);
            Serial.println("[BLE] Config decrypted and applied via BLE");
            
            // Refresh cached PIN & device config so changes take effect immediately
            cachedPinEnabled = preferences.getBool("pin_enabled", true);
            cachedPinV  = preferences.getString("pin_v",  "-...");
            cachedPin1  = preferences.getString("pin_1",  "-..-");
            cachedPin2  = preferences.getString("pin_2",  "--..");
            cachedKeymap = preferences.getString("keymap", "");
            cachedRetypeTimeout = preferences.getUInt("retype_timeout", 10) * 1000;

            // If PIN was just disabled, flush any in-progress PIN entry so the
            // state machine doesn't get stuck in STATE_ENTERING_PIN
            if (!cachedPinEnabled && currentState == STATE_ENTERING_PIN) {
                currentPin = "";
                currentState = (volatileCipherLen > 0) ? STATE_PENDING_TX : STATE_IDLE;
                Serial.println("[BLE] PIN disabled — flushed in-progress PIN entry");
            }

            // Update status so the PWA can verify pinEnabled was applied
            updateStatusChar();
            
            // If Wi-Fi details changed, reboot asynchronously so GATT ACK can be sent
            if (requiresReboot) {
                Serial.println("[BLE] WiFi Config changed. Rebooting in 2 seconds...");
                pendingReboot = true;
                pendingRebootTime = millis();
            }
        } else {
            Serial.println("[BLE] Config decryption failed!");
        }
    }
};

class BlePairCallbacks: public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar) {
        std::string value = pChar->getValue();

        // Accept 32-byte (key only, legacy) or 68-byte (key + 36-char device_id UUID)
        if (value.length() == 32 || value.length() == 68) {
            memcpy(aesKey, value.data(), 32);
            preferences.putBytes("aes_key", aesKey, 32);

            if (value.length() == 68) {
                // Next 36 bytes are the ASCII device_id UUID
                String deviceId = String(value.data() + 32, 36);
                preferences.putString("device_id", deviceId);
                Serial.print("[BLE] Device ID stored: ");
                Serial.println(deviceId);
            }

            currentState = STATE_IDLE;
            updateStatusChar();
            Serial.println("[BLE] Paired and AES Key Saved.");
            // Green flash = BLE pair confirmed
            setLED(0, 60, 0);
            delay(400);
            setLED(0, 0, 0);
            delay(100);
            setLED(0, 60, 0);
            delay(400);
            setIdleLED();
        } else {
            Serial.println("[BLE] Invalid Pair Key Length.");
        }
    }
};

class BleTypeCallbacks: public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pChar) {
        if (currentState == STATE_UNPAIRED) return;
        
        std::string value = pChar->getValue();
        size_t len = value.length();
        
        if (len == 1 && value[0] == (char)0xFF) {
            // WebApp triggered a lock/clear command
            volatileCipherLen = 0;
            if ((currentState == STATE_PENDING_TX || currentState == STATE_READY_TO_FIRE) && selectedSlot == 0) {
                currentState = STATE_IDLE;
            }
            setIdleLED();
            Serial.println("[BLE] Volatile payload cleared via Lock command.");
            return;
        }

        if (len < 29 || len > 513) return;

        uint8_t slot = value[0];
        const uint8_t* payload = (const uint8_t*)value.data() + 1;
        size_t payloadLen = len - 1;

        if (slot == 0) {
            memcpy(volatileCipher, payload, payloadLen);
            volatileCipherLen = payloadLen;
            currentState = STATE_PENDING_TX;
            Serial.println("[BLE] Payload stored in volatile RAM.");
        } else if (slot == 1) {
            preferences.putBytes("slot1", payload, payloadLen);
            Serial.println("[BLE] Payload stored in Slot 1.");
        } else if (slot == 2) {
            preferences.putBytes("slot2", payload, payloadLen);
            Serial.println("[BLE] Payload stored in Slot 2.");
        }

        // Amber pulse = payload received / stored
        setLED(60, 25, 0);
        delay(300);
        setIdleLED();
    }
};

class BleServerCallbacks : public NimBLEServerCallbacks {
    void onConnect(NimBLEServer* pServer) {
        Serial.println("[BLE] Client Connected");
        deviceConnected = true;
    }
    void onDisconnect(NimBLEServer* pServer) {
        Serial.println("[BLE] Client Disconnected. Restarting advertising...");
        deviceConnected = false;
        
        // Auto-wipe volatile credentials when physical connection drops
        volatileCipherLen = 0;
        if ((currentState == STATE_PENDING_TX || currentState == STATE_READY_TO_FIRE) && selectedSlot == 0) {
            currentState = STATE_IDLE;
        }
        
        NimBLEDevice::startAdvertising();
    }
};

void setupBLE(const String& deviceName) {
    NimBLEDevice::init(deviceName.c_str());
    NimBLEServer* pServer = NimBLEDevice::createServer();
    pServer->setCallbacks(new BleServerCallbacks());
    NimBLEService* pService = pServer->createService(BLE_SERVICE_UUID);

    pStatusChar = pService->createCharacteristic(
        BLE_CHAR_STATUS_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY
    );
    updateStatusChar();

    NimBLECharacteristic* pPairChar = pService->createCharacteristic(
        BLE_CHAR_PAIR_UUID, NIMBLE_PROPERTY::WRITE
    );
    pPairChar->setCallbacks(new BlePairCallbacks());

    NimBLECharacteristic* pTypeChar = pService->createCharacteristic(
        BLE_CHAR_TYPE_UUID, NIMBLE_PROPERTY::WRITE
    );
    pTypeChar->setCallbacks(new BleTypeCallbacks());

    NimBLECharacteristic* pConfigChar = pService->createCharacteristic(
        BLE_CHAR_CONFIG_UUID, NIMBLE_PROPERTY::WRITE
    );
    pConfigChar->setCallbacks(new BleConfigCallbacks());

    pService->start();
    NimBLEAdvertising* pAdvertising = NimBLEDevice::getAdvertising();
    pAdvertising->addServiceUUID(BLE_SERVICE_UUID);
    pAdvertising->setScanResponse(true);
    pAdvertising->start();
    Serial.println("[BLE] Advertising started.");
}
