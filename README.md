# unfold. — V2.0 Complete Offline Document Workspace

**Every document. One app. Zero ads.**

unfold is a lightweight, ad-free, offline-first universal document workspace built with React Native (`0.89.1`) and TypeScript (`strict: true`). Create, view, edit, sign, scan, redact, organize, and convert documents on-device without subscriptions or accounts.

---

## Android document access

Choose **Browse device folder** on Home or Files, select a folder such as Documents in the Android picker and confirm **Use this folder**. The app remembers one folder when the provider permits it. Tap a subfolder to browse it or a file to import and read it. Refresh lists current entries. Forget folder releases the saved grant and leaves imported copies intact. Some locations such as the Downloads root may be unavailable for folder selection. Use **Open Document** for individual files there.

Files shows private copies. **Import from device** in a tool also selects compatible documents. Changes to the original do not sync automatically. Search for **duplicates**, **PDFs larger than 10 MB**, or **Excel files imported last month**. Dates here refer to library import time. Review duplicate space in Settings.

Run `node scripts/prepare-pdfjs-assets.js` after changing PDF.js and `node scripts/test-pdfjs-assets.js` to smoke-test the Android assets.

## Core Guarantees

- **Zero advertisements** and no advertising SDKs.
- **No login, registration, or subscription gates.**
- **100% offline core functionality** — release Android builds explicitly remove `android.permission.INTERNET` from `AndroidManifest.xml`.
- **Instant entry** — no onboarding carousel or blocking splash timers.
- **Scoped storage** — uses Android Storage Access Framework (`ACTION_OPEN_DOCUMENT`) and iOS `UIDocumentPickerViewController`, plus `ACTION_VIEW` / `ACTION_SEND` intent integrations.

---

## Project Architecture

```text
src/
  navigation/           4-tab shell (Home, Files, Tools, Settings) + Reader/Vault/ToolRunner
  screens/              HomeScreen, FilesScreen, ToolsScreen, SettingsScreen, ReaderScreen, VaultScreen, FormatRegistryScreen, ToolRunnerScreen
  components/           Editorial UI primitives (ScreenHeader, ActionButton, FormatBadge, DocumentRow, EmptyState, PasswordModal)
  design-system/        Tokens (#101114, #F5F5F0, #B7FFEB, #35363A) & WCAG AA/AAA themes
  document-engine/
    detection/          Magic-byte, ZIP container, OLE2, MIME & heuristic file detector
    registry/           Central FormatCapability registry (60+ formats with honest support levels)
    renderers/          Pure-TS parsers (DOCX/DOCM/RTF/DOC, XLSX/XLSM/XLS/CSV/TSV/ODS, PPTX/PPSX/ODP, ODT, EPUB/FB2/MOBI, ZIP/TAR/GZ/RAR/7Z, iWork/XPS/EML/VCF/ICS)
    converters/         Offline PDF tools (@cantoo/pdf-lib) & cross-format converters
    security/           ZIP-bomb limits, path traversal guard, XXE blocker, HTML/SVG sanitizer
  features/             Dedicated UI viewers (PDF, Word, Spreadsheet, Presentation, Text/Code, Image, Ebook, Archive, Structured, Vault)
  services/             File import/export/share & Kotlin/Swift native bridge
  storage/              op-sqlite local persistence (documents, bookmarks, annotations, collections, preferences)
  state/                Zustand lightweight store
  tests/                Automated Jest suites (detection, security, parsers, PDF tools, UI/accessibility)
```

---

## Build & Verification Instructions

### Prerequisites

- Node.js `>= 22.11.0`
- JDK 17
- Android SDK (`platforms;android-36`, `build-tools;36.1.0`, NDK `28.2.13676358`)
- For iOS builds: macOS with Xcode `>= 16.1` and CocoaPods

### Setup & Checks

```bash
npm install
node scripts/prepare-pdfjs-assets.js
npx tsc --noEmit
npm run lint
npm test -- --watchAll=false
```

### Android Release APK & App Bundle

```bash
cd android
./gradlew assembleRelease
./gradlew bundleRelease
```

Release outputs:
- Split & universal APKs: `android/app/build/outputs/apk/release/`
- Google Play App Bundle: `android/app/build/outputs/bundle/release/app-release.aab`

> **Signing note:** Release builds in this repository default to `debug.keystore` for local testing. Configure a local `keystore.properties` outside version control before Play Store upload.

### iOS Source Build (macOS)

```bash
cd ios
bundle install
bundle exec pod install
cd ..
npx react-native run-ios --mode Release
```
