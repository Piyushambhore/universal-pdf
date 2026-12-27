import { duplicateSummary } from '../services/librarySearch';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ChevronRight,
  FileCheck2,
  HardDrive,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import {
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../design-system/tokens';
import { useAppTheme } from '../hooks/useAppTheme';
import { useAppStore } from '../state/useAppStore';
import type { RootStackParamList } from '../navigation/types';
import type { ThemePreference } from '../design-system/theme';
import {
  clearTemporaryCaches,
  getStorageSummary,
} from '../services/fileService';
import { formatBytes } from '../utils/formatters';
import { ScreenHeader } from '../components/ScreenHeader';
import type { ReadingThemeMode } from '../types/document';

export function SettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const themePreference = useAppStore(s => s.themePreference);
  const setThemePreference = useAppStore(s => s.setThemePreference);
  const highContrast = useAppStore(s => s.highContrast);
  const setHighContrast = useAppStore(s => s.setHighContrast);
  const readingTheme = useAppStore(s => s.readingTheme);
  const setReadingTheme = useAppStore(s => s.setReadingTheme);
  const reflowFontSize = useAppStore(s => s.reflowFontSize);
  const setReflowFontSize = useAppStore(s => s.setReflowFontSize);
  const lowMemoryMode = useAppStore(s => s.lowMemoryMode);
  const setLowMemoryMode = useAppStore(s => s.setLowMemoryMode);

  const [storage, setStorage] = useState({
    documentsBytes: 0,
    cacheBytes: 0,
    vaultBytes: 0,
  });

  const refreshStorage = useCallback(() => {
    getStorageSummary()
      .then(setStorage)
      .catch(() => {});
  }, []);

  useFocusEffect(refreshStorage);
  const library = useAppStore(s => s.documents);
  const duplicates = React.useMemo(() => duplicateSummary(library), [library]);

  const handleClearCache = async () => {
    const freed = await clearTemporaryCaches();
    refreshStorage();
    Alert.alert(
      'Cache Cleared',
      `Removed ${formatBytes(freed)} of temporary previews and thumbnails.`,
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <ScreenHeader
        title="Settings"
        subtitle="Appearance, accessibility, privacy & storage"
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Appearance */}
        <View style={styles.section}>
          <Text
            style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}
          >
            APPEARANCE
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
              App Theme
            </Text>
            <View style={styles.segmentRow}>
              {(['system', 'light', 'dark'] as ThemePreference[]).map(opt => {
                const active = themePreference === opt;
                return (
                  <Pressable
                    key={opt}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setThemePreference(opt)}
                    style={[
                      styles.segmentBtn,
                      {
                        backgroundColor: active
                          ? theme.colors.accentTint
                          : theme.colors.background,
                        borderColor: active
                          ? theme.colors.accentText
                          : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active
                          ? theme.colors.accentText
                          : theme.colors.text,
                        fontWeight: active ? '700' : '400',
                      }}
                    >
                      {opt.toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.switchRow}>
              <View style={styles.flex1}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                  High Contrast Mode
                </Text>
                <Text
                  style={[styles.rowSub, { color: theme.colors.textSecondary }]}
                >
                  Strengthens text and border contrast for WCAG AAA legibility
                </Text>
              </View>
              <Switch
                accessibilityLabel="High Contrast Mode"
                value={highContrast}
                onValueChange={setHighContrast}
              />
            </View>
          </View>
        </View>

        {/* Reading Preferences */}
        <View style={styles.section}>
          <Text
            style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}
          >
            READING PREFERENCES
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
              Document Surface Theme
            </Text>
            <View style={styles.segmentRow}>
              {(['light', 'dark', 'sepia'] as ReadingThemeMode[]).map(opt => {
                const active = readingTheme === opt;
                return (
                  <Pressable
                    key={opt}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setReadingTheme(opt)}
                    style={[
                      styles.segmentBtn,
                      {
                        backgroundColor: active
                          ? theme.colors.accentTint
                          : theme.colors.background,
                        borderColor: active
                          ? theme.colors.accentText
                          : theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active
                          ? theme.colors.accentText
                          : theme.colors.text,
                        fontWeight: active ? '700' : '400',
                      }}
                    >
                      {opt.toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                Reflow Text Size: {reflowFontSize} pt
              </Text>
              <View style={styles.fontBtns}>
                <Pressable
                  accessibilityLabel="Decrease default text size"
                  onPress={() => setReflowFontSize(reflowFontSize - 2)}
                  style={[
                    styles.smallBtn,
                    { borderColor: theme.colors.border },
                  ]}
                >
                  <Text style={{ color: theme.colors.text }}>-</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="Increase default text size"
                  onPress={() => setReflowFontSize(reflowFontSize + 2)}
                  style={[
                    styles.smallBtn,
                    { borderColor: theme.colors.border },
                  ]}
                >
                  <Text style={{ color: theme.colors.text }}>+</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.switchRow}>
              <View style={styles.flex1}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                  Low-RAM Adaptive Mode
                </Text>
                <Text
                  style={[styles.rowSub, { color: theme.colors.textSecondary }]}
                >
                  Streams large PDFs page-by-page at lower RAM threshold (8 MB)
                  for budget smartphones
                </Text>
              </View>
              <Switch
                accessibilityLabel="Low-RAM Adaptive Mode"
                value={lowMemoryMode}
                onValueChange={setLowMemoryMode}
              />
            </View>
          </View>
        </View>

        {/* Security & Vault */}
        <View style={styles.section}>
          <Text
            style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}
          >
            SECURITY & PRIVACY
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('Vault')}
              style={styles.navRow}
            >
              <Lock size={19} color={theme.colors.accentText} />
              <View style={styles.flex1}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                  Encrypted Document Vault
                </Text>
                <Text
                  style={[styles.rowSub, { color: theme.colors.textSecondary }]}
                >
                  AES-256-GCM encryption at rest · PIN & biometric lock
                </Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </Pressable>

            <View style={styles.infoRow}>
              <ShieldCheck size={19} color={theme.colors.success} />
              <View style={styles.flex1}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                  Strict Offline Privacy Guarantee
                </Text>
                <Text
                  style={[styles.rowSub, { color: theme.colors.textSecondary }]}
                >
                  Zero ads, zero analytics, zero telemetry, zero accounts.
                  Release builds strip INTERNET permission at the OS manifest
                  level.
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Storage Management */}
        <View style={styles.section}>
          <Text
            style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}
          >
            STORAGE
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <View style={styles.infoRow}>
              <HardDrive size={19} color={theme.colors.accentText} />
              <View style={styles.flex1}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                  Library: {formatBytes(storage.documentsBytes)} · Vault:{' '}
                  {formatBytes(storage.vaultBytes)}
                </Text>
                <Text
                  style={[styles.rowSub, { color: theme.colors.textSecondary }]}
                >
                  {duplicates.hashes.size} duplicate groups (
                  {formatBytes(duplicates.bytes)} extra). Search "duplicates" in
                  Files to review.{'\n'}
                  Temporary cache & thumbnails:{' '}
                  {formatBytes(storage.cacheBytes)}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={handleClearCache}
              style={styles.navRow}
            >
              <Trash2 size={18} color={theme.colors.danger} />
              <Text style={[styles.rowLabel, { color: theme.colors.danger }]}>
                Clear Temporary Cache
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Supported Formats & Info */}
        <View style={styles.section}>
          <Text
            style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}
          >
            FORMATS & ABOUT
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('FormatRegistry')}
              style={styles.navRow}
            >
              <FileCheck2 size={19} color={theme.colors.accentText} />
              <View style={styles.flex1}>
                <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                  Supported Format Capability Matrix
                </Text>
                <Text
                  style={[styles.rowSub, { color: theme.colors.textSecondary }]}
                >
                  Inspect exact rendering, search, and conversion support
                </Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </Pressable>

            <View style={styles.aboutBlock}>
              <Text style={[styles.rowLabel, { color: theme.colors.text }]}>
                unfold v2.0.0
              </Text>
              <Text
                style={[styles.rowSub, { color: theme.colors.textSecondary }]}
              >
                Every document. One app. Zero ads. Built with React Native,
                PDF.js (Apache-2.0), pdf-lib (MIT), fflate (MIT),
                fast-xml-parser (MIT), marked (MIT), highlight.js (BSD-3), and
                op-sqlite (MIT).
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: {
    padding: SPACING.md,
    gap: SPACING.lg,
    paddingBottom: SPACING.xxl,
  },
  section: { gap: SPACING.xs },
  sectionTitle: { ...TYPOGRAPHY.micro },
  card: {
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  rowLabel: { ...TYPOGRAPHY.bodyStrong },
  rowSub: { ...TYPOGRAPHY.caption, marginTop: 2 },
  segmentRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  segmentBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.compact,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  flex1: { flex: 1 },
  fontBtns: { flexDirection: 'row', gap: SPACING.xs },
  smallBtn: {
    width: TOUCH_TARGET.compact,
    height: TOUCH_TARGET.compact,
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navRow: {
    minHeight: TOUCH_TARGET.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  aboutBlock: { paddingTop: SPACING.xs },
});
