# Accessibility Audit (WCAG 2.2 AA)

| Criterion | Implementation Status | Details |
| --- | --- | --- |
| **Screen Reader Labels & Roles** | Implemented | `accessibilityRole="button" | "header" | "tab"` and descriptive `accessibilityLabel` across `ActionButton`, `DocumentRow`, `ScreenHeader`, `PdfViewer`, `FilesScreen`, `SettingsScreen`. Verified in `src/tests/uiAndAccessibility.test.tsx`. |
| **Touch Target Size (>= 48dp)** | Implemented | `TOUCH_TARGET.min = 48` enforced on primary buttons, inputs, rows, and tool items (`TOUCH_TARGET.compact = 44` for dense icon toolbars with `hitSlop={6}`). |
| **Dynamic Font Scaling** | Implemented | `maxFontSizeMultiplier` (1.3–1.6) preserved on UI labels; reflowable Word/Text/Code/EPUB viewers support adjustable `12pt–28pt` reading size. |
| **Color & Contrast** | Implemented | `#101114` / `#F5F5F0` / `#0D6E59` / `#B7FFEB` exceed 4.5:1 AA contrast; optional **High Contrast Mode** in Settings raises foregrounds to `#FFFFFF` / `#000000` with thickened borders. |
| **Color-Independent Indicators** | Implemented | Format badges, capability statuses, selection checkboxes, and active tabs use text labels and distinct icons in addition to color. |
| **Reduced Motion** | Implemented | `useAppTheme()` subscribes to `AccessibilityInfo.isReduceMotionEnabled()`. |
| **Text-to-Speech (TTS)** | Implemented | Native Android `TextToSpeech` wired in `WordViewer`, `TextCodeWebViewer`, and `EbookViewer`. |
| **Modal Focus & Live Errors** | Implemented | `PasswordModal` sets `accessibilityViewIsModal` and `accessibilityLiveRegion="polite"` on error messages. |
