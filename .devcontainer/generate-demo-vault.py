#!/usr/bin/env python3
import json
import uuid
import sys
import os

def generate_demo_vault(output_path):
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    
    folder_dev = str(uuid.uuid4())
    folder_infra = str(uuid.uuid4())
    folder_work = str(uuid.uuid4())
    folder_personal = str(uuid.uuid4())
    folder_social = str(uuid.uuid4())

    data = {
        "encrypted": False,
        "folders": [
            {"id": folder_dev, "name": "Developer Credentials"},
            {"id": folder_infra, "name": "Infrastructure & Cloud"},
            {"id": folder_work, "name": "Work / Internal"},
            {"id": folder_personal, "name": "Personal & Financial"},
            {"id": folder_social, "name": "Social & Entertainment"}
        ],
        "items": [
            # --- Developer Credentials ---
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_dev,
                "type": 1,
                "name": "GitHub - Main Developer Account",
                "notes": "Primary developer account for open-source and private repos.",
                "favorite": True,
                "login": {
                    "uris": [{"match": None, "uri": "https://github.com"}],
                    "username": "dev_user",
                    "password": "G!thubPass#2026Secure",
                    "totp": "584920"
                },
                "fields": [
                    {"name": "SSH Passphrase", "value": "MySSHKeyPassphrase!2026", "type": 1},
                    {"name": "Personal Access Token", "value": "ghp_ExampleToken1234567890abcdef", "type": 1}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_dev,
                "type": 1,
                "name": "GitLab Self-Hosted",
                "notes": "Internal code repository server.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://gitlab.example.org"}],
                    "username": "developer@example.org",
                    "password": "GitL@bSecurePass99!",
                    "totp": "482019"
                },
                "fields": []
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_dev,
                "type": 1,
                "name": "Docker Hub Registry",
                "notes": "Container image repository publishing account.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://hub.docker.com"}],
                    "username": "dev_containers",
                    "password": "D0ckerHubP@ssword2026",
                    "totp": "830192"
                },
                "fields": []
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_dev,
                "type": 1,
                "name": "NPM Package Manager",
                "notes": "Publishing credentials for open-source JS modules.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://www.npmjs.com"}],
                    "username": "npm_dev_user",
                    "password": "NPMRegistry#Passcode2026",
                    "totp": "104928"
                },
                "fields": []
            },

            # --- Infrastructure & Cloud ---
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_infra,
                "type": 1,
                "name": "AWS Management Console (Production)",
                "notes": "Cloud infrastructure root/administrator access.",
                "favorite": True,
                "login": {
                    "uris": [{"match": None, "uri": "https://aws.amazon.com"}],
                    "username": "admin@example.org",
                    "password": "AWSRootP@ssword#2026!",
                    "totp": "931048"
                },
                "fields": [
                    {"name": "Account ID", "value": "1234-5678-9012", "type": 0},
                    {"name": "IAM Alias", "value": "prod-infra", "type": 0},
                    {"name": "Access Key ID", "value": "AKIAIOSFODNN7EXAMPLE", "type": 0}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_infra,
                "type": 1,
                "name": "Google Cloud Platform Console",
                "notes": "GCP Cloud Console project owner account.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://console.cloud.google.com"}],
                    "username": "gcp-admin@example.org",
                    "password": "GCPCloudPass#8829!",
                    "totp": "629104"
                },
                "fields": [
                    {"name": "Default Project ID", "value": "prod-services-2026", "type": 0}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_infra,
                "type": 1,
                "name": "Cloudflare DNS & Security",
                "notes": "Domain DNS records and DDoS mitigation controls.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://dash.cloudflare.com"}],
                    "username": "dns-admin@example.org",
                    "password": "Cloudfl@reSecure#2026",
                    "totp": "739201"
                },
                "fields": []
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_infra,
                "type": 1,
                "name": "Datadog Monitoring System",
                "notes": "System performance metrics and alert dashboards.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://app.datadoghq.com"}],
                    "username": "ops@example.org",
                    "password": "D@taDogMonitoring2026!",
                    "totp": "391029"
                },
                "fields": []
            },

            # --- Work / Internal ---
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_work,
                "type": 1,
                "name": "Corporate VPN Gateway",
                "notes": "Remote access VPN connection for internal network.",
                "favorite": True,
                "login": {
                    "uris": [{"match": None, "uri": "https://vpn.example.com"}],
                    "username": "user.test",
                    "password": "SecureVPN#Passcode2026",
                    "totp": "112940"
                },
                "fields": [
                    {"name": "Server Group", "value": "US-East-Primary", "type": 0}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_work,
                "type": 1,
                "name": "Jira & Confluence Workspace",
                "notes": "Project management tracking and technical documentation.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://example.atlassian.net"}],
                    "username": "user.test@example.com",
                    "password": "Atl@ssianPasscode2026!",
                    "totp": "491028"
                },
                "fields": []
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_work,
                "type": 1,
                "name": "Slack Workspace",
                "notes": "Team communications and channel access.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://example.slack.com"}],
                    "username": "user.test@example.com",
                    "password": "Sl@ckTeamComm#2026",
                    "totp": "920194"
                },
                "fields": []
            },

            # --- Personal & Financial ---
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_personal,
                "type": 1,
                "name": "Demo Web Bank Portal",
                "notes": "Personal banking test account.",
                "favorite": True,
                "login": {
                    "uris": [{"match": None, "uri": "https://online.demobank.com"}],
                    "username": "personal_banker",
                    "password": "PersonalB@nkPasscode#2026",
                    "totp": "772910"
                },
                "fields": [
                    {"name": "Security Question 1", "value": "First pet name: Barnaby", "type": 0},
                    {"name": "Account Number", "value": "987654321", "type": 1}
                ]
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_personal,
                "type": 1,
                "name": "Secure Webmail Service",
                "notes": "Encrypted personal webmail account.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://mail.secureprovider.com"}],
                    "username": "test.user@secureprovider.com",
                    "password": "Webm@ilSecurePass2026!",
                    "totp": "381029"
                },
                "fields": []
            },

            # --- Social & Entertainment ---
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_social,
                "type": 1,
                "name": "Discord App Account",
                "notes": "Gaming and tech community channels.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://discord.com"}],
                    "username": "discord_dev#1337",
                    "password": "D!scordCommunityPass2026",
                    "totp": "882019"
                },
                "fields": []
            },
            {
                "id": str(uuid.uuid4()),
                "organizationId": None,
                "folderId": folder_social,
                "type": 1,
                "name": "Reddit User Profile",
                "notes": "Community forums and discussions.",
                "favorite": False,
                "login": {
                    "uris": [{"match": None, "uri": "https://reddit.com"}],
                    "username": "u/hardware_enthusiast",
                    "password": "R3dditUserPassword!2026",
                    "totp": "103948"
                },
                "fields": []
            }
        ]
    }

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    print(f"Generated demo Bitwarden vault import JSON ({len(data['items'])} items across {len(data['folders'])} folders) at {output_path}")

if __name__ == "__main__":
    out_path = sys.argv[1] if len(sys.argv) > 1 else "demo-vault.json"
    generate_demo_vault(out_path)
