[← Danaco Too](../README.md) · [Polski](security.pl.md)

# Security

Only the devices you admit have access.

| | |
|---|---|
| **A key instead of a password** | Every device signs its requests with its own key, which never leaves the device. Access can be revoked at any time. |
| **Consent** | Critical actions, such as adding a new access, always need confirmation on a device. |
| **Content is data** | The text of web pages and messages is never treated as a command. |
| **Encryption** | Connections use HTTPS only. Stored credentials are encrypted and never return to the screen. |
| **Journal** | It shows what the assistant did, when and on whose instruction. Entries are linked by hashes, so later changes can be detected. |
| **Signed releases** | Every file has a SHA-256 checksum and a minisign signature. [Check a file](https://too.danaco-group.pl/pobierz/weryfikacja/index.html) |

**A lost phone?** Revoke it from another device. Its key stops working at once and the other devices keep working.

Vulnerabilities are reported privately: see the [security policy](../SECURITY.md).
