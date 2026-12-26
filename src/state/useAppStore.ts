import {Alert} from 'react-native';
import {create} from 'zustand';
import type {
  CollectionRecord,
  DocumentCategory,
  DocumentRecord,
  PdfScrollMode,
  ReadingThemeMode,
} from '../types/document';
import type {ThemePreference} from '../design-system/theme';
import {dbRepo, loadPersistedPreferences} from '../storage/database';

export type SortField = 'recent' | 'name' | 'date' | 'size' | 'type';
export type SortDirection = 'asc' | 'desc';

interface AppState {
  initialized: boolean;
  documents: DocumentRecord[];
  vaultDocuments: DocumentRecord[];
  collections: CollectionRecord[];
  activeCategoryFilter: DocumentCategory | 'all' | 'favourites';
  searchQuery: string;
  sortField: SortField;
  sortDirection: SortDirection;
  viewMode: 'list' | 'grid';

  // Preferences
  themePreference: ThemePreference;
  highContrast: boolean;
  readingTheme: ReadingThemeMode;
  pdfScrollMode: PdfScrollMode;
  reflowFontSize: number;
  keepScreenAwake: boolean;

  // Vault session state
  vaultUnlocked: boolean;
  vaultConfigured: boolean;

  // Actions
  hydrate: () => void;
  upsertDocument: (doc: DocumentRecord) => void;
  removeDocument: (id: string) => void;
  toggleFavourite: (id: string) => void;
  renameDocument: (id: string, newName: string) => void;
  updateReadingProgress: (
    id: string,
    page: number,
    offset: number,
    pageCount?: number | null,
  ) => void;
  setCategoryFilter: (filter: DocumentCategory | 'all' | 'favourites') => void;
  setSearchQuery: (query: string) => void;
  setSort: (field: SortField, direction?: SortDirection) => void;
  setViewMode: (mode: 'list' | 'grid') => void;
  setThemePreference: (pref: ThemePreference) => void;
  setHighContrast: (enabled: boolean) => void;
  setReadingTheme: (mode: ReadingThemeMode) => void;
  setPdfScrollMode: (mode: PdfScrollMode) => void;
  setReflowFontSize: (size: number) => void;
  setKeepScreenAwake: (enabled: boolean) => void;
  createCollection: (name: string) => CollectionRecord;
  addDocumentToCollection: (collectionId: string, documentId: string) => void;
  setVaultUnlocked: (unlocked: boolean) => void;
  setVaultConfigured: (configured: boolean) => void;
  refreshVaultDocuments: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  documents: [],
  vaultDocuments: [],
  collections: [],
  activeCategoryFilter: 'all',
  searchQuery: '',
  sortField: 'recent',
  sortDirection: 'desc',
  viewMode: 'list',

  themePreference: 'system',
  highContrast: false,
  readingTheme: 'light',
  pdfScrollMode: 'vertical',
  reflowFontSize: 16,
  keepScreenAwake: false,

  vaultUnlocked: false,
  vaultConfigured: false,

  hydrate: () => {
    try {
      const docs = dbRepo.listDocuments(false);
      const vaultDocs = dbRepo.listVaultDocuments();
      const cols = dbRepo.listCollections();
      const prefs = loadPersistedPreferences();
      const vaultFlag = dbRepo.getPreference('vaultConfigured') === '1';
      set({
        initialized: true,
        documents: docs,
        vaultDocuments: vaultDocs,
        collections: cols,
        vaultConfigured: vaultFlag,
        ...prefs,
      });
    } catch {
      Alert.alert('Library unavailable', 'Unable to load saved documents. Reopen the app and check free space.');
      set({initialized: true});
    }
  },

  upsertDocument: doc => {
    dbRepo.upsertDocument(doc);
    set({
      documents: dbRepo.listDocuments(false),
      vaultDocuments: dbRepo.listVaultDocuments(),
    });
  },

  removeDocument: id => {
    dbRepo.deleteDocument(id);
    set({
      documents: dbRepo.listDocuments(false),
      vaultDocuments: dbRepo.listVaultDocuments(),
    });
  },

  toggleFavourite: id => {
    const existing =
      get().documents.find(d => d.id === id) ??
      get().vaultDocuments.find(d => d.id === id);
    if (!existing) {
      return;
    }
    const updated: DocumentRecord = {
      ...existing,
      isFavourite: !existing.isFavourite,
      updatedAt: Date.now(),
    };
    dbRepo.upsertDocument(updated);
    set({
      documents: dbRepo.listDocuments(false),
      vaultDocuments: dbRepo.listVaultDocuments(),
    });
  },

  renameDocument: (id, newName) => {
    const existing =
      get().documents.find(d => d.id === id) ??
      get().vaultDocuments.find(d => d.id === id);
    if (!existing) {
      return;
    }
    const updated: DocumentRecord = {
      ...existing,
      name: newName,
      updatedAt: Date.now(),
    };
    dbRepo.upsertDocument(updated);
    set({
      documents: dbRepo.listDocuments(false),
      vaultDocuments: dbRepo.listVaultDocuments(),
    });
  },

  updateReadingProgress: (id, page, offset, pageCount) => {
    dbRepo.updateReadingProgress(id, page, offset, pageCount);
    set({
      documents: dbRepo.listDocuments(false),
      vaultDocuments: dbRepo.listVaultDocuments(),
    });
  },

  setCategoryFilter: filter => set({activeCategoryFilter: filter}),
  setSearchQuery: query => set({searchQuery: query}),
  setSort: (field, direction) =>
    set(state => ({
      sortField: field,
      sortDirection:
        direction ??
        (state.sortField === field && state.sortDirection === 'desc'
          ? 'asc'
          : 'desc'),
    })),
  setViewMode: mode => set({viewMode: mode}),

  setThemePreference: pref => {
    dbRepo.setPreference('themePreference', pref);
    set({themePreference: pref});
  },
  setHighContrast: enabled => {
    dbRepo.setPreference('highContrast', enabled ? '1' : '0');
    set({highContrast: enabled});
  },
  setReadingTheme: mode => {
    dbRepo.setPreference('readingTheme', mode);
    set({readingTheme: mode});
  },
  setPdfScrollMode: mode => {
    dbRepo.setPreference('pdfScrollMode', mode);
    set({pdfScrollMode: mode});
  },
  setReflowFontSize: size => {
    const clamped = Math.max(12, Math.min(28, size));
    dbRepo.setPreference('reflowFontSize', String(clamped));
    set({reflowFontSize: clamped});
  },
  setKeepScreenAwake: enabled => {
    dbRepo.setPreference('keepScreenAwake', enabled ? '1' : '0');
    set({keepScreenAwake: enabled});
  },

  createCollection: name => {
    const col: CollectionRecord = {
      id: `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      createdAt: Date.now(),
    };
    dbRepo.createCollection(col);
    set({collections: dbRepo.listCollections()});
    return col;
  },

  addDocumentToCollection: (collectionId, documentId) => {
    dbRepo.addDocumentToCollection(collectionId, documentId);
  },

  setVaultUnlocked: unlocked => set({vaultUnlocked: unlocked}),
  setVaultConfigured: configured => {
    dbRepo.setPreference('vaultConfigured', configured ? '1' : '0');
    set({vaultConfigured: configured});
  },
  refreshVaultDocuments: () => {
    set({vaultDocuments: dbRepo.listVaultDocuments()});
  },
}));
