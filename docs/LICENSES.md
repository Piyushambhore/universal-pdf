# Third-Party Dependencies & Open-Source Licences

Every production dependency was verified for maintenance, offline operation, and permissive open-source licensing compatible with Google Play Store and Apple App Store distribution:

| Package | Version | License | Purpose |
| --- | --- | --- | --- |
| `react` / `react-native` | `19.3.0` / `0.89.1` | MIT | Cross-platform application runtime |
| `@react-navigation/native`, `bottom-tabs`, `native-stack` | `7.x` | MIT | 4-tab & reader stack navigation |
| `react-native-screens` | `4.31.0` | MIT | Native navigation containers |
| `react-native-gesture-handler` | `3.5.2` | MIT | Touch & gesture primitives |
| `react-native-safe-area-context` | `5.5.2` | MIT | Edge-to-edge & notch safe areas |
| `zustand` | `5.1.1` | MIT | Lightweight state management |
| `@op-engineering/op-sqlite` | `19.1.0` | MIT | Local SQLite persistence |
| `@react-native-documents/picker` | `12.1.0` | MIT | Scoped SAF / UIDocumentPicker |
| `react-native-blob-util` | `1.2.0` | MIT | Sandboxed file I/O & SHA-256 |
| `react-native-webview` | `17.2.0` | MIT | Offline sandboxed document WebView |
| `react-native-share` | `12.3.1` | MIT | Native OS share sheet |
| `react-native-keychain` | `11.0.0` | MIT | Secure Keychain/Keystore PIN storage |
| `react-native-get-random-values` | `1.11.0` | MIT | CSPRNG for AES-256 PDF encryption |
| `react-native-svg` | `15.16.2` | MIT | Vector icons & overlays |
| `lucide-react-native` | `1.96.0` | ISC | Editorial iconography |
| `pdfjs-dist` | `5.4.149` | Apache-2.0 | Offline PDF rendering engine |
| `@cantoo/pdf-lib` | `2.11.1` | MIT | PDF merge, split, rotate, watermark, AES-256 encrypt/unlock |
| `fflate` | `0.8.4` | MIT | Fast streaming ZIP/GZIP with bomb guards |
| `fast-xml-parser` | `5.12.2` | MIT | OOXML / OpenDocument / EPUB / FB2 XML parsing |
| `marked` | `18.4.4` | MIT | Offline Markdown to HTML rendering |
| `js-yaml` | `4.1.x` | MIT | YAML parsing & JSON/YAML conversion |
| `highlight.js` | `11.13.0` | BSD-3-Clause | Offline source code syntax highlighting |

> **Rejected Dependencies:** `xlsx` (`0.18.5` on npm has unpatched prototype-pollution/ReDoS CVEs — replaced with `fflate` + `fast-xml-parser` OOXML parser); `react-native-pdf` (pulls ~20 MB PDFium `.so` binaries and unmaintained `crypto-js` — replaced with compact offline `pdfjs-dist` + native Android `PdfRenderer`).
