import React, {useState} from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ChevronLeft,
  FilePlus2,
  RotateCw,
  Share2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react-native';
import {SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {createNewDocumentFile, shareDocument} from '../../services/fileService';
import {convertImagesToPdfBytes} from '../../document-engine/converters/pdfTools';
import {formatBytes} from '../../utils/formatters';
import type {DocumentRecord} from '../../types/document';

interface ImageViewerProps {
  document: DocumentRecord;
  onClose: () => void;
  onOpenConverted?: (doc: DocumentRecord) => void;
}

export function ImageViewer({
  document,
  onClose,
  onOpenConverted,
}: ImageViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const [rotation, setRotation] = useState(0);
  const [scale, setScale] = useState(1);
  const [dimensions, setDimensions] = useState<{w: number; h: number} | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);

  const fileUri = document.localPath.startsWith('file://')
    ? document.localPath
    : `file://${document.localPath}`;

  const handleConvertToPdf = async () => {
    try {
      setConverting(true);
      const pdfBytes = await convertImagesToPdfBytes([
        {path: document.localPath, formatId: document.formatId},
      ]);
      const baseName = document.name.replace(/\.[^.]+$/, '');
      const created = await createNewDocumentFile(
        `${baseName}.pdf`,
        pdfBytes,
        'application/pdf',
      );
      upsertDocument(created);
      Alert.alert('PDF Created', `Saved "${created.name}" to your library.`, [
        {text: 'Done', style: 'cancel'},
        ...(onOpenConverted
          ? [{text: 'Open PDF', onPress: () => onOpenConverted(created)}]
          : []),
      ]);
    } catch (err) {
      Alert.alert(
        'Conversion unavailable',
        err instanceof Error ? err.message : 'Unable to convert image to PDF.',
      );
    } finally {
      setConverting(false);
    }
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
            {dimensions
              ? `${dimensions.w} × ${dimensions.h} px · ${formatBytes(
                  document.sizeBytes,
                )}`
              : formatBytes(document.sizeBytes)}
          </Text>
        </View>
        {(document.formatId === 'png' ||
          document.formatId === 'jpg' ||
          document.formatId === 'jpeg') && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Convert image to PDF"
            disabled={converting}
            onPress={handleConvertToPdf}
            style={styles.iconBtn}>
            <FilePlus2 size={19} color={theme.colors.accentText} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share image"
          onPress={() => shareDocument(document).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.canvas}
        contentContainerStyle={styles.canvasContent}
        maximumZoomScale={4}
        minimumZoomScale={1}
        centerContent>
        {loadError ? (
          <Text style={[styles.errorText, {color: theme.colors.danger}]}>
            {loadError}
          </Text>
        ) : (
          <Image
            source={{uri: fileUri}}
            onLoad={ev => {
              const src = ev.nativeEvent.source;
              if (src?.width && src?.height) {
                setDimensions({w: src.width, h: src.height});
              }
            }}
            onError={() =>
              setLoadError(
                `This ${document.formatId.toUpperCase()} image could not be decoded by the device OS.`,
              )
            }
            resizeMode="contain"
            style={[
              styles.image,
              {
                transform: [{scale}, {rotate: `${rotation}deg`}],
              },
            ]}
          />
        )}
      </ScrollView>

      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: theme.colors.surface,
            borderTopColor: theme.colors.border,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Rotate 90 degrees"
          onPress={() => setRotation(r => (r + 90) % 360)}
          style={styles.iconBtn}>
          <RotateCw size={19} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom out"
          onPress={() => setScale(s => Math.max(0.5, Number((s - 0.25).toFixed(2))))}
          style={styles.iconBtn}>
          <ZoomOut size={19} color={theme.colors.text} />
        </Pressable>
        <Text style={[styles.zoomText, {color: theme.colors.text}]}>
          {Math.round(scale * 100)}%
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom in"
          onPress={() => setScale(s => Math.min(3.5, Number((s + 0.25).toFixed(2))))}
          style={styles.iconBtn}>
          <ZoomIn size={19} color={theme.colors.text} />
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
  canvas: {flex: 1},
  canvasContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  image: {
    width: '100%',
    height: '100%',
    minHeight: 360,
  },
  errorText: {...TYPOGRAPHY.body, textAlign: 'center', padding: SPACING.lg},
  bottomBar: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  zoomText: {...TYPOGRAPHY.caption, minWidth: 48, textAlign: 'center'},
});
