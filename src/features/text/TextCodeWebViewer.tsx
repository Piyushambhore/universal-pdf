import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import WebView from 'react-native-webview';
import {marked} from 'marked';
import yaml from 'js-yaml';
import hljs from 'highlight.js/lib/core';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import cLang from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import kotlin from 'highlight.js/lib/languages/kotlin';
import swift from 'highlight.js/lib/languages/swift';
import sql from 'highlight.js/lib/languages/sql';
import css from 'highlight.js/lib/languages/css';
import bash from 'highlight.js/lib/languages/bash';
import xmlLang from 'highlight.js/lib/languages/xml';
import jsonLang from 'highlight.js/lib/languages/json';
import yamlLang from 'highlight.js/lib/languages/yaml';
import iniLang from 'highlight.js/lib/languages/ini';
import {
  ChevronLeft,
  Copy,
  Minus,
  Plus,
  Search,
  Share2,
  Volume2,
  VolumeX,
  WrapText,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  SECURITY_LIMITS,
  sanitizeHtmlOrSvg,
} from '../../document-engine/security/fileSecurity';
import {shareDocument} from '../../services/fileService';
import {unfoldNative} from '../../services/nativeBridge';
import type {DocumentRecord} from '../../types/document';

hljs.registerLanguage('py', python);
hljs.registerLanguage('java', java);
hljs.registerLanguage('c', cLang);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('kt', kotlin);
hljs.registerLanguage('swift', swift);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('css', css);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('xml', xmlLang);
hljs.registerLanguage('json', jsonLang);
hljs.registerLanguage('yaml', yamlLang);
hljs.registerLanguage('conf', iniLang);

interface TextCodeWebViewerProps {
  document: DocumentRecord;
  onClose: () => void;
}

