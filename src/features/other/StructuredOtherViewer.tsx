import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import WebView from 'react-native-webview';
import {ChevronLeft, Share2} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseEmlText,
  parseIcsText,
  parseIWorkBytes,
  parseVcfText,
  parseXpsBytes,
  type ParsedCalendarEvent,
  type ParsedContact,
  type ParsedEmail,
  type ParsedIWorkResult,
  type ParsedXpsResult,
} from '../../document-engine/renderers/structuredFormatsParser';
import {createNewDocumentFile, shareDocument} from '../../services/fileService';
import {ActionButton} from '../../components/ActionButton';
import type {DocumentRecord} from '../../types/document';

interface StructuredOtherViewerProps {
  document: DocumentRecord;
  onClose: () => void;
  onOpenExtractedPdf?: (doc: DocumentRecord) => void;
}

export function StructuredOtherViewer({
  document,
  onClose,
  onOpenExtractedPdf,
}: StructuredOtherViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [iwork, setIwork] = useState<ParsedIWorkResult | null>(null);
  const [xps, setXps] = useState<ParsedXpsResult | null>(null);
  const [email, setEmail] = useState<ParsedEmail | null>(null);
  const [contacts, setContacts] = useState<ParsedContact[] | null>(null);
  const [events, setEvents] = useState<ParsedCalendarEvent[] | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const bytes = await readFileAsUint8(document.localPath);
        const fmt = document.formatId;
        if (fmt === 'pages' || fmt === 'numbers' || fmt === 'key') {
          const res = parseIWorkBytes(bytes);
          if (active) setIwork(res);
        } else if (fmt === 'xps' || fmt === 'oxps') {
          const res = parseXpsBytes(bytes);
          if (active) setXps(res);
        } else {
          const text = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
          if (fmt === 'eml') {
            if (active) setEmail(parseEmlText(text));
          } else if (fmt === 'vcf') {
            if (active) setContacts(parseVcfText(text));
          } else if (fmt === 'ics') {
            if (active) setEvents(parseIcsText(text));
          }
        }
        if (active) setLoading(false);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to parse document.',
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [document.formatId, document.localPath]);

  const handleOpenIWorkPdf = async () => {
    if (!iwork?.previewPdfBytes || !onOpenExtractedPdf) {
      return;
    }
    const baseName = document.name.replace(/\.[^.]+$/, '');
    const created = await createNewDocumentFile(
      `${baseName}_preview.pdf`,
      iwork.previewPdfBytes,
      'application/pdf',
    );
    upsertDocument(created);
    onOpenExtractedPdf(created);
  };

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
            {document.formatId.toUpperCase()}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share"
          onPress={() => shareDocument(document).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>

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
      ) : iwork ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {iwork.limitationNote ? (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              <Text style={[styles.cardTitle, {color: theme.colors.warning}]}>
                Limited iWork Preview
              </Text>
              <Text style={[styles.cardBody, {color: theme.colors.text}]}>
                {iwork.limitationNote}
              </Text>
            </View>
          ) : null}
          {iwork.previewPdfBytes ? (
            <ActionButton
              label="Open embedded QuickLook PDF preview"
              onPress={handleOpenIWorkPdf}
            />
          ) : null}
          {iwork.previewImages.map((uri, idx) => (
            <Image
              key={idx}
              source={{uri}}
              style={styles.previewImg}
              resizeMode="contain"
            />
          ))}
        </ScrollView>
      ) : xps ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {xps.pages.map(p => (
            <View
              key={p.pageNumber}
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              <Text style={[styles.metaLabel, {color: theme.colors.accentText}]}>
                PAGE {p.pageNumber}
              </Text>
              <Text selectable style={[styles.cardBody, {color: theme.colors.text}]}>
                {p.lines.join(' ') || '(No text glyphs on this page)'}
              </Text>
            </View>
          ))}
        </ScrollView>
      ) : email ? (
        <View style={styles.flex}>
          <View
            style={[
              styles.emailHeader,
              {
                backgroundColor: theme.colors.surface,
                borderBottomColor: theme.colors.border,
              },
            ]}>
            <Text style={[styles.emailSubject, {color: theme.colors.text}]}>
              {email.subject}
            </Text>
            <Text style={[styles.emailMeta, {color: theme.colors.textSecondary}]}>
              From: {email.from || 'Unknown'}
            </Text>
            {email.to ? (
              <Text
                style={[styles.emailMeta, {color: theme.colors.textSecondary}]}>
                To: {email.to}
              </Text>
            ) : null}
            {email.date ? (
              <Text
                style={[styles.emailMeta, {color: theme.colors.textSecondary}]}>
                Date: {email.date}
              </Text>
            ) : null}
          </View>
          {email.htmlBody ? (
            <WebView
              source={{
                html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none';"><style>body{margin:0;padding:16px;background:${theme.colors.background};color:${theme.colors.text};font-family:-apple-system,sans-serif;line-height:1.5;}</style></head><body>${email.htmlBody}</body></html>`,
              }}
              originWhitelist={['about:blank', 'data:*']}
              javaScriptEnabled={false}
              allowFileAccess={false}
              mixedContentMode="never"
              onShouldStartLoadWithRequest={req => req.url.startsWith('about:')}
              style={styles.flex}
            />
          ) : (
            <ScrollView contentContainerStyle={styles.scrollContent}>
              <Text selectable style={[styles.cardBody, {color: theme.colors.text}]}>
                {email.textBody}
              </Text>
            </ScrollView>
          )}
        </View>
      ) : contacts ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {contacts.map((c, idx) => (
            <View
              key={idx}
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              <Text style={[styles.cardTitle, {color: theme.colors.text}]}>
                {c.fullName}
              </Text>
              {c.organization ? (
                <Text style={{color: theme.colors.textSecondary}}>
                  {c.organization}
                </Text>
              ) : null}
              {c.phones.map((ph, i) => (
                <Text key={i} selectable style={{color: theme.colors.accentText}}>
                  Tel: {ph}
                </Text>
              ))}
              {c.emails.map((em, i) => (
                <Text key={i} selectable style={{color: theme.colors.text}}>
                  Email: {em}
                </Text>
              ))}
              {c.note ? (
                <Text style={{color: theme.colors.textSecondary}}>{c.note}</Text>
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : events ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {events.map((ev, idx) => (
            <View
              key={idx}
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              <Text style={[styles.cardTitle, {color: theme.colors.text}]}>
                {ev.summary}
              </Text>
              <Text style={{color: theme.colors.accentText}}>
                Start: {ev.start}
              </Text>
              {ev.end ? (
                <Text style={{color: theme.colors.textSecondary}}>
                  End: {ev.end}
                </Text>
              ) : null}
              {ev.location ? (
                <Text style={{color: theme.colors.text}}>
                  Location: {ev.location}
                </Text>
              ) : null}
              {ev.description ? (
                <Text style={{color: theme.colors.text}}>{ev.description}</Text>
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  flex: {flex: 1},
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
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg},
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  scrollContent: {padding: SPACING.md, gap: SPACING.sm},
  card: {
    padding: SPACING.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: SPACING.xs,
  },
  cardTitle: {...TYPOGRAPHY.h2},
  cardBody: {...TYPOGRAPHY.body},
  metaLabel: {...TYPOGRAPHY.micro},
  previewImg: {
    width: '100%',
    height: 360,
    borderRadius: RADIUS.sm,
  },
  emailHeader: {
    padding: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  emailSubject: {...TYPOGRAPHY.h2, marginBottom: 4},
  emailMeta: {...TYPOGRAPHY.caption},
});
