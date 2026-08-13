#include "CryptoManager.h"
#include "Globals.h"
#include "KeyboardManager.h"
#include <mbedtls/gcm.h>

bool decryptAndType(const uint8_t* payload, size_t len) {
  if (len < 28) return false;

  const uint8_t* iv = payload;
  const uint8_t* ciphertext = payload + 12;
  size_t cipherLen = len - 28;
  const uint8_t* tag = payload + 12 + cipherLen;

  uint8_t* plaintext = (uint8_t*)malloc(cipherLen + 1);
  mbedtls_gcm_context gctx;
  mbedtls_gcm_init(&gctx);
  mbedtls_gcm_setkey(&gctx, MBEDTLS_CIPHER_ID_AES, aesKey, 256);
  
  int ret = mbedtls_gcm_auth_decrypt(&gctx, cipherLen, iv, 12, NULL, 0, tag, 16, ciphertext, plaintext);
  mbedtls_gcm_free(&gctx);

  if (ret != 0) {
    free(plaintext);
    // Red double-flash = decryption / auth failure
    setLED(60, 0, 0); delay(150); setLED(0,0,0); delay(80);
    setLED(60, 0, 0); delay(150); setIdleLED();
    Serial.println("[DECRYPT] Auth failed");
    return false;
  }

  plaintext[cipherLen] = '\0';
  
  Serial.println("[DECRYPT] Success! Emulating Keyboard...");
  setLED(0, 50, 30); // Teal = actively typing via USB HID
  
  typeDecryptedPayload((const char*)plaintext, cipherLen);
  
  memset(plaintext, 0, cipherLen + 1);
  free(plaintext);
  
  delay(500);
  setIdleLED();
  currentState = STATE_IDLE;
  return true;
}

String decryptConfigPayload(const uint8_t* payload, size_t len) {
  if (len < 28) return "";
  const uint8_t* iv = payload;
  const uint8_t* ciphertext = payload + 12;
  size_t cipherLen = len - 28;
  const uint8_t* tag = payload + 12 + cipherLen;

  uint8_t* plaintext = (uint8_t*)malloc(cipherLen + 1);
  mbedtls_gcm_context gctx;
  mbedtls_gcm_init(&gctx);
  mbedtls_gcm_setkey(&gctx, MBEDTLS_CIPHER_ID_AES, aesKey, 256);
  
  int ret = mbedtls_gcm_auth_decrypt(&gctx, cipherLen, iv, 12, NULL, 0, tag, 16, ciphertext, plaintext);
  mbedtls_gcm_free(&gctx);

  if (ret != 0) {
    free(plaintext);
    return "";
  }
  
  plaintext[cipherLen] = '\0';
  String result = (const char*)plaintext;
  
  memset(plaintext, 0, cipherLen + 1);
  free(plaintext);
  return result;
}