export function TextCodeWebViewer({
  document,
  onClose,
}: TextCodeWebViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const reflowFontSize = useAppStore(s => s.reflowFontSize);
  const setReflowFontSize = useAppStore(s => s.setReflowFontSize);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [wordWrap, setWordWrap] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [sourceView, setSourceView] = useState(false);
  const [strippedNotice, setStrippedNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        if (document.sizeBytes > SECURITY_LIMITS.MAX_TEXT_PREVIEW_BYTES) {
          throw new Error(
            `Text file exceeds the ${Math.round(
              SECURITY_LIMITS.MAX_TEXT_PREVIEW_BYTES / (1024 * 1024),
            )} MB safe preview limit.`,
          );
        }
        const bytes = await readFileAsUint8(document.localPath);
        let text = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
        if (document.formatId === 'json') {
          try {
            text = JSON.stringify(JSON.parse(text), null, 2);
          } catch {
            // Keep raw JSON if malformed
          }
        } else if (document.formatId === 'yaml') {
          try {
            yaml.load(text);
          } catch {
            // Keep raw YAML even if invalid syntax
          }
        }
        if (active) {
          setRawText(text);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to read text file.',
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
      unfoldNative.stopSpeaking().catch(() => {});
    };
  }, [document.formatId, document.localPath, document.sizeBytes]);

  const isWebLike =
    document.formatId === 'html' ||
    document.formatId === 'htm' ||
    document.formatId === 'svg' ||
    document.formatId === 'md';

  const sanitizedHtml = useMemo(() => {
    if (!rawText || !isWebLike || sourceView) {
      return null;
    }

    const bg = theme.colors.background;
    const fg = theme.colors.text;
    const border = theme.colors.border;
    const surface = theme.colors.surface;

    if (document.formatId === 'svg') {
      const {sanitized, strippedElements} = sanitizeHtmlOrSvg(rawText, 'svg');
      if (strippedElements > 0) {
        setStrippedNotice(
          `Blocked ${strippedElements} unsafe script/event/external element(s) in SVG.`,
        );
      }
      return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none';"><style>html,body{margin:0;padding:16px;background:${bg};color:${fg};display:flex;justify-content:center;align-items:center;min-height:100vh;}svg{max-width:100%;height:auto;}</style></head><body>${sanitized}</body></html>`;
    }

    if (document.formatId === 'md') {
      const rendered = marked.parse(rawText, {async: false}) as string;
      const {sanitized} = sanitizeHtmlOrSvg(rendered, 'html');
      return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none';"><style>body{margin:0;padding:18px 16px 48px;background:${bg};color:${fg};font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:${reflowFontSize}px;line-height:1.58;}pre,code{background:${surface};border:1px solid ${border};border-radius:6px;padding:2px 5px;font-family:monospace;overflow-x:auto;}pre{padding:12px;}blockquote{border-left:3px solid #B7FFEB;margin-left:0;padding-left:12px;opacity:0.85;}table{border-collapse:collapse;width:100%;}th,td{border:1px solid ${border};padding:6px;}</style></head><body>${sanitized}</body></html>`;
    }

    const {sanitized, strippedElements} = sanitizeHtmlOrSvg(rawText, 'html');
    if (strippedElements > 0) {
      setStrippedNotice(
        `Stripped ${strippedElements} script, event handler, or external resource(s) for offline safety.`,
      );
    }
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none';"><style>body{margin:0;padding:16px;background:${bg};color:${fg};font-family:-apple-system,sans-serif;font-size:${reflowFontSize}px;line-height:1.55;word-break:break-word;}img{max-width:100%;height:auto;}</style></head><body>${sanitized}</body></html>`;
  }, [
    document.formatId,
    isWebLike,
    rawText,
    reflowFontSize,
    sourceView,
    theme.colors.background,
    theme.colors.border,
    theme.colors.surface,
    theme.colors.text,
  ]);

  const lines = useMemo(() => {
    const split = rawText.split(/\r?\n/);
    const q = searchQuery.trim().toLowerCase();
    return split.map((content, idx) => ({
      lineNo: idx + 1,
      content,
      matches: q ? content.toLowerCase().includes(q) : false,
    }));
  }, [rawText, searchQuery]);

  const filteredLines = useMemo(() => {
    if (!searchQuery.trim()) {
      return lines;
    }
    return lines.filter(l => l.matches);
  }, [lines, searchQuery]);

  const highlightedCodeHtml = useMemo(() => {
    if (isWebLike && !sourceView) {
      return null;
    }
    if (
      document.formatId === 'txt' ||
      document.formatId === 'log' ||
      rawText.length > 350_000
    ) {
      return null;
    }
    try {
      const lang = hljs.getLanguage(document.formatId)
        ? document.formatId
        : undefined;
      const result = lang
        ? hljs.highlight(rawText, {language: lang, ignoreIllegals: true})
        : hljs.highlightAuto(rawText);

      const bg = theme.colors.background;
      const fg = theme.colors.text;
      const kwColor = theme.isDark ? '#B7FFEB' : '#0D6E59';
      const strColor = theme.isDark ? '#FDB022' : '#9A6700';
      const comColor = theme.colors.textSecondary;

      return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; connect-src 'none';"><style>body{margin:0;padding:14px;background:${bg};color:${fg};font-family:monospace;font-size:${Math.max(12, reflowFontSize - 2)}px;line-height:1.5;}pre{margin:0;white-space:${wordWrap ? 'pre-wrap' : 'pre'};word-break:${wordWrap ? 'break-word' : 'normal'};}.hljs-keyword,.hljs-built_in,.hljs-type{color:${kwColor};font-weight:600;}.hljs-string,.hljs-number{color:${strColor};}.hljs-comment{color:${comColor};font-style:italic;}</style></head><body><pre>${result.value}</pre></body></html>`;
    } catch {
      return null;
    }
  }, [
    document.formatId,
    isWebLike,
    rawText,
    reflowFontSize,
    sourceView,
    theme.colors.background,
    theme.colors.text,
    theme.colors.textSecondary,
    theme.isDark,
    wordWrap,
  ]);

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.colors.surface,
            borderBottomColor: theme.colors.border,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onClose}
          style={styles.iconBtn}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <View style={styles.titleWrap}>
          <Text
            numberOfLines={1}
            style={[styles.title, {color: theme.colors.text}]}>
            {document.name}
          </Text>
          <Text style={[styles.subtitle, {color: theme.colors.textSecondary}]}>
            {lines.length} lines · {document.formatId.toUpperCase()}
          </Text>
        </View>
        {isWebLike ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle raw source view"
            onPress={() => setSourceView(v => !v)}
            style={styles.sourcePill}>
            <Text style={[styles.sourceText, {color: theme.colors.accentText}]}>
              {sourceView ? 'Preview' : 'Source'}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search text"
          onPress={() => setSearchOpen(v => !v)}
          style={styles.iconBtn}>
          <Search size={19} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy all text"
          onPress={() => unfoldNative.copyToClipboard(rawText).catch(() => {})}
          style={styles.iconBtn}>
          <Copy size={18} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={speaking ? 'Stop reading aloud' : 'Read aloud'}
          onPress={async () => {
            if (speaking) {
              await unfoldNative.stopSpeaking();
              setSpeaking(false);
            } else if (rawText) {
              setSpeaking(true);
              await unfoldNative.speakText(rawText).catch(() => {});
            }
          }}
          style={styles.iconBtn}>
          {speaking ? (
            <VolumeX size={19} color={theme.colors.accentText} />
          ) : (
            <Volume2 size={19} color={theme.colors.text} />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share document"
          onPress={() => shareDocument(document).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>

      {strippedNotice ? (
        <View
          style={[
            styles.notice,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.noticeText, {color: theme.colors.warning}]}>
            {strippedNotice}
          </Text>
        </View>
      ) : null}

      {searchOpen ? (
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <TextInput
            accessibilityLabel="Filter lines"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search lines…"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.searchInput,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.background,
              },
            ]}
          />
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.accentText} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.errorText, {color: theme.colors.danger}]}>
            {error}
          </Text>
        </View>
      ) : (sanitizedHtml || highlightedCodeHtml) && !searchQuery.trim() ? (
        <WebView
          source={{html: sanitizedHtml ?? highlightedCodeHtml ?? ''}}
          originWhitelist={['about:blank', 'data:*']}
          javaScriptEnabled={false}
          allowFileAccess={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={req => req.url.startsWith('about:')}
          style={styles.webview}
        />
      ) : (
        <FlatList
          data={filteredLines}
          keyExtractor={item => String(item.lineNo)}
          initialNumToRender={40}
          windowSize={7}
          contentContainerStyle={styles.linesContent}
          renderItem={({item}) => (
            <View style={styles.lineRow}>
              <Text
                style={[
                  styles.lineNumber,
                  {color: theme.colors.textSecondary},
                ]}>
                {item.lineNo}
              </Text>
              <Text
                selectable
                style={[
                  styles.lineText,
                  {
                    color: theme.colors.text,
                    fontSize: reflowFontSize - 1,
                    lineHeight: Math.round((reflowFontSize - 1) * 1.48),
                    fontFamily:
                      document.category === 'code' ? 'monospace' : undefined,
                  },
                ]}>
                {item.content}
              </Text>
            </View>
          )}
        />
      )}

      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: theme.colors.surface,
            borderTopColor: theme.colors.border,
          },
        ]}>
        <View style={styles.fontRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease font size"
            onPress={() => setReflowFontSize(reflowFontSize - 2)}
            style={styles.iconBtn}>
            <Minus size={18} color={theme.colors.text} />
          </Pressable>
          <Text style={[styles.fontLabel, {color: theme.colors.text}]}>
            {reflowFontSize} pt
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase font size"
            onPress={() => setReflowFontSize(reflowFontSize + 2)}
            style={styles.iconBtn}>
            <Plus size={18} color={theme.colors.text} />
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle word wrap"
          onPress={() => setWordWrap(w => !w)}
          style={styles.wrapBtn}>
          <WrapText
            size={18}
            color={wordWrap ? theme.colors.accentText : theme.colors.textSecondary}
          />
          <Text style={[styles.wrapText, {color: theme.colors.text}]}>
            {wordWrap ? 'Wrap on' : 'Wrap off'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  topBar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleWrap: {flex: 1, paddingHorizontal: SPACING.xs},
  title: {...TYPOGRAPHY.bodyStrong},
  subtitle: {...TYPOGRAPHY.caption},
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourcePill: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 6,
  },
  sourceText: {...TYPOGRAPHY.caption, fontWeight: '700'},
  notice: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  noticeText: {...TYPOGRAPHY.caption},
  searchBar: {
    padding: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg},
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  webview: {flex: 1, backgroundColor: 'transparent'},
  linesContent: {
    padding: SPACING.sm,
    paddingBottom: SPACING.xxl,
  },
  lineRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: 1,
  },
  lineNumber: {
    minWidth: 34,
    textAlign: 'right',
    ...TYPOGRAPHY.mono,
    opacity: 0.6,
  },
  lineText: {
    flex: 1,
  },
  bottomBar: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  fontRow: {flexDirection: 'row', alignItems: 'center'},
  fontLabel: {...TYPOGRAPHY.caption, minWidth: 44, textAlign: 'center'},
  wrapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.sm,
    minHeight: TOUCH_TARGET.compact,
  },
  wrapText: {...TYPOGRAPHY.caption},
});
