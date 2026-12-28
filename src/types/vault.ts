export type CollectionType = 'stories' | 'poetry' | 'ideas' | 'journal';

export type WorkspaceMode =
  | 'dashboard'
  | 'editor'
  | 'split'
  | 'studio'
  | 'graph'
  | 'security';

export type ThemeMode = 'dark' | 'light';

export type SyncStatus =
  | 'local'
  | 'saving'
  | 'saved'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

export interface CloudUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  lastSyncAt: string | null;
}

export interface DeviceSession {
  id: string;
  deviceLabel: string;
  userAgent: string;
  lastActiveAt: string;
  createdAt: string;
}

export interface ConflictRecord {
  originalDocId: string;
  conflictCopyId: string;
  title: string;
}

export interface DeletedCloudIds {
  documents: string[];
  stories: string[];
  folders: string[];
  attachments?: string[];
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  collection: CollectionType;
  isPrivate: boolean;
  createdAt: string;
}

export interface DocumentProperty {
  key: string;
  value: string;
}

export type ImageDisplaySize =
  | 'small'
  | 'medium'
  | 'large'
  | 'custom'
  | '25'
  | '33'
  | '50'
  | '66'
  | '75'
  | '100';
export type ImageFitMode = 'fit' | 'crop';
export type ImageAlignMode = 'left' | 'center' | 'right';

export type AttachmentMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'audio/webm'
  | 'audio/mp4'
  | 'audio/mpeg'
  | 'audio/ogg'
  | 'audio/wav'
  | 'video/webm'
  | 'video/mp4'
  | 'video/quicktime';

export type AttachmentMediaKind = 'image' | 'audio' | 'video';

export interface VaultAttachment {
  id: string;
  name: string;
  mimeType: AttachmentMimeType;
  width: number;
  height: number;
  sizeBytes: number;
  durationSeconds?: number;
  dataUrl: string;
  mediaBlob?: Blob;
  hasLocalMediaChunks?: boolean;
  mediaChunkCount?: number;
  driveFileId?: string;
  driveFolderId?: string;
  driveSizeBytes?: number;
  driveUploadedAt?: string;
  driveStatus?: 'synced' | 'uploading' | 'pending' | 'quota_full' | 'auth_needed' | 'error' | 'missing_remote';
  driveError?: string;
  thumbnailDataUrl: string;
  noteIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface VaultDocument {
  id: string;
  title: string;
  subtitle: string;
  content: string; // Sanitized rich-text HTML
  collection: CollectionType;
  folderId: string | null;
  tags: string[];
  isPinned: boolean;
  isFavorite: boolean;
  isPrivate: boolean;
  storyProjectId?: string;
  chapterNumber?: number;
  properties: DocumentProperty[];
  wordCount: number;
  charCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlotBeat {
  id: string;
  act: string;
  title: string;
  summary: string;
  status: 'Draft' | 'In Progress' | 'Final';
}

export interface StoryCharacter {
  id: string;
  name: string;
  role: string;
  traits: string;
  bio: string;
  accentTone: string;
  avatarImage?: string;
}

export interface StoryLocation {
  id: string;
  name: string;
  region: string;
  atmosphere: string;
  description: string;
  mapX: number; // 0-100 percentage for interactive story map
  mapY: number; // 0-100 percentage
}

export interface TimelineEvent {
  id: string;
  eraOrDate: string;
  title: string;
  description: string;
  linkedDocId?: string;
}

export interface DialogueEntry {
  id: string;
  speaker: string;
  line: string;
  context: string;
}

export interface WorldRule {
  id: string;
  category: string;
  title: string;
  description: string;
}

export interface StoryProject {
  id: string;
  title: string;
  subtitle: string;
  seriesName: string;
  author: string;
  genre: string;
  synopsis: string;
  coverPalette: 'gold' | 'crimson' | 'emerald' | 'slate';
  coverImage?: string;
  plotBeats: PlotBeat[];
  characters: StoryCharacter[];
  locations: StoryLocation[];
  timelineEvents: TimelineEvent[];
  dialogues: DialogueEntry[];
  worldRules: WorldRule[];
  updatedAt: string;
}

export interface WritingStats {
  streakDays: number;
  lastWriteDate: string;
  dailyWords: Record<string, number>;
}

export interface EditorPreferences {
  fontSize: number; // 15 - 22
  lineHeight: number; // 1.5 - 2.1
  editorFont: 'sans' | 'serif';
  autoLockMinutes: number; // 0 = off, 1, 5, 15, 30
}

export interface VaultData {
  version: number;
  documents: VaultDocument[];
  folders: Folder[];
  stories: StoryProject[];
  stats: WritingStats;
  preferences: EditorPreferences;
}

export interface EncryptedBlob {
  iv: string; // base64
  ciphertext: string; // base64
}

export interface VaultSecurityMeta {
  encryptionEnabled: boolean;
  masterSalt: string;
  wrappedDekByMaster: EncryptedBlob;
  pinEnabled: boolean;
  pinSalt?: string;
  wrappedDekByPin?: EncryptedBlob;
  autoLockMinutes: number;
  failedAttempts: number;
  lockoutUntil: number | null;
}
