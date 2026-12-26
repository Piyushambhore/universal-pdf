# Privacy Policy — unfold.

**Effective Date:** December 26, 2026

unfold ("the Application") is built on a simple principle: **your documents belong solely to you.**

1. **No Data Collection:** unfold does not collect, log, sell, or transmit personal information, usage analytics, crash telemetry, advertising identifiers, or document contents.
2. **100% Offline Operation:** Core document viewing, file management, PDF tools, format conversions, and the encrypted vault operate exclusively on your device. Release builds remove the Android `INTERNET` permission so the application cannot make background network requests.
3. **Optional On-Device OCR:** Text recognition models (English, Hindi, Marathi) execute locally on your device. Models are downloaded through Google Play Services only if you use OCR on a device without cached models; no document content is uploaded to external AI servers.
4. **Local Storage & Vault:** Imported documents, reading history, bookmarks, and annotations are stored locally in your app sandbox. Vault files are encrypted at rest using AES-256-GCM.
5. **Permissions:** unfold uses system-scoped file pickers (`ACTION_OPEN_DOCUMENT` / `UIDocumentPicker`) rather than broad all-files storage access. On Android, Browse device folder remembers the selected folder using the system picker grant. Forget folder releases that grant. Files opened in the app remain as local copies until you remove them. Biometric hardware permission is used solely when you choose to unlock the Encrypted Vault.
