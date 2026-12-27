/**
 * Core domain types for UNFOLD — Universal Offline Document Viewer.
 */

export type DocumentCategory =
  | 'pdf'
  | 'word'
  | 'spreadsheet'
  | 'presentation'
  | 'opendocument'
  | 'iwork'
  | 'text'
  | 'ebook'
  | 'image'
  | 'code'
  | 'archive'
  | 'other';

export type FormatSupportLevel =
  | 'full'
  | 'partial'
  | 'text_only'
  | 'unsupported';

export type FormatId =
  // PDF
  | 'pdf'
  // Word
  | 'doc'
  | 'docx'
  | 'docm'
  | 'rtf'
  // Spreadsheet
  | 'xls'
  | 'xlsx'
  | 'xlsm'
  | 'csv'
  | 'tsv'
  // Presentation
  | 'ppt'
  | 'pptx'
  | 'pps'
  | 'ppsx'
  // OpenDocument
  | 'odt'
  | 'ods'
  | 'odp'
  // Apple iWork
  | 'pages'
  | 'numbers'
  | 'key'
  // Text & Web
  | 'txt'
  | 'md'
  | 'html'
  | 'htm'
  | 'xml'
  | 'json'
  | 'yaml'
  | 'log'
  // E-books
  | 'epub'
  | 'mobi'
  | 'fb2'
  // Images
  | 'jpeg'
  | 'jpg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'bmp'
  | 'tiff'
  | 'heic'
  | 'heif'
  | 'svg'
  // Programming files
  | 'py'
  | 'java'
  | 'c'
  | 'cpp'
  | 'js'
  | 'ts'
  | 'kt'
  | 'swift'
  | 'sql'
  | 'css'
  | 'sh'
  | 'conf'
  // Archives
  | 'zip'
  | 'rar'
  | '7z'
  | 'tar'
  | 'gz'
  // Additional
  | 'xps'
  | 'oxps'
  | 'eml'
  | 'vcf'
  | 'ics'
  | 'unknown';

export interface FormatCapability {
  id: FormatId;
  label: string;
  category: DocumentCategory;
  extensions: readonly string[];
  mimeTypes: readonly string[];
  supportLevel: FormatSupportLevel;
  supportsPassword: boolean;
  supportsAnnotations: boolean;
  supportsSearch: boolean;
  supportsConversion: boolean;
  convertibleTo: readonly FormatId[];
  engineId: string;
  limitationNote?: string;
}

export type DetectionSignal =
  | 'magic_bytes'
  | 'zip_container'
  | 'ole2_container'
  | 'mime_type'
  | 'extension'
  | 'text_heuristic';

export interface DetectionResult {
  formatId: FormatId;
  category: DocumentCategory;
  detectedMimeType: string;
  extension: string;
  confidence: 'high' | 'medium' | 'low';
  signals: DetectionSignal[];
  isEncrypted?: boolean;
  containerEntries?: string[];
  mismatchWarning?: string;
}

export type ReadingThemeMode = 'light' | 'dark' | 'sepia';
export type PdfScrollMode = 'vertical' | 'horizontal' | 'single';

export interface DocumentRecord {
  id: string;
  uri: string;
  localPath: string;
  name: string;
  extension: string;
  formatId: FormatId;
  category: DocumentCategory;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  pageCount: number | null;
  lastPage: number;
  lastOffset: number;
  isFavourite: boolean;
  isInVault: boolean;
  folderId: string | null;
  thumbnailPath: string | null;
  importedAt: number;
  lastOpenedAt: number | null;
  updatedAt: number;
  deletedAt?: number | null;
  tags?: string[];
}

export interface DocumentVersionRecord {
  id: string;
  documentId: string;
  snapshotPath: string;
  label: string;
  sizeBytes: number;
  createdAt: number;
}

export interface DocumentNoteRecord {
  documentId: string;
  content: string;
  updatedAt: number;
}

export interface SavedSignatureRecord {
  id: string;
  label: string;
  strokesJson: string;
  createdAt: number;
}

export interface BookmarkRecord {
  id: string;
  documentId: string;
  page: number;
  label: string;
  excerpt: string;
  createdAt: number;
}

export type AnnotationType = 'highlight' | 'underline' | 'ink' | 'note';

export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface AnnotationRecord {
  id: string;
  documentId: string;
  page: number;
  type: AnnotationType;
  color: string;
  /** Normalized 0..1 coordinates for page overlay */
  rects?: Array<{x: number; y: number; width: number; height: number}>;
  points?: AnnotationPoint[];
  text?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CollectionRecord {
  id: string;
  name: string;
  createdAt: number;
}

export interface SearchHit {
  id: string;
  page: number;
  snippet: string;
  matchIndex: number;
  locationLabel?: string;
}

export interface OutlineItem {
  id: string;
  title: string;
  page: number;
  children?: OutlineItem[];
}

export interface DocumentMetadata {
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  createdDate?: string;
  modifiedDate?: string;
  pageCount?: number;
  wordCount?: number;
  isEncrypted?: boolean;
  extra?: Record<string, string>;
}

export interface EngineOpenContext {
  document: DocumentRecord;
  password?: string;
  abortSignal?: AbortSignal;
}

export interface EngineOpenResult {
  success: boolean;
  requiresPassword?: boolean;
  errorCode?:
    | 'PASSWORD_REQUIRED'
    | 'INVALID_PASSWORD'
    | 'CORRUPTED'
    | 'SIZE_LIMIT_EXCEEDED'
    | 'SECURITY_BLOCKED'
    | 'UNSUPPORTED'
    | 'IO_ERROR';
  errorMessage?: string;
  metadata?: DocumentMetadata;
  outline?: OutlineItem[];
  limitationBanner?: string;
}

export interface SecurityCheckResult {
  safe: boolean;
  reason?: string;
  code?:
    | 'FILE_TOO_LARGE'
    | 'ZIP_BOMB_RATIO'
    | 'ZIP_BOMB_UNCOMPRESSED_SIZE'
    | 'ZIP_TOO_MANY_ENTRIES'
    | 'PATH_TRAVERSAL'
    | 'XXE_DETECTED'
    | 'MALICIOUS_SVG_SCRIPT'
    | 'MACRO_DETECTED';
  warnings: string[];
}
