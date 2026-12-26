import { unfoldNative } from './nativeBridge';
import { Alert, Platform } from 'react-native';
import {
  keepLocalCopy,
  pick,
  saveDocuments,
  types,
} from '@react-native-documents/picker';
import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';
import { detectDocumentFormat } from '../document-engine/detection/fileDetector';
import {
  SECURITY_LIMITS,
  validateFileSize,
} from '../document-engine/security/fileSecurity';
import { dbRepo } from '../storage/database';
import type { DocumentRecord } from '../types/document';
import {
  base64ToUint8,
  readFileAsUint8,
  writeUint8ToFile,
} from '../utils/base64';
import { getBaseFileName, sanitizeFileName } from '../utils/formatters';

export const DOCUMENTS_DIR = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/unfold_docs`;
export const EXPORTS_DIR = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/unfold_exports`;
export const THUMBNAILS_DIR = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/unfold_thumbs`;
export const VAULT_DIR = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/unfold_vault`;

export async function ensureAppDirectories(): Promise<void> {
  const dirs = [DOCUMENTS_DIR, EXPORTS_DIR, THUMBNAILS_DIR, VAULT_DIR];
  for (const dir of dirs) {
    const exists = await ReactNativeBlobUtil.fs.exists(dir);
    if (!exists) {
      await ReactNativeBlobUtil.fs.mkdir(dir);
    }
  }
}

export interface ImportResult {
  imported: DocumentRecord[];
  duplicates: Array<{ name: string; existing: DocumentRecord }>;
  errors: string[];
}

/**
 * Computes a fast deterministic SHA-256 fingerprint via BlobUtil native hash.
 */
async function computeFileSha256(localPath: string): Promise<string> {
  try {
    return await ReactNativeBlobUtil.fs.hash(localPath, 'sha256');
  } catch {
    return '';
  }
}

async function readHeaderSlice(
  localPath: string,
  maxBytes = 65536,
): Promise<Uint8Array> {
  try {
    const stat = await ReactNativeBlobUtil.fs.stat(localPath);
    const size = Number(stat.size ?? 0);
    // For ZIP containers under 8 MB, inspect full buffer so container XML entries are detected accurately
    if (size <= 8 * 1024 * 1024) {
      return await readFileAsUint8(localPath);
    }
    const b64 = await ReactNativeBlobUtil.fs.readFile(localPath, 'base64');
    const all = base64ToUint8(b64);
    return all.subarray(0, Math.min(all.length, maxBytes));
  } catch {
    return new Uint8Array(0);
  }
}

/**
 * Imports one or more documents using platform-scoped document picker (SAF / UIDocumentPicker).
 */
export async function pickAndImportDocuments(): Promise<ImportResult> {
  const picked = await pick({
    type: [types.allFiles],
    allowMultiSelection: true,
    mode: 'import',
  });

  return importDocuments(picked);
}

type Source = {
  uri: string;
  name?: string | null;
  type?: string | null;
  size?: number | null;
};

