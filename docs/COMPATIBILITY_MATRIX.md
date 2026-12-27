# Platform Compatibility & Format Capability Matrix

## 1. Platform Compatibility Analysis

### Modern Baseline (Verified Configuration)

| Platform | Minimum Supported Version | Notes |
| --- | --- | --- |
| **Android** | **Android 7.0 (API 24)** | Required by React Native `0.89.1` (`minSdkVersion = 24`), New Architecture / Fabric, `op-sqlite`, and modern AndroidX libraries. Compiled against SDK 36 (`targetSdkVersion = 35`). |
| **iOS** | **iOS 15.1** | Enforced by `Helpers::Constants.min_ios_version_supported` in React Native `0.89.1` (`ios/Podfile` uses `min_ios_version_supported`). Supports iPhone and iPad. |

### Android 5.0 (API 21) Compatibility Investigation

Modern React Native (`0.89.1`) **cannot** run on Android 5.0 (API 21):
1. React Native dropped API 21–22 in `0.73` (`minSdkVersion = 23`), and dropped API 23 in `0.76+` (`minSdkVersion = 24`).
2. `react-native-screens` (`4.31.0`), `react-native-webview` (`17.2.0`), and Hermes C++ runtime target `minSdkVersion >= 24` with modern AndroidX TLS and `PdfRenderer` enhancements.
3. Downgrading the core app to React Native `<= 0.72` to chase API 21 would force unmaintained dependencies, older WebView engines lacking modern CSP/ESM security fixes, and legacy Java/Gradle toolchains with known CVEs.

**Closest Viable Strategy:**
- Keep the primary codebase on **React Native 0.89.1 (Android 7.0+ / API 24+)** so 98%+ of active Android devices receive modern security, Hermes performance, and `BiometricPrompt` / Keystore protections.
- For legacy Android 5.0–6.0 devices, a dedicated **legacy compatibility branch** would require pinning React Native `0.72.x` LTS (with `minSdkVersion = 21`) sharing the pure-TypeScript `src/document-engine/` modules, while replacing `op-sqlite` / `react-native-keychain` v11 with API-21-compatible versions and disabling Play Services ML Kit OCR on API < 21. Because RN 0.72 reached end-of-life and lacks modern security patches, shipping an insecure legacy APK is intentionally avoided unless explicitly maintained in an isolated legacy branch.

---

## 2. Supported Document Format Matrix

Recorded directly from `src/document-engine/registry/formatRegistry.ts`:

| Category | Format | Support Level | Search | Password | Conversion / Export | Honest Limitations |
| --- | --- | --- | --- | --- | --- | --- |
| **PDF** | `PDF` | **Full** | Yes | Yes | TXT, PNG | Vertical, horizontal, and single-page modes; AcroForm fill, flatten, text overlay, repair, permanent redaction; optional Low-RAM 8 MB paged fallback |
| **Word** | `DOCX`, `DOCM` | **Full** | Yes | No | DOCX, TXT, HTML, PDF | Create from templates & edit blocks (Undo/Redo), preserving alignment, colors, highlights, tables, headers/footers, page breaks, and hyperlinks; macros in `.docm` disabled |
| **Word** | `RTF` | **Partial** | Yes | No | TXT, HTML, PDF | Embedded binary OLE objects omitted |
| **Word** | `DOC` | **Partial** | Yes | No | TXT | OLE2 text-stream extraction; complex binary styles omitted |
| **Excel** | `XLSX`, `XLSM` | **Full** | Yes | No | XLSX, CSV, TSV, JSON, TXT, PDF | Create/edit sheets with sandboxed formulas (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `IF`, arithmetic, ranges), styles, merged cells, sorting, and inline bar charts; macros disabled |
| **Excel** | `CSV`, `TSV` | **Full** | Yes | No | CSV, TSV, JSON, TXT, PDF | Streaming virtualized grid with cell editing |
| **Excel** | `XLS` | **Partial** | Yes | No | CSV, TXT | Legacy OLE2 string extraction; binary formulas omitted |
| **PowerPoint** | `PPTX`, `PPSX` | **Full** | Yes | No | PPTX, PDF, TXT | Create, edit, add/reorder slides with positioned canvas (shapes, fills, alignment, images, tables) + speaker notes; animations omitted |
| **PowerPoint** | `PPT`, `PPS` | **Text-only** | Yes | No | TXT | Legacy binary text extraction only |
| **OpenDocument** | `ODT`, `ODS` | **Full** | Yes | No | TXT/HTML/PDF, CSV/TSV/JSON/PDF | Standard XML content, tables & PDF export |
| **OpenDocument** | `ODP` | **Partial** | Yes | No | PDF, TXT | Slide text & notes; transitions omitted |
| **Apple iWork** | `PAGES`, `NUMBERS`, `KEY` | **Partial** | No | No | — | Displays embedded QuickLook `Preview.pdf` / thumbnails when saved in bundle; raw `.iwa` protobuf without previews cannot be decoded |
| **Text & Web** | `TXT`, `MD`, `HTML`, `HTM`, `XML`, `JSON`, `YAML`, `LOG` | **Full** | Yes | No | TXT, HTML, JSON/YAML, PDF | HTML strips scripts, event handlers & external URLs |
| **E-books** | `EPUB`, `FB2` | **Full** | Yes | No | TXT, HTML | DRM-encrypted EPUBs unsupported |
| **E-books** | `MOBI` | **Partial** | Yes | No | TXT | Supports uncompressed & PalmDOC MOBI; Huff/CDIC & DRM unsupported |
| **Images** | `JPEG`, `JPG`, `PNG`, `WEBP`, `GIF`, `BMP`, `SVG` | **Full** | SVG | No | PNG/JPG → PDF | SVG scripts & external fetches stripped |
| **Images** | `TIFF`, `HEIC`, `HEIF` | **Partial** | No | No | — | HEIC/HEIF requires Android 9+ or iOS 11+ OS decoder; multi-page TIFF shows primary frame |
| **Code** | `PY`, `JAVA`, `C`, `CPP`, `JS`, `TS`, `KT`, `SWIFT`, `SQL`, `CSS`, `SH`, `CONF` | **Full** | Yes | No | TXT, PDF | Offline syntax highlighting via `highlight.js` |
| **Archives** | `ZIP`, `TAR`, `GZ` | **Full** | Yes | No | Extract to library | Enforces ZIP-bomb & path-traversal checks |
| **Archives** | `RAR`, `7Z` | **Partial** | Yes | No | — | Signature & header verification; full native decompression omitted to keep base APK < 15 MB |
| **Other** | `XPS`, `OXPS` | **Partial** | Yes | No | TXT | Extracts Unicode glyph runs per fixed page |
| **Other** | `EML`, `VCF`, `ICS` | **Full** | Yes | No | TXT, HTML | Offline sanitized rendering |

## Android storage update

Folder browsing requires an Android tree provider. Device folders are browsed one level at a time. Individual selection remains available on both platforms. Legacy Android file path intents are excluded. Use content URIs with a read grant. The new folder browser is Android only.
