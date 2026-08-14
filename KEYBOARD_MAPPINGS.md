# TheWardensKey Keyboard Mappings

By default, the TheWardensKey ESP32 bridge emulates a standard US (ANSI) keyboard layout via USB HID. If your host computer is configured to use a different keyboard layout (e.g., UK ISO, German QWERTZ, French AZERTY), the characters sent by TheWardensKey might not match what is typed on your screen.

To fix this, you can configure **dynamic character mapping** directly in your Bitwarden Vault using Custom Fields.

## How it Works

TheWardensKey will look for any custom fields on your bridge item that start with `map_`. The character immediately following `map_` is the **target character** you want to type, and the **value** of the field is the **keystroke** the ESP32 needs to emulate on a US layout to achieve that output on your host machine.

When you connect via BLE, the WebApp securely compiles all `map_` rules into a dense dictionary and saves them to the ESP32.

---

## Common Layout Maps

Below are copy-paste configuration tables for common non-US keyboard layouts. Add these as **Custom Fields** (Text type) to your `bitwarden-bridge` vault item.

### 🇬🇧 UK (ISO) Layout
To type an `@` symbol on a UK layout, a US keyboard actually has to send `"`. Similarly, to type `"`, a US keyboard must send `@`.

| Custom Field Name | Custom Field Value | Description |
| :--- | :--- | :--- |
| `map_@` | `"` | Maps `@` to `"` |
| `map_"` | `@` | Maps `"` to `@` |
| `map_#` | `\\` | Maps `#` to `\` (Non-US Hash) |
| `map_~` | `\|` | Maps `~` to `\|` |
| `map_£` | `#` | Maps `£` to `#` |

*(Note: The `\` character must be escaped as `\\` in some JSON contexts, but in the Bitwarden UI, just enter a single backslash `\` as the value for `map_#`).*

### 🇩🇪 German (QWERTZ) Layout
The German layout swaps `Z` and `Y`, and relies heavily on AltGr for symbols. Due to USB HID limitations, mapping complex AltGr symbols (like `@` or `€`) directly via standard ASCII substitution is not fully supported without firmware modifications. However, you can map the basic swapped keys:

| Custom Field Name | Custom Field Value | Description |
| :--- | :--- | :--- |
| `map_z` | `y` | Swaps lowercase z |
| `map_y` | `z` | Swaps lowercase y |
| `map_Z` | `Y` | Swaps uppercase Z |
| `map_Y` | `Z` | Swaps uppercase Y |
| `map_&` | `/` | Maps `&` |
| `map_/` | `-` | Maps `/` |
| `map_(` | `)` | Maps `(` |
| `map_)` | `=` | Maps `)` |
| `map_=` | `\`` | Maps `=` |
| `map_?` | `_` | Maps `?` |
| `map_-` | `/` | Maps `-` |

### 🇫🇷 French (AZERTY) Layout
The French layout swaps several alpha characters and requires Shift for numbers.

| Custom Field Name | Custom Field Value | Description |
| :--- | :--- | :--- |
| `map_a` | `q` | Swaps a |
| `map_q` | `a` | Swaps q |
| `map_w` | `z` | Swaps w |
| `map_z` | `w` | Swaps z |
| `map_A` | `Q` | Swaps A |
| `map_Q` | `A` | Swaps Q |
| `map_W` | `Z` | Swaps W |
| `map_Z` | `W` | Swaps Z |
| `map_m` | `,` | Maps m |
| `map_M` | `?` | Maps M |

---

## Adding a Custom Field

1. Open your `bitwarden-bridge` item in your Bitwarden Vault and click **Edit**.
2. Scroll down to the **Custom Fields** section.
3. Select **Text** from the dropdown and click the **+ (Add)** button.
4. Enter the `map_<char>` rule in the **Name** box (e.g., `map_@`).
5. Enter the substituted keystroke in the **Value** box (e.g., `"`).
6. **Save** the vault item.
7. Open the TheWardensKey WebApp and **Connect to Bridge** via BLE to sync your new mappings to the hardware!
