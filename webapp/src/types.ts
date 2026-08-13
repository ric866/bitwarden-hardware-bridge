/**
 * Bitwarden Vault Item and Hardware Bridge Data Structures
 */

export interface BitwardenFolder {
  id: string;
  name: string;
}

export interface BitwardenCustomField {
  name: string;
  value: string;
}

export interface BitwardenVaultItem {
  id: string;
  folderId?: string | null;
  name: string;
  uri: string;
  username: string;
  encryptedPassword?: string; // Stored in RAM as ciphertext
  totp?: string;
  customFields?: BitwardenCustomField[];
}

export type HardwareTransmissionMode = 'password_only' | 'username_tab_password' | 'totp_only' | 'custom_sequence';

export interface BridgePayload {
  mode: HardwareTransmissionMode;
  content: string;
  sequence?: string[]; // Array of fields/actions like ['username', 'tab', 'password', 'enter']
}

