#!/usr/bin/env python3
import json
import uuid
import sys
import os
import base64

def generate_demo_vault(output_path):
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    folder_dev = str(uuid.uuid4())
    folder_infra = str(uuid.uuid4())
    folder_work = str(uuid.uuid4())
    folder_personal = str(uuid.uuid4())

    random_key_bytes = os.urandom(32)
    sample_b64_key = base64.b64encode(random_key_bytes).decode('ascii')
    sample_device_id = str(uuid.uuid4())

    data = {
        "encrypted": False,
        "folders": [
            {"id": folder_dev, "name": "Developer Credentials"},
            {"id": folder_infra, "name": "Infrastructure & Cloud"},
            {"id": folder_work, "name": "Work / Internal"},
            {"id": folder_personal, "name": "Personal"}
        ],
        "items": [
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_dev,
                "type": 1,
                "name": "GitHub - Developer Account",
                "notes": "Sample testing credential for source control.",
                "favorite": True,
                "login": {
                    "uris": [{"match": None, "uri": "https://github.com"}],
                    "username": "test_developer",
                    "password": "SamplePassword123!",
                    "totp": "584920"
                },
                "fields": [
                    {"name": "SSH Key Passphrase", "value": "TestSSHPassphrase123", "type": 1}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_infra,
                "type": 1,
                "name": "AWS Console (Staging)",
                "notes": "Sample testing credential for cloud staging environment.",
                "favorite": True,
                "login": {
                    "uris": [{"match": None, "uri": "https://aws.amazon.com"}],
                    "username": "developer@example.com",
                    "password": "SampleCloudPass456!",
                    "totp": "931048"
                },
                "fields": [
                    {"name": "Account ID", "value": "123456789012", "type": 0},
                    {"name": "IAM Role", "value": "staging-developer", "type": 0}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_work,
                "type": 1,
                "name": "Corporate VPN Gateway",
                "notes": "Sample remote access VPN credential.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://vpn.example.com"}],
                    "username": "user.test",
                    "password": "SampleVPNPass789!",
                    "totp": "112940"
                },
                "fields": []
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": None,
                "type": 1,
                "name": "VaultNode Bridge",
                "notes": "VaultNode Hardware Bridge provisioning entry.",
                "favorite": True,
                "login": {
                    "password": sample_b64_key
                },
                "fields": [
                    {"name": "vaultnode_target", "value": "esp32-s3", "type": 0},
                    {"name": "hw_aes_key", "value": sample_b64_key, "type": 1},
                    {"name": "hw_device_id", "value": sample_device_id, "type": 0},
                    {"name": "device_name", "value": "vaultnode", "type": 0},
                    {"name": "wifi_ssid", "value": "", "type": 0},
                    {"name": "wifi_password", "value": "", "type": 1},
                    {"name": "pin_enabled", "value": "true", "type": 0},
                    {"name": "pin_v", "value": "-...", "type": 1},
                    {"name": "pin_1", "value": "-..-", "type": 1},
                    {"name": "pin_2", "value": "--..", "type": 1}
                ]
            }
        ]
    }

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"Generated demo Bitwarden vault import JSON at {output_path}")

if __name__ == "__main__":
    out_path = sys.argv[1] if len(sys.argv) > 1 else "demo-vault.json"
    generate_demo_vault(out_path)
