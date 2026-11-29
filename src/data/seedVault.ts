import type { VaultData } from '../types/vault';

const nowIso = new Date().toISOString();

export const DEFAULT_SEED_FOLDER_IDS = new Set([
  'folder-amar-golpo',
  'folder-uponnash-choloman',
  'folder-prokash-ready',
  'folder-osomapto',
]);

export const INITIAL_VAULT_DATA: VaultData = {
  version: 2,
  folders: [
    {
      id: 'folder-amar-golpo',
      name: 'আমার গল্প',
      parentId: null,
      collection: 'stories',
      isPrivate: false,
      createdAt: nowIso,
    },
    {
      id: 'folder-uponnash-choloman',
      name: 'উপন্যাস — চলমান',
      parentId: 'folder-amar-golpo',
      collection: 'stories',
      isPrivate: false,
      createdAt: nowIso,
    },
    {
      id: 'folder-prokash-ready',
      name: 'প্রকাশের জন্য প্রস্তুত',
      parentId: null,
      collection: 'stories',
      isPrivate: false,
      createdAt: nowIso,
    },
    {
      id: 'folder-osomapto',
      name: 'অসমাপ্ত লেখা',
      parentId: null,
      collection: 'ideas',
      isPrivate: false,
      createdAt: nowIso,
    },
  ],
  stories: [],
  documents: [],
  stats: {
    streakDays: 0,
    lastWriteDate: '',
    dailyWords: {},
  },
  preferences: {
    fontSize: 17,
    lineHeight: 1.75,
    editorFont: 'sans',
    autoLockMinutes: 15,
  },
};
