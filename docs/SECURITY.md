# Security & Privacy Architecture

## 1. Threat Model

unfold treats **every imported document as untrusted, potentially malicious input**.

## 2. Implemented Defensive Controls

1. **Zero Network Capability in Release Builds**
   - `android/app/src/main/AndroidManifest.xml` explicitly removes `android.permission.INTERNET` via `tools:node="remove"` and disables cleartext traffic (`usesCleartextTraffic="false"`, `network_security_config.xml`).
   - WebView components enforce `Content-Security-Policy: connect-src 'none'`, `mixedContentMode="never"`, `setSupportMultipleWindows={false}`, and `onShouldStartLoadWithRequest` URL blocking.
2. **ZIP Bomb & Path Traversal Protection (`src/document-engine/security/fileSecurity.ts`)**
   - Validates every archive entry path before decompression (`../`, leading `/`, Windows drive prefixes `C:\`, null bytes `\0`).
   - Caps entry count (`4,000`), single-entry size (`50 MB`), total inflated bytes (`120 MB`), and compression ratio (`100:1`).
3. **XML External Entity (XXE) & Billion Laughs Defense**
   - `checkXmlForXxe` rejects `<!ENTITY`, `<!DOCTYPE ... SYSTEM`, and `<!DOCTYPE ... PUBLIC` before XML parsing in DOCX, XLSX, PPTX, ODT, ODS, ODP, EPUB, FB2, and XPS.
4. **HTML & SVG Sanitization (`sanitizeHtmlOrSvg`)**
   - Strips `<script>`, `<iframe>`, `<object>`, `<embed>`, `<foreignObject>`, `<base>`, `<meta>`, inline `on*` handlers, `javascript:`/`vbscript:`/`data:text/html` URIs, and external `http(s)://` CSS `url(...)` references.
   - Renders sanitized HTML/SVG/Markdown/Code in WebView with `javaScriptEnabled={false}`.
5. **PDF.js Hardening**
   - Offline local asset bundle (`file:///android_asset/pdfjs/`) with `isEvalSupported: false`, `disableAutoFetch: true`, `disableStream: true`, and `allowUniversalAccessFromFileURLs={false}`.
6. **Macros & External Connections Disabled**
   - `.docm` and `.xlsm` parsers read XML document/worksheet contents only and never execute VBA (`vbaProject.bin`) or `xl/connections.xml`.
7. **Encrypted Document Vault (`UnfoldNativeModule.kt` + `vaultService.ts`)**
   - Encrypts documents at rest using `AES/GCM/NoPadding` (256-bit key, random 16-byte salt, random 12-byte IV, 128-bit authentication tag) derived via `PBKDF2WithHmacSHA256` (120,000 iterations).
   - PIN stored via `react-native-keychain` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`).
   - Auto-locks and purges temporary decrypted previews whenever the app moves to background/inactive state (`AppState` listener).
8. **Sensitive Data & Log Redaction**
   - Document passwords and vault PINs are never persisted in SQLite or logs; `redactSensitiveLog()` scrubs credential patterns.

## 3. Dependency Vulnerability Audit (`npm audit`)

- All core document, crypto, storage, and navigation libraries reported **0 known vulnerabilities**.
- `npm audit` flagged 5 transitive advisories inside `react-native-svg -> css-select -> css-what / domutils`. **Mitigation:** unfold never passes untrusted external SVGs into `react-native-svg`'s CSS selector parser; untrusted SVGs are sanitized by `sanitizeHtmlOrSvg()` and rendered in a script-disabled WebView.
