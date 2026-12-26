# UNFOLD V2 implementation

Work is on feature/unfold-v2-intelligence in an initially untracked workspace. The immediate priority is Android document access and reader failures. No data migration or automatic cleanup of existing records is required.

## Current state

- V1 uses React Native tabs, Zustand and OP-SQLite with separate library and vault records. The original Files screen queried only the library. It never browsed phone storage. Import failures there were suppressed.
- Android now uses the system tree picker and one saved grant in preferences. Native queries list direct children off the UI thread. The app does not crawl all shared storage. Imports stream to unique private paths with a 150 MiB ceiling. Failed registrations remove partial copies. Shared intents use content URIs and provider metadata. Vault records are excluded from duplicate lookup.
- Home, Files and tools share import logic. Dashboard storage refreshes on focus. Exact matches reuse an existing readable copy. Search supports terms, common format aliases, size comparisons, duplicates and last-month imports. Content search still extracts on demand and skips large files.
- Camera output has a distinct provider authority. The PDF.js build now replaces module-only URL syntax and checks classic script parsing. A standalone test loads the shipped engine and extracts generated text.
- Baseline 23 tests passed. Debug compilation reached Kotlin and was stopped during C++ compilation to prioritize release builds. Updated TypeScript and 30 Jest tests passed. No measured performance comparison or iOS device verification yet.

## Remaining work

Verify folder grant persistence, revocation, sharing, export, camera, tools and vault behavior on additional devices. Keep original files unchanged. Test iOS picker and reader on a Mac. Profile large folders and large imports. The current list materializes one directory at a time. Use pagination for extreme directories.

Next implement versioned local text indexing with vault exclusion and invalidation on changes. Add OCR persistence and bundled offline models, classification, rename previews, similarity groups, date reminders, smart collections and command previews. The current OCR tool uses Play Services models, whose first use can depend on model availability. No universal offline OCR guarantee. Existing conversion and archive limits still apply. No production signing or publication.
