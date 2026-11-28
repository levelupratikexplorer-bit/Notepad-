import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  DialogueEntry,
  DocumentProperty,
  EditorPreferences,
  PlotBeat,
  StoryCharacter,
  StoryLocation,
  TimelineEvent,
  WorldRule,
  WritingStats,
} from '../types/vault.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  lastSyncAt: timestamp('last_sync_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const folders = pgTable(
  'folders',
  {
    rowId: serial('row_id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    name: text('name').notNull(),
    parentId: text('parent_id'),
    collection: text('collection').notNull().default('stories'),
    isPrivate: boolean('is_private').notNull().default(false),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('folders_user_client_idx').on(table.userUid, table.clientId)]
);

export const stories = pgTable(
  'stories',
  {
    rowId: serial('row_id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle').notNull().default(''),
    seriesName: text('series_name').notNull().default(''),
    author: text('author').notNull().default(''),
    genre: text('genre').notNull().default(''),
    synopsis: text('synopsis').notNull().default(''),
    coverPalette: text('cover_palette').notNull().default('emerald'),
    coverImage: text('cover_image'),
    plotBeats: jsonb('plot_beats').$type<PlotBeat[]>().notNull().default([]),
    characters: jsonb('characters').$type<StoryCharacter[]>().notNull().default([]),
    locations: jsonb('locations').$type<StoryLocation[]>().notNull().default([]),
    timelineEvents: jsonb('timeline_events').$type<TimelineEvent[]>().notNull().default([]),
    dialogues: jsonb('dialogues').$type<DialogueEntry[]>().notNull().default([]),
    worldRules: jsonb('world_rules').$type<WorldRule[]>().notNull().default([]),
    deletedAt: timestamp('deleted_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('stories_user_client_idx').on(table.userUid, table.clientId)]
);

export const documents = pgTable(
  'documents',
  {
    rowId: serial('row_id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    title: text('title').notNull().default('Untitled Manuscript'),
    subtitle: text('subtitle').notNull().default(''),
    content: text('content').notNull().default('<p></p>'),
    collection: text('collection').notNull().default('stories'),
    folderId: text('folder_id'),
    storyProjectId: text('story_project_id'),
    chapterNumber: integer('chapter_number'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    isPinned: boolean('is_pinned').notNull().default(false),
    isFavorite: boolean('is_favorite').notNull().default(false),
    isPrivate: boolean('is_private').notNull().default(false),
    properties: jsonb('properties').$type<DocumentProperty[]>().notNull().default([]),
    wordCount: integer('word_count').notNull().default(0),
    charCount: integer('char_count').notNull().default(0),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('documents_user_client_idx').on(table.userUid, table.clientId)]
);

export const userSettings = pgTable('user_settings', {
  userUid: text('user_uid')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  preferences: jsonb('preferences').$type<EditorPreferences>().notNull(),
  stats: jsonb('stats').$type<WritingStats>().notNull(),
  theme: text('theme').notNull().default('dark'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSessions = pgTable('user_sessions', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  deviceLabel: text('device_label').notNull(),
  userAgent: text('user_agent').notNull(),
  lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
