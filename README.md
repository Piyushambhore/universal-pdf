<div align="center">

<img src="android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" alt="unfold. app icon" width="88" height="88" />

# unfold<span>.</span>

**Every document. One app. Zero ads. Zero paywalls.**

*A lightweight, ad-free, 100% offline universal document workspace built with React Native `0.89.1` and strict TypeScript.*

<p>
  <img src="https://img.shields.io/badge/version-2.0.0-B7FFEB?style=for-the-badge&labelColor=101114" alt="Version 2.0.0" />
  <img src="https://img.shields.io/badge/Android-7.0%2B%20(API%2024)-35363A?style=for-the-badge&labelColor=101114&logo=android&logoColor=B7FFEB" alt="Android 7.0+" />
  <img src="https://img.shields.io/badge/iOS-15.1%2B-35363A?style=for-the-badge&labelColor=101114&logo=apple&logoColor=F5F5F0" alt="iOS 15.1+" />
  <img src="https://img.shields.io/badge/React%20Native-0.89.1-35363A?style=for-the-badge&labelColor=101114&logo=react&logoColor=B7FFEB" alt="React Native 0.89.1" />
  <img src="https://img.shields.io/badge/Ads%20%26%20Trackers-Zero-B7FFEB?style=for-the-badge&labelColor=101114" alt="Zero Ads" />
  <img src="https://img.shields.io/badge/Offline%20Core-100%25-B7FFEB?style=for-the-badge&labelColor=101114" alt="100% Offline" />
</p>

<p>
  <a href="#-download-android-apk"><strong>Download APK</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#-interactive-feature-explorer"><strong>Explore Features</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#-system-architecture"><strong>Architecture</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="./docs/COMPATIBILITY_MATRIX.md"><strong>Format Matrix</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#-build--verify"><strong>Build Guide</strong></a>
</p>

</div>

---

## Why `unfold.`?

> [!NOTE]
> Release Android builds remove `android.permission.INTERNET` directly inside `AndroidManifest.xml` (`tools:node="remove"`), guaranteeing zero telemetry, zero ad requests, and zero hidden cloud uploads.

| Capability | Typical Document Apps | `unfold.` V2.0 |
| :--- | :---: | :---: |
| **Ads, pop-ups & splash delays** | Frequent | **None** |
| **Subscriptions & feature locks** | Paywalled tools | **100% Free** |
| **Account / Sign-in required** | Mandatory | **Never** |
| **Core offline operation** | Partial | **100% Offline** |
| **Create & edit DOCX / XLSX / PPTX** | Separate apps | **Built-in** |
| **PDF sign, forms, repair & redaction** | Paid add-ons | **Included** |
| **File-signature & container detection** | Extension-only | **Magic-byte + MIME** |
| **AES-256-GCM encrypted vault** | Cloud lock-in | **Local Keystore** |

---

## Download Android APK

Choose the verified **`v2.0.0`** build built directly from this repository:

