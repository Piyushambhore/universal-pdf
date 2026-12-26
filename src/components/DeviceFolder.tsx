import React, { useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  pickDirectory,
  releaseLongTermAccess,
} from '@react-native-documents/picker';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useAppStore } from '../state/useAppStore';
import { dbRepo } from '../storage/database';
import { unfoldNative, type FolderEntry } from '../services/nativeBridge';
import {
  importDocuments,
  reportImport,
  showFileError,
} from '../services/fileService';
import { useAppTheme } from '../hooks/useAppTheme';
import { formatBytes } from '../utils/formatters';
import { ActionButton } from './ActionButton';

const key = 'androidFolder';
export function DeviceFolder() {
  const { colors } = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [tree, setTree] = useState('');
  const [path, setPath] = useState<FolderEntry[]>([]);
  const [rows, setRows] = useState<FolderEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  if (Platform.OS !== 'android') return null;

  async function load(uri: string, trail: FolderEntry[]) {
    setTree(uri);
    setPath(trail);
    setRows([]);
    setQuery('');
    setError('');
    setBusy(true);
    try {
      const entries = await unfoldNative.listFolder(
        uri,
        trail[trail.length - 1]?.id ?? null,
      );
      setRows(
        entries.sort(
          (a, b) =>
            Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Select this folder again.');
    } finally {
      setBusy(false);
    }
  }
  async function choose(change = false) {
    setBusy(true);
    try {
      const old = dbRepo.getPreference(key);
      if (old && !change) {
        await load(old, []);
        return;
      }
      const picked = await pickDirectory({ requestLongTermAccess: true });
      const saved = picked.bookmarkStatus === 'success';
      dbRepo.setPreference(key, saved ? picked.uri : '');
      if (old && old !== picked.uri)
        await releaseLongTermAccess([old]).catch(() => {});
      await load(picked.uri, []);
      if (!saved)
        Alert.alert(
          'Temporary access',
          'You may need to choose this folder again next time.',
        );
    } catch (e) {
      showFileError(e);
    } finally {
      setBusy(false);
    }
  }
  async function forget() {
    try {
      const saved = dbRepo.getPreference(key);
      if (saved) {
        const [result] = await releaseLongTermAccess([saved]);
        if (result?.status !== 'success')
          Alert.alert(
            'Could not confirm removal',
            'Check folder permissions in Android settings.',
          );
      }
      dbRepo.setPreference(key, '');
      setTree('');
      setRows([]);
      setPath([]);
    } catch (e) {
      showFileError(e);
    }
  }
  async function open(item: FolderEntry) {
    if (item.folder) return load(tree, [...path, item]);
    setBusy(true);
    try {
      const result = await importDocuments([item]);
      const doc = result.imported[0] ?? result.duplicates[0]?.existing;
      if (!doc) {
        reportImport(result);
        return;
      }
      const store = useAppStore.getState();
      store.hydrate();
      store.setCategoryFilter('all');
      store.setSearchQuery('');
      setTree('');
      navigation.navigate('Reader', { documentId: doc.id });
    } catch (e) {
      showFileError(e);
    } finally {
      setBusy(false);
    }
  }
  const back = () => {
    if (busy) return;
    if (path.length) load(tree, path.slice(0, -1));
    else setTree('');
  };
  return (
    <>
      <ActionButton
        label="Browse device folder"
        variant="secondary"
        loading={busy && !tree}
        onPress={() => choose()}
        accessibilityHint="Choose a folder to browse. Opening a file saves a private copy."
      />
      <Modal visible={!!tree} onRequestClose={back} animationType="slide">
        <SafeAreaView
          style={[styles.root, { backgroundColor: colors.background }]}
        >
          <View style={styles.row}>
            <ActionButton
              label={path.length ? 'Back' : 'Close'}
              disabled={busy}
              variant="ghost"
              onPress={back}
            />
            <ActionButton
              label="Change folder"
              variant="secondary"
              disabled={busy}
              onPress={() => choose(true)}
            />
          </View>
          <Text
            numberOfLines={1}
            style={[styles.title, { color: colors.text }]}
          >
            {path[path.length - 1]?.name ?? 'Device folder'}
          </Text>
          <Text style={{ color: colors.textSecondary }}>
            Open a file to save a copy in Files. Originals stay unchanged.
          </Text>
          <TextInput
            accessibilityLabel="Filter device folder"
            value={query}
            onChangeText={setQuery}
            placeholder="Find in this folder"
            placeholderTextColor={colors.textSecondary}
            style={[
              styles.input,
              { color: colors.text, borderColor: colors.border },
            ]}
          />
          <FlatList
            data={rows.filter(r =>
              r.name.toLowerCase().includes(query.trim().toLowerCase()),
            )}
            keyExtractor={r => r.id}
            ListEmptyComponent={
              <Text style={{ color: colors.textSecondary }}>
                {busy ? 'Reading folder…' : error || 'No files found here.'}
              </Text>
            }
            renderItem={({ item }) => (
              <Pressable
                disabled={busy}
                accessibilityRole="button"
                onPress={() => open(item)}
                style={[styles.item, { borderColor: colors.border }]}
              >
                <Text numberOfLines={2} style={{ color: colors.text }}>
                  {item.name}
                </Text>
                <Text style={{ color: colors.textSecondary }}>
                  {item.folder
                    ? 'Folder ›'
                    : item.size == null
                    ? 'File'
                    : formatBytes(item.size)}
                </Text>
              </Pressable>
            )}
          />
          <View style={styles.row}>
            <ActionButton
              variant="ghost"
              label="Forget folder"
              disabled={busy}
              onPress={forget}
            />
            <ActionButton
              label="Refresh"
              loading={busy}
              onPress={() => load(tree, path)}
            />
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, padding: 16, gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { fontSize: 22, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
  },
  item: {
    paddingVertical: 14,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