export async function importDocuments(picked: Source[]): Promise<ImportResult> {
  await ensureAppDirectories();
  if (!picked.length) {
    return { imported: [], duplicates: [], errors: [] };
  }

  const imported: DocumentRecord[] = [];
  const duplicates: Array<{ name: string; existing: DocumentRecord }> = [];
  const errors: string[] = [];

  for (const item of picked) {
    let pending: string | undefined;
    try {
      if (item.size != null && item.size >= 0) {
        const check = validateFileSize(item.size);
        if (!check.safe) throw new Error(check.reason);
      }
      let name = item.name;
      let mimeType = item.type;
      let sizeBytes: number;
      if (Platform.OS === 'android') {
        const copy = await unfoldNative.importContent(
          item.uri,
          SECURITY_LIMITS.MAX_DOCUMENT_BYTES,
        );
        pending = copy.path;
        name = name || copy.name;
        mimeType = mimeType || copy.type;
        sizeBytes = copy.size;
      } else {
        const fileName =
          Date.now() + '_' + sanitizeFileName(name || 'document');
        const [copy] = await keepLocalCopy({
          files: [{ uri: item.uri, fileName }],
          destination: 'documentDirectory',
        });
        if (copy?.status !== 'success')
          throw new Error('Unable to copy document.');
        pending = decodeURIComponent(copy.localUri.replace(/^file:\/\//, ''));
        sizeBytes = Number((await ReactNativeBlobUtil.fs.stat(pending)).size);
        const dest = DOCUMENTS_DIR + '/' + fileName;
        await ReactNativeBlobUtil.fs.mv(pending, dest);
        pending = dest;
      }
      const check = validateFileSize(sizeBytes);
      if (!check.safe) throw new Error(check.reason);
      const doc = await registerLocalFile(pending, {
        displayName: name || 'Shared document',
        sourceUri: item.uri,
        mimeType,
        sizeBytes,
      });
      const dup = doc.sha256 ? dbRepo.findDuplicateBySha256(doc.sha256) : null;
      if (dup && (await ReactNativeBlobUtil.fs.exists(dup.localPath))) {
        duplicates.push({ name: doc.name, existing: dup });
        continue;
      }
      dbRepo.upsertDocument(doc);
      pending = undefined;
      imported.push(doc);
    } catch (err) {
      errors.push(
        (item.name ? item.name + ': ' : '') +
          (err instanceof Error ? err.message : 'Unexpected import error.'),
      );
    } finally {
      if (pending) await ReactNativeBlobUtil.fs.unlink(pending).catch(() => {});
    }
  }

  return { imported, duplicates, errors };
}

/**
 * Registers a file already stored in app sandbox (e.g. converted/merged/extracted output)
 * using full signature & container detection.
 */
export async function registerLocalFile(
  localPath: string,
  options?: {
    displayName?: string;
    sourceUri?: string;
    mimeType?: string | null;
    sizeBytes?: number;
    isInVault?: boolean;
  },
): Promise<DocumentRecord> {
  const cleanPath = localPath.replace(/^file:\/\//, '');
  const stat = await ReactNativeBlobUtil.fs.stat(cleanPath);
  const sizeBytes = options?.sizeBytes ?? Number(stat.size ?? 0);
  const name = options?.displayName ?? getBaseFileName(cleanPath);

  const headerBytes =
    sizeBytes <= SECURITY_LIMITS.MAX_TEXT_PREVIEW_BYTES
      ? await readHeaderSlice(cleanPath)
      : new Uint8Array(0);

  const detection = detectDocumentFormat({
    fileName: name,
    mimeType: options?.mimeType,
    containerBytes: headerBytes,
  });

  const sha256 = await computeFileSha256(cleanPath);
  const now = Date.now();

  return {
    id: `doc_${now}_${Math.random().toString(36).slice(2, 8)}`,
    uri: options?.sourceUri ?? `file://${cleanPath}`,
    localPath: cleanPath,
    name,
    extension: detection.extension,
    formatId: detection.formatId,
    category: detection.category,
    mimeType: detection.detectedMimeType,
    sizeBytes,
    sha256,
    pageCount: null,
    lastPage: 1,
    lastOffset: 0,
    isFavourite: false,
    isInVault: Boolean(options?.isInVault),
    folderId: null,
    thumbnailPath: null,
    importedAt: now,
    lastOpenedAt: now,
    updatedAt: now,
  };
}

/**
 * Imports an incoming intent URI (content:// or file://) from WhatsApp, Gmail, browsers, etc.
 */
export async function importExternalUri(
  uri: string,
): Promise<DocumentRecord | null> {
  const result = await importDocuments([
    {
      uri,
      name:
        Platform.OS === 'ios' ? decodeURIComponent(getBaseFileName(uri)) : null,
    },
  ]);
  if (result.errors.length) throw new Error(result.errors[0]);
  return result.imported[0] ?? result.duplicates[0]?.existing ?? null;
}

export function showFileError(error: unknown) {
  if ((error as { code?: string })?.code === 'OPERATION_CANCELED') return;
  Alert.alert(
    'File operation failed',
    error instanceof Error ? error.message : 'Please choose the file again.',
  );
}

export function reportImport(result: ImportResult) {
  if (result.errors.length || result.duplicates.length) {
    Alert.alert(
      'Import summary',
      [
        result.imported.length +
          ' added, ' +
          result.duplicates.length +
          ' already in Files, ' +
          result.errors.length +
          ' failed.',
        ...result.errors.slice(0, 3),
      ].join('\n'),
    );
  }
  return [...result.imported, ...result.duplicates.map(d => d.existing)];
}

export async function createNewDocumentFile(
  fileName: string,
  bytes: Uint8Array,
  mimeType?: string,
): Promise<DocumentRecord> {
  await ensureAppDirectories();
  const safeName = sanitizeFileName(fileName);
  const destPath = `${DOCUMENTS_DIR}/${Date.now()}_${safeName}`;
  await writeUint8ToFile(destPath, bytes);
  const doc = await registerLocalFile(destPath, {
    displayName: safeName,
    mimeType,
  });
  dbRepo.upsertDocument(doc);
  return doc;
}

export async function copyDocumentLocally(
  doc: DocumentRecord,
  newName?: string,
): Promise<DocumentRecord> {
  await ensureAppDirectories();
  const safeName = sanitizeFileName(newName ?? `Copy of ${doc.name}`);
  const destPath = `${DOCUMENTS_DIR}/${Date.now()}_${safeName}`;
  await ReactNativeBlobUtil.fs.cp(doc.localPath, destPath);
  const copyDoc = await registerLocalFile(destPath, {
    displayName: safeName,
    mimeType: doc.mimeType,
  });
  dbRepo.upsertDocument(copyDoc);
  return copyDoc;
}

export async function deleteDocumentAndFile(
  doc: DocumentRecord,
): Promise<void> {
  if (doc.localPath) {
    const exists = await ReactNativeBlobUtil.fs
      .exists(doc.localPath)
      .catch(() => false);
    if (exists) {
      await ReactNativeBlobUtil.fs.unlink(doc.localPath).catch(() => {});
    }
  }
  if (doc.thumbnailPath) {
    await ReactNativeBlobUtil.fs.unlink(doc.thumbnailPath).catch(() => {});
  }
  dbRepo.deleteDocument(doc.id);
}

export async function shareDocument(doc: DocumentRecord): Promise<void> {
  const fileUrl = doc.localPath.startsWith('file://')
    ? doc.localPath
    : `file://${doc.localPath}`;
  await Share.open({
    url: fileUrl,
    type: doc.mimeType || undefined,
    title: doc.name,
    failOnCancel: false,
  });
}

export async function exportDocumentToDevice(
  doc: DocumentRecord,
): Promise<boolean> {
  const fileUrl = doc.localPath.startsWith('file://')
    ? doc.localPath
    : `file://${doc.localPath}`;
  const res = await saveDocuments({
    sourceUris: [fileUrl],
    fileName: doc.name,
    mimeType: doc.mimeType,
    copy: true,
  });
  return res.length > 0;
}

export async function clearTemporaryCaches(): Promise<number> {
  let freedBytes = 0;
  for (const dir of [EXPORTS_DIR, THUMBNAILS_DIR]) {
    const exists = await ReactNativeBlobUtil.fs.exists(dir).catch(() => false);
    if (!exists) {
      continue;
    }
    const items = await ReactNativeBlobUtil.fs.lstat(dir).catch(() => []);
    for (const item of items) {
      freedBytes += Number(item.size ?? 0);
      await ReactNativeBlobUtil.fs.unlink(item.path).catch(() => {});
    }
  }
  return freedBytes;
}

export async function getStorageSummary(): Promise<{
  documentsBytes: number;
  cacheBytes: number;
  vaultBytes: number;
}> {
  const sumDir = async (dir: string): Promise<number> => {
    const exists = await ReactNativeBlobUtil.fs.exists(dir).catch(() => false);
    if (!exists) {
      return 0;
    }
    const items = await ReactNativeBlobUtil.fs.lstat(dir).catch(() => []);
    return items.reduce((acc, item) => acc + Number(item.size ?? 0), 0);
  };
  const [documentsBytes, exportsBytes, thumbsBytes, vaultBytes] =
    await Promise.all([
      sumDir(DOCUMENTS_DIR),
      sumDir(EXPORTS_DIR),
      sumDir(THUMBNAILS_DIR),
      sumDir(VAULT_DIR),
    ]);
  return {
    documentsBytes,
    cacheBytes: exportsBytes + thumbsBytes,
    vaultBytes,
  };
}