| Package | Size | Direct Download | SHA-256 Checksum |
| :--- | :---: | :--- | :--- |
| **ARM64 APK** *(Recommended)* | **26.3 MB** | [Download `unfold-v2.0.0-arm64.apk`](https://github.com/Piyushambhore/universal-pdf/raw/main/docs/downloads/unfold-v2.0.0-arm64.apk) | `99FBB722A952C1AC45DB7F0449D54FD4369C0B6516393AB29208594BA38D9810` |
| **Universal APK** *(All ABIs)* | **67.0 MB** | [Download `unfold-v2.0.0-universal.apk`](https://github.com/Piyushambhore/universal-pdf/raw/main/docs/downloads/unfold-v2.0.0-universal.apk) | `05C324AE2B98C1AB89126DE0C4A66709AADF450E2FB52570FF4A8519B5FF928C` |

> [!TIP]
> Browse [docs/index.html](./docs/index.html) for the standalone landing & download portal, or check [Releases](https://github.com/Piyushambhore/universal-pdf/releases) for CI tag artifacts.

---

## Interactive Feature Explorer

Click any category below to expand implemented capabilities:

<details open>
<summary><strong>1. Native Document Creation & Office Editors (DOCX &middot; XLSX &middot; PPTX)</strong></summary>

<br />

- **Built-in Offline Templates (`src/services/templatesService.ts`)**: Create editable **Blank Document (`.docx`)**, **Meeting Notes (`.docx`)**, **Project Proposal (`.docx`)**, **Budget Tracker (`.xlsx` with live formulas)**, **Project Presentation (`.pptx`)**, and **Plain Text Note (`.txt`)** straight from Home → **New**.
- **Word Editor (`src/features/word/WordViewer.tsx`)**: Renders headings, paragraphs, text colors/highlights, hyperlinks, lists, headers/footers, page breaks, and styled tables; supports inline block editing, Undo/Redo, attached document notes, and non-destructive export to `.docx` or `.pdf`.
- **Spreadsheet Engine & Editor (`src/features/spreadsheet/SpreadsheetViewer.tsx` + `formulaEngine.ts`)**: Supports multi-sheet tabs, merged cells, `xl/styles.xml` styling, frozen panes, inline SVG charts (`xl/charts/*.xml`), column sorting (`A↓` / `Z↑`), quick stats bar (`COUNT` / `SUM` / `AVG`), sandboxed formulas (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `IF`, arithmetic, ranges with circular-reference protection), and export to `.xlsx` or `.csv`.
- **Presentation Studio (`src/features/presentation/PresentationViewer.tsx`)**: Positioned EMU slide canvas with shapes, fills, colors, embedded images, tables, speaker notes, slide reordering/adding/deleting, fullscreen presentation mode, and export to `.pptx` or `.pdf`.

</details>

<details>
<summary><strong>2. Complete PDF Reader & Offline Toolkit</strong></summary>

<br />

- **Reader (`src/features/pdf/PdfViewer.tsx`)**: Vertical, horizontal, and single-page modes (`VERT` / `HORIZ` / `SINGLE`), recursive outline navigation, search highlighting, bookmarks, ink/highlight/note annotations with Undo/Redo, Light/Dark/Sepia reading surfaces, text-to-speech, and **Low-RAM Adaptive Mode** (8 MB native page-by-page fallback).
- **Organize & Edit Tools (`src/screens/ToolRunnerScreen.tsx`)**:
  - Merge, Split/Extract, Reorder, Rotate (`90°`/`180°`/`270°`), Remove Pages, and Compress PDFs with live progress + cancellation.
  - **Electronic Signature** pad with persistent reusable saved signatures (`dbRepo.saveReusableSignature`).
  - **AcroForm Detection & Fill** (`listPdfFormFieldNames` / `fillPdfFormFieldValues`), **Flatten Forms & Annotations**, **Remove Annotations**, **Insert Text Overlay**, **Crop Pages**, **Add Page Numbers**, **Add Watermark**, **Repair Damaged PDF**, **Permanent PDF Redaction** (rasterization flatten), **AES-256 Password Protect / Unlock**, **Office-to-PDF**, and **Batch Processing**.

</details>

<details>
<summary><strong>3. Intelligent Document Scanner & Offline OCR</strong></summary>

<br />

- **Camera Capture & 4-Corner Warp (`UnfoldNativeModule.kt`)**: Interactive 4-corner perspective correction on captured or imported photos.
- **On-Device Enhancement Filters**: `Auto Enhance`, `Shadow Remove`, `B&W Crisp`, and `Whiteboard` filters processed natively in Kotlin.
- **Multi-Page Scan Queue**: Queue multiple rectified & enhanced pages into a single offline PDF.
- **Offline OCR**: Extract selectable, copyable, and exportable text (`.txt`) using on-device ML Kit recognition (`en`, `hi`, `mr`).

</details>

<details>
<summary><strong>4. Multitasking Workspace & Smart File Manager</strong></summary>

<br />

- **Open Document Tabs & Split Compare (`src/screens/ReaderScreen.tsx`)**: Switch seamlessly across open documents or inspect two documents side-by-side in Split View without losing reading progress.
- **Smart Library Organization (`src/screens/FilesScreen.tsx`)**: Scoped Android SAF folder browsing (`DeviceFolder.tsx`), full-text inside-document search, tags editor, **Recycle Bin** (soft delete, restore, permanent erase), **Version History Snapshots**, bulk rename, duplicate detection, and collection grouping.

</details>

<details>
<summary><strong>5. Format Support Snapshot (60+ Extensions)</strong></summary>

<br />

| Category | Formats | Support Highlights |
| :--- | :--- | :--- |
| **PDF** | `PDF` | Full render, search, outline, annotations, forms, repair, redact, sign, protect |
| **Word** | `DOCX`, `DOCM`, `ODT`, `RTF`, `DOC` | Create/edit DOCX, tables, styles, headers/footers, PDF export *(macros disabled)* |
| **Spreadsheets** | `XLSX`, `XLSM`, `ODS`, `CSV`, `TSV`, `XLS` | Create/edit sheets, live sandboxed formulas, charts, merges, XLSX/CSV/PDF export |
| **Presentations** | `PPTX`, `PPSX`, `ODP`, `PPT`, `PPS` | Slide canvas editor, notes, reorder slides, PPTX/PDF export *(animations omitted)* |
| **E-books** | `EPUB`, `FB2`, `MOBI` | Chapter TOC, adjustable typography, text extraction *(DRM unsupported)* |
| **Text & Code** | `TXT`, `MD`, `HTML`, `XML`, `JSON`, `YAML`, `PY`, `JS`, `TS`, `JAVA`, `C`, `CPP`, `KT`, `SWIFT`, `SQL`, `CSS`, `SH` | Offline syntax highlighting via `highlight.js`, script-sanitized HTML, Markdown preview |
| **Images** | `JPG`, `PNG`, `WEBP`, `GIF`, `BMP`, `SVG`, `TIFF`, `HEIC` | Zoom/pan preview, script-stripped SVG, multi-page image-to-PDF |
| **Archives & Other** | `ZIP`, `TAR`, `GZ`, `RAR`, `7Z`, `XPS`, `EML`, `VCF`, `ICS`, `PAGES`, `NUMBERS`, `KEY` | Safe unpack & create ZIP with ZIP-bomb & path-traversal protection |

> See [docs/COMPATIBILITY_MATRIX.md](./docs/COMPATIBILITY_MATRIX.md) for the complete support & limitation table.

</details>

---

## System Architecture

```mermaid
flowchart LR
    A["Device Storage / SAF / Intents / Camera"] --> B["File Security & Detector"]
    C["Built-in V2 Templates"] --> B
    B -->|"Magic bytes + Container + XXE / ZIP-Bomb Guard"| D["Universal Document Engine"]
    D --> E["PDF.js + pdf-lib Editor"]
    D --> F["DOCX / XLSX / PPTX + Formula Engine"]
    D --> G["Code / E-Books / Images / Archives"]
    E & F & G --> H["UI Shell: Home · Files · Tools · Settings · Tabs/Split Reader"]
    H --> I["op-sqlite v3 (Versions, Notes, Tags, Trash) + AES-256 Vault"]
```

<details>
<summary><strong>Inspect Modular Directory Tree (<code>src/</code>)</strong></summary>

```text
src/
  navigation/           Main 4-tab shell (Home, Files, Tools, Settings) + Reader, Vault, ToolRunner, FormatRegistry
  screens/              HomeScreen, FilesScreen, ToolsScreen, SettingsScreen, ReaderScreen, VaultScreen, ToolRunnerScreen
  components/           ActionButton, DocumentRow, EmptyState, FileV2Modals, NewDocumentModal, FormatBadge, DeviceFolder
  design-system/        Tokens (#101114 Obsidian, #F5F5F0 Soft White, #B7FFEB Mint, #35363A Graphite) & WCAG AA/AAA themes
  document-engine/
    detection/          Signature sniffer, ZIP/OLE2 container analyzer, MIME + heuristic detector
    registry/           Honest FormatCapability matrix across 60+ formats
    renderers/          wordParser, spreadsheetParser, formulaEngine, presentationParser, ebookParser, archiveParser, iwork/xps/structured
    converters/         ooxmlWriters (DOCX/XLSX/PPTX), pdfTools (@cantoo/pdf-lib), documentConverters
    security/           ZIP-bomb limits, path traversal guard, XXE blocker, HTML/SVG sanitizers
  features/             PDF, Word, Spreadsheet, Presentation, Ebook, Image, Text/Code, Archive, Structured, Vault views
  services/             templatesService, fileService, librarySearch, nativeBridge (Android Kotlin & Print/Scanner/OCR)
  storage/              op-sqlite v3 migrations (documents, trash, versions, notes, reusable signatures, bookmarks, annotations)
  state/                Zustand store (library, recycle bin, tabs, compare mode, lowMemoryMode, reading preferences)
  tests/                Automated Jest suites (9 suites / 36 tests)
```

</details>

---

## Navigation & Workflow Overview

```
Home ─────▶ Open File / Browse Folder / New from Template / Global Search
Files ────▶ Filter & Sort / Tags / Bulk Rename / Snapshots / Recycle Bin / Vault
Tools ────▶ Organize · Edit & Sign · Convert · Scan & OCR · Redact & Secure
Settings ─▶ Theme (Light / Dark / High Contrast) · Low-RAM 8 MB Mode · Cache & Formats
```

---

## Build & Verify

### Prerequisites

- **Node.js** `>= 22.11.0` & **JDK 17**
- **Android SDK**: `platforms;android-36`, `build-tools;36.1.0`, `ndk;28.2.13676358`, `cmake;3.22.1`
- **iOS** *(macOS only)*: Xcode `>= 16.1` + CocoaPods

### Quick Commands

```bash
# 1. Install dependencies & prepare offline PDF.js assets
npm install
node scripts/prepare-pdfjs-assets.js

# 2. Run strict verification suite
npx tsc --noEmit
npm run lint
npm test -- --watchAll=false
node scripts/test-pdfjs-assets.js

# 3. Build signed/unsigned Android APKs & Play App Bundle
cd android
./gradlew assembleRelease
./gradlew bundleRelease
```

<details>
<summary><strong>Latest Verified Check Snapshot (<code>v2.0.0</code>)</strong></summary>

| Check / Artifact | Result |
| :--- | :--- |
| `npx tsc --noEmit` | **0 errors** |
| `npm run lint` | **0 errors** (58 style/bitwise warnings) |
| `npm test -- --watchAll=false` | **9 suites passed / 36 tests passed** |
| `node scripts/test-pdfjs-assets.js` | **Offline PDF.js smoke test passed** |
| `./gradlew assembleRelease` | **`BUILD SUCCESSFUL`** (`unfold-v2.0.0-arm64.apk` `26.3 MB`, `unfold-v2.0.0-universal.apk` `67.0 MB`) |

> **Signing note:** Repository release defaults to `debug.keystore` for local/CI verification. Supply your own `android/keystore.properties` outside git before Google Play Store upload.

</details>

---

## Documentation Hub

| Document | Description |
| :--- | :--- |
| [CHANGELOG.md](./CHANGELOG.md) | Release notes for `v2.0.0`, `v1.1.0`, and `v1.0.0` |
| [docs/COMPATIBILITY_MATRIX.md](./docs/COMPATIBILITY_MATRIX.md) | Format capability matrix & Android 5.0–7.0 compatibility analysis |
| [docs/SECURITY.md](./docs/SECURITY.md) | Security architecture, parser defenses & Keystore vault design |
| [docs/PRIVACY_POLICY.md](./docs/PRIVACY_POLICY.md) | Zero-telemetry / zero-network offline guarantee |
| [docs/ACCESSIBILITY_AUDIT.md](./docs/ACCESSIBILITY_AUDIT.md) | WCAG 2.2 AA/AAA contrast, TalkBack/VoiceOver & touch target audit |
| [docs/RELEASE_CHECKLIST.md](./docs/RELEASE_CHECKLIST.md) | Android Play Store & iOS TestFlight release readiness checklist |
| [docs/LICENSES.md](./docs/LICENSES.md) | Third-party dependency licenses notice |

---

<div align="center">
  <sub>Built cleanly with zero ads, zero tracking, and zero subscriptions. &middot; <strong>unfold.</strong></sub>
</div>
