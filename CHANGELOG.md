# Changelog

## v2.0.0 — The Complete Document Workspace
- **Native Document Creation & Templates:** Added offline templates (`Blank Document`, `Meeting Notes`, `Project Proposal`, `Budget Tracker`, `Project Presentation`, `Plain Text Note`) via `templatesService.ts` + pure-TS OOXML writers (`buildDocxBytes`, `buildXlsxBytes`, `buildPptxBytes`), accessible from the Home `New` action.
- **Word, Excel & PowerPoint V2 Editors:** Added DOCX editing (Undo/Redo, paragraphs, headings, tables, attached notes, `.docx`/`.pdf` export), XLSX interactive formula engine (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `IF`, arithmetic, ranges, column sort, quick stats bar, `.xlsx`/`.csv` export), and PPTX slide editor (add/delete/reorder slides, positioned canvas, `.pptx`/`.pdf` export).
- **Advanced PDF Editor & Scanner:** Added PDF Repair (`repairRecoverablePdf`), Text Overlay (`insertTextOverlayToPdf`), AcroForm Fill (`listPdfFormFieldNames` / `fillPdfFormFieldValues`), Flatten Annotations/Forms (`flattenPdfFormAndAnnotations`), Remove Annotations (`removePdfAnnotations`), Reusable Saved Signatures, Multi-page Scan Queue to PDF, and Native Enhancement Filters (`auto`, `shadow_remove`, `bw`, `whiteboard`).
- **Multitasking & Smart File Management:** Added Open Document Tabs, Side-by-Side Split Compare in Reader, Recycle Bin (soft delete, restore, permanent erase), Version History Snapshots, Tag Editor, Bulk Rename, Duplicate Summary, and Low-RAM Adaptive Mode in Settings.

## v1.1.0 — Production Upgrade
- **PDF Engine & Reader:** Added single-page reading mode (`VERT` / `HORIZ` / `SINGLE`), recursive PDF outline page resolution (`getDestination` / `getPageIndex`), and verified offline PDF.js asset smoke check.
- **Word (`DOCX` / `DOCM`):** Added paragraph alignment, text color, highlight background, strikethrough, hyperlinks, headers & footers, explicit page breaks, table cell shading, and ordered/unordered list markers.
- **Excel (`XLSX` / `XLSM` / `CSV` / `TSV`):** Added cell formatting (`xl/styles.xml` bold/italic/colors/alignment), merged cell spans, inline bar chart rendering (`xl/charts/*.xml`), cell editing with non-destructive CSV copy export, and structured Workbook-to-PDF conversion.
- **PowerPoint (`PPTX` / `PPSX`):** Added positioned slide canvas rendering (normalized EMU coordinates, background/shape fills, text sizes, alignment, embedded images, and tables) plus Presentation-to-PDF conversion.
- **Free Document Tools:** Added Electronic Signature pad (`signPdfWithStrokes`), Permanent PDF Redaction (`redactPdfPagePermanently` with page rasterization flattening), Add Page Numbers (`addPageNumbersToPdf`), Crop PDF Pages (`cropPdfPages`), Word/Excel/PowerPoint-to-PDF (`office_to_pdf`), and Batch Processing (`batch_convert`) with live progress bars and cancellation tokens.
- **Home & Navigation:** Added Global Library Search bar, Continue Reading banner, Document Category chips with counts, SQLite schema versioning (`PRAGMA user_version = 2`), and stable tab bar icon components.

## v1.0.0 — Initial Release
- Added Android folder browsing, scoped storage picker, and direct tool imports.
- Implemented universal magic-byte/container file detection, ZIP-bomb/XXE/HTML/SVG security guards, AES-256-GCM Encrypted Vault, and initial PDF/Office/E-book/Image/Code/Archive viewers.
