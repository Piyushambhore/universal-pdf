import {open, type DB} from '@op-engineering/op-sqlite';
import type {
  AnnotationRecord,
  BookmarkRecord,
  CollectionRecord,
  DocumentNoteRecord,
  DocumentRecord,
  DocumentVersionRecord,
  PdfScrollMode,
  ReadingThemeMode,
  SavedSignatureRecord,
} from '../types/document';
import type {ThemePreference} from '../design-system/theme';

let dbInstance: DB | null = null;

export function getDatabase(): DB {
  if (dbInstance) {
    return dbInstance;
  }
  dbInstance = open({name: 'unfold.sqlite'});
  initSchema(dbInstance);
  return dbInstance;
}

function initSchema(db: DB): void {
  const versionRes = db.executeSync('PRAGMA user_version;');
  const currentVersion = Number(versionRes.rows[0]?.user_version ?? 0);

  db.executeSync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      uri TEXT NOT NULL,
      local_path TEXT NOT NULL,
      name TEXT NOT NULL,
      extension TEXT NOT NULL,
      format_id TEXT NOT NULL,
      category TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      page_count INTEGER,
      last_page INTEGER NOT NULL DEFAULT 1,
      last_offset REAL NOT NULL DEFAULT 0,
      is_favourite INTEGER NOT NULL DEFAULT 0,
      is_in_vault INTEGER NOT NULL DEFAULT 0,
      folder_id TEXT,
      thumbnail_path TEXT,
      imported_at INTEGER NOT NULL,
      last_opened_at INTEGER,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      tags_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE INDEX IF NOT EXISTS idx_documents_last_opened
      ON documents(last_opened_at DESC);
    CREATE INDEX IF NOT EXISTS idx_documents_sha256
      ON documents(sha256);

    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collection_documents (
      collection_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (collection_id, document_id),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      page INTEGER NOT NULL,
      label TEXT NOT NULL,
      excerpt TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_bookmarks_doc
      ON bookmarks(document_id, page ASC);

    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      page INTEGER NOT NULL,
      type TEXT NOT NULL,
      color TEXT NOT NULL,
      rects_json TEXT,
      points_json TEXT,
      text TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_annotations_doc_page
      ON annotations(document_id, page ASC);

    CREATE TABLE IF NOT EXISTS document_versions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      snapshot_path TEXT NOT NULL,
      label TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS document_notes (
      document_id TEXT PRIMARY KEY,
      content TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS saved_signatures (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      strokes_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS preferences (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  if (currentVersion < 3) {
    // Safely add V2 columns when upgrading from an existing V1 database
    try {
      db.executeSync('ALTER TABLE documents ADD COLUMN deleted_at INTEGER;');
    } catch {
      // Column already exists
    }
    try {
      db.executeSync(
        "ALTER TABLE documents ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';",
      );
    } catch {
      // Column already exists
    }
    db.executeSync(`
      CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
      PRAGMA user_version = 3;
    `);
  }
}

function mapDocumentRow(row: Record<string, unknown>): DocumentRecord {
  let tags: string[] = [];
  try {
    if (row.tags_json) {
      tags = JSON.parse(String(row.tags_json));
    }
  } catch {
    tags = [];
  }
  return {
    id: String(row.id),
    uri: String(row.uri),
    localPath: String(row.local_path),
    name: String(row.name),
    extension: String(row.extension),
    formatId: String(row.format_id) as DocumentRecord['formatId'],
    category: String(row.category) as DocumentRecord['category'],
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    sha256: String(row.sha256 ?? ''),
    pageCount: row.page_count == null ? null : Number(row.page_count),
    lastPage: Number(row.last_page ?? 1),
    lastOffset: Number(row.last_offset ?? 0),
    isFavourite: Number(row.is_favourite ?? 0) === 1,
    isInVault: Number(row.is_in_vault ?? 0) === 1,
    folderId: row.folder_id == null ? null : String(row.folder_id),
    thumbnailPath:
      row.thumbnail_path == null ? null : String(row.thumbnail_path),
    importedAt: Number(row.imported_at),
    lastOpenedAt:
      row.last_opened_at == null ? null : Number(row.last_opened_at),
    updatedAt: Number(row.updated_at),
    deletedAt: row.deleted_at == null ? null : Number(row.deleted_at),
    tags,
  };
}

export const dbRepo = {
  listDocuments(includeVault = false): DocumentRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      includeVault
        ? 'SELECT * FROM documents WHERE deleted_at IS NULL ORDER BY COALESCE(last_opened_at, imported_at) DESC'
        : 'SELECT * FROM documents WHERE is_in_vault = 0 AND deleted_at IS NULL ORDER BY COALESCE(last_opened_at, imported_at) DESC',
    );
    return res.rows.map(mapDocumentRow);
  },

  listTrashDocuments(): DocumentRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM documents WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC',
    );
    return res.rows.map(mapDocumentRow);
  },

  listVaultDocuments(): DocumentRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM documents WHERE is_in_vault = 1 AND deleted_at IS NULL ORDER BY updated_at DESC',
    );
    return res.rows.map(mapDocumentRow);
  },

  findDuplicateBySha256(sha256: string): DocumentRecord | null {
    if (!sha256) {
      return null;
    }
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM documents WHERE sha256 = ? AND is_in_vault = 0 AND deleted_at IS NULL LIMIT 1',
      [sha256],
    );
    if (res.rows.length === 0) {
      return null;
    }
    return mapDocumentRow(res.rows[0]);
  },

  upsertDocument(doc: DocumentRecord): void {
    const db = getDatabase();
    db.executeSync(
      `INSERT INTO documents (
        id, uri, local_path, name, extension, format_id, category, mime_type,
        size_bytes, sha256, page_count, last_page, last_offset, is_favourite,
        is_in_vault, folder_id, thumbnail_path, imported_at, last_opened_at, updated_at,
        deleted_at, tags_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        uri = excluded.uri,
        local_path = excluded.local_path,
        name = excluded.name,
        extension = excluded.extension,
        format_id = excluded.format_id,
        category = excluded.category,
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes,
        sha256 = excluded.sha256,
        page_count = excluded.page_count,
        last_page = excluded.last_page,
        last_offset = excluded.last_offset,
        is_favourite = excluded.is_favourite,
        is_in_vault = excluded.is_in_vault,
        folder_id = excluded.folder_id,
        thumbnail_path = excluded.thumbnail_path,
        last_opened_at = excluded.last_opened_at,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at,
        tags_json = excluded.tags_json`,
      [
        doc.id,
        doc.uri,
        doc.localPath,
        doc.name,
        doc.extension,
        doc.formatId,
        doc.category,
        doc.mimeType,
        doc.sizeBytes,
        doc.sha256,
        doc.pageCount,
        doc.lastPage,
        doc.lastOffset,
        doc.isFavourite ? 1 : 0,
        doc.isInVault ? 1 : 0,
        doc.folderId,
        doc.thumbnailPath,
        doc.importedAt,
        doc.lastOpenedAt,
        doc.updatedAt,
        doc.deletedAt ?? null,
        JSON.stringify(doc.tags ?? []),
      ],
    );
  },

  softDeleteDocument(id: string): void {
    const db = getDatabase();
    db.executeSync('UPDATE documents SET deleted_at = ? WHERE id = ?', [
      Date.now(),
      id,
    ]);
  },

  restoreDocument(id: string): void {
    const db = getDatabase();
    db.executeSync('UPDATE documents SET deleted_at = NULL WHERE id = ?', [id]);
  },

  deleteDocument(id: string): void {
    const db = getDatabase();
    db.executeSync('DELETE FROM documents WHERE id = ?', [id]);
  },

  updateReadingProgress(
    id: string,
    page: number,
    offset: number,
    pageCount?: number | null,
  ): void {
    const db = getDatabase();
    const now = Date.now();
    if (pageCount !== undefined) {
      db.executeSync(
        'UPDATE documents SET last_page = ?, last_offset = ?, page_count = ?, last_opened_at = ?, updated_at = ? WHERE id = ?',
        [page, offset, pageCount, now, now, id],
      );
    } else {
      db.executeSync(
        'UPDATE documents SET last_page = ?, last_offset = ?, last_opened_at = ?, updated_at = ? WHERE id = ?',
        [page, offset, now, now, id],
      );
    }
  },

  listBookmarks(documentId: string): BookmarkRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM bookmarks WHERE document_id = ? ORDER BY page ASC, created_at ASC',
      [documentId],
    );
    return res.rows.map(r => ({
      id: String(r.id),
      documentId: String(r.document_id),
      page: Number(r.page),
      label: String(r.label),
      excerpt: String(r.excerpt ?? ''),
      createdAt: Number(r.created_at),
    }));
  },

  addBookmark(bookmark: BookmarkRecord): void {
    const db = getDatabase();
    db.executeSync(
      'INSERT INTO bookmarks (id, document_id, page, label, excerpt, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        bookmark.id,
        bookmark.documentId,
        bookmark.page,
        bookmark.label,
        bookmark.excerpt,
        bookmark.createdAt,
      ],
    );
  },

  deleteBookmark(id: string): void {
    const db = getDatabase();
    db.executeSync('DELETE FROM bookmarks WHERE id = ?', [id]);
  },

  listAnnotations(documentId: string): AnnotationRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM annotations WHERE document_id = ? ORDER BY page ASC, created_at ASC',
      [documentId],
    );
    return res.rows.map(r => ({
      id: String(r.id),
      documentId: String(r.document_id),
      page: Number(r.page),
      type: String(r.type) as AnnotationRecord['type'],
      color: String(r.color),
      rects: r.rects_json ? JSON.parse(String(r.rects_json)) : undefined,
      points: r.points_json ? JSON.parse(String(r.points_json)) : undefined,
      text: r.text == null ? undefined : String(r.text),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  },

  saveAnnotation(ann: AnnotationRecord): void {
    const db = getDatabase();
    db.executeSync(
      `INSERT INTO annotations (id, document_id, page, type, color, rects_json, points_json, text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         color = excluded.color,
         rects_json = excluded.rects_json,
         points_json = excluded.points_json,
         text = excluded.text,
         updated_at = excluded.updated_at`,
      [
        ann.id,
        ann.documentId,
        ann.page,
        ann.type,
        ann.color,
        ann.rects ? JSON.stringify(ann.rects) : null,
        ann.points ? JSON.stringify(ann.points) : null,
        ann.text ?? null,
        ann.createdAt,
        ann.updatedAt,
      ],
    );
  },

  deleteAnnotation(id: string): void {
    const db = getDatabase();
    db.executeSync('DELETE FROM annotations WHERE id = ?', [id]);
  },

  addVersionSnapshot(version: DocumentVersionRecord): void {
    const db = getDatabase();
    db.executeSync(
      'INSERT INTO document_versions (id, document_id, snapshot_path, label, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        version.id,
        version.documentId,
        version.snapshotPath,
        version.label,
        version.sizeBytes,
        version.createdAt,
      ],
    );
  },

  listVersions(documentId: string): DocumentVersionRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM document_versions WHERE document_id = ? ORDER BY created_at DESC LIMIT 20',
      [documentId],
    );
    return res.rows.map(r => ({
      id: String(r.id),
      documentId: String(r.document_id),
      snapshotPath: String(r.snapshot_path),
      label: String(r.label),
      sizeBytes: Number(r.size_bytes ?? 0),
      createdAt: Number(r.created_at),
    }));
  },

  getDocumentNote(documentId: string): DocumentNoteRecord | null {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM document_notes WHERE document_id = ? LIMIT 1',
      [documentId],
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      documentId: String(r.document_id),
      content: String(r.content ?? ''),
      updatedAt: Number(r.updated_at),
    };
  },

  saveDocumentNote(note: DocumentNoteRecord): void {
    const db = getDatabase();
    db.executeSync(
      `INSERT INTO document_notes (document_id, content, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(document_id) DO UPDATE SET
         content = excluded.content,
         updated_at = excluded.updated_at`,
      [note.documentId, note.content, note.updatedAt],
    );
  },

  saveReusableSignature(sig: SavedSignatureRecord): void {
    const db = getDatabase();
    db.executeSync(
      'INSERT INTO saved_signatures (id, label, strokes_json, created_at) VALUES (?, ?, ?, ?)',
      [sig.id, sig.label, sig.strokesJson, sig.createdAt],
    );
  },

  listReusableSignatures(): SavedSignatureRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM saved_signatures ORDER BY created_at DESC LIMIT 10',
    );
    return res.rows.map(r => ({
      id: String(r.id),
      label: String(r.label),
      strokesJson: String(r.strokes_json),
      createdAt: Number(r.created_at),
    }));
  },

  deleteReusableSignature(id: string): void {
    const db = getDatabase();
    db.executeSync('DELETE FROM saved_signatures WHERE id = ?', [id]);
  },

  listCollections(): CollectionRecord[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT * FROM collections ORDER BY name COLLATE NOCASE ASC',
    );
    return res.rows.map(r => ({
      id: String(r.id),
      name: String(r.name),
      createdAt: Number(r.created_at),
    }));
  },

  createCollection(collection: CollectionRecord): void {
    const db = getDatabase();
    db.executeSync(
      'INSERT INTO collections (id, name, created_at) VALUES (?, ?, ?)',
      [collection.id, collection.name, collection.createdAt],
    );
  },

  addDocumentToCollection(collectionId: string, documentId: string): void {
    const db = getDatabase();
    db.executeSync(
      'INSERT OR IGNORE INTO collection_documents (collection_id, document_id, added_at) VALUES (?, ?, ?)',
      [collectionId, documentId, Date.now()],
    );
  },

  listCollectionDocumentIds(collectionId: string): string[] {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT document_id FROM collection_documents WHERE collection_id = ?',
      [collectionId],
    );
    return res.rows.map(r => String(r.document_id));
  },

  getPreference(key: string): string | null {
    const db = getDatabase();
    const res = db.executeSync(
      'SELECT value FROM preferences WHERE key = ? LIMIT 1',
      [key],
    );
    if (res.rows.length === 0) {
      return null;
    }
    return String(res.rows[0].value);
  },

  setPreference(key: string, value: string): void {
    const db = getDatabase();
    db.executeSync(
      `INSERT INTO preferences (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value],
    );
  },
};

export interface PersistedPreferences {
  themePreference: ThemePreference;
  highContrast: boolean;
  readingTheme: ReadingThemeMode;
  pdfScrollMode: PdfScrollMode;
  reflowFontSize: number;
  keepScreenAwake: boolean;
  lowMemoryMode: boolean;
}

export function loadPersistedPreferences(): PersistedPreferences {
  const theme = (dbRepo.getPreference('themePreference') ?? 'system') as ThemePreference;
  const highContrast = dbRepo.getPreference('highContrast') === '1';
  const readingTheme = (dbRepo.getPreference('readingTheme') ?? 'light') as ReadingThemeMode;
  const pdfScrollMode = (dbRepo.getPreference('pdfScrollMode') ?? 'vertical') as PdfScrollMode;
  const reflowFontSize = Number(dbRepo.getPreference('reflowFontSize') ?? 16) || 16;
  const keepScreenAwake = dbRepo.getPreference('keepScreenAwake') === '1';
  const lowMemoryMode = dbRepo.getPreference('lowMemoryMode') === '1';

  return {
    themePreference: theme,
    highContrast,
    readingTheme,
    pdfScrollMode,
    reflowFontSize,
    keepScreenAwake,
    lowMemoryMode,
  };
}
