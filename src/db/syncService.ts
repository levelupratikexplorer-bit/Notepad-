import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type {
  CollectionType,
  DeletedCloudIds,
  EditorPreferences,
  Folder,
  StoryProject,
  VaultData,
  VaultDocument,
  WritingStats,
} from '../types/vault.ts';
import { db } from './index.ts';
import {
  documents,
  folders,
  stories,
  userSessions,
  userSettings,
  users,
} from './schema.ts';

export interface CloudSyncPayload {
  upsertFolders?: Folder[];
  deletedFolderIds?: string[];
  upsertStories?: StoryProject[];
  deletedStoryIds?: string[];
  upsertDocuments?: Array<VaultDocument & { baseUpdatedAt?: string }>;
  deletedDocumentIds?: string[];
  preferences?: EditorPreferences;
  stats?: WritingStats;
  theme?: 'dark' | 'light';
}

export interface ConflictRecord {
  originalDocId: string;
  conflictCopyId: string;
  title: string;
}

const DEFAULT_PREFS: EditorPreferences = {
  fontSize: 17,
  lineHeight: 1.75,
  editorFont: 'sans',
  autoLockMinutes: 15,
};

const DEFAULT_STATS: WritingStats = {
  streakDays: 0,
  lastWriteDate: '',
  dailyWords: {},
};

export async function pullVaultData(uid: string): Promise<{
  vault: VaultData;
  theme: 'dark' | 'light';
  lastSyncAt: string;
  deletedIds: DeletedCloudIds;
}> {
  try {
    const [
      folderRows,
      storyRows,
      docRows,
      deletedFolderRows,
      deletedStoryRows,
      deletedDocRows,
      settingsRows,
      userRows,
    ] = await Promise.all([
      db
        .select()
        .from(folders)
        .where(and(eq(folders.userUid, uid), isNull(folders.deletedAt))),
      db
        .select()
        .from(stories)
        .where(and(eq(stories.userUid, uid), isNull(stories.deletedAt))),
      db
        .select()
        .from(documents)
        .where(and(eq(documents.userUid, uid), isNull(documents.deletedAt)))
        .orderBy(desc(documents.updatedAt)),
      db
        .select({ clientId: folders.clientId })
        .from(folders)
        .where(and(eq(folders.userUid, uid), isNotNull(folders.deletedAt))),
      db
        .select({ clientId: stories.clientId })
        .from(stories)
        .where(and(eq(stories.userUid, uid), isNotNull(stories.deletedAt))),
      db
        .select({ clientId: documents.clientId })
        .from(documents)
        .where(and(eq(documents.userUid, uid), isNotNull(documents.deletedAt))),
      db.select().from(userSettings).where(eq(userSettings.userUid, uid)).limit(1),
      db.select().from(users).where(eq(users.uid, uid)).limit(1),
    ]);

    const mappedFolders: Folder[] = folderRows.map((f) => ({
      id: f.clientId,
      name: f.name,
      parentId: f.parentId || null,
      collection: (f.collection as CollectionType) || 'stories',
      isPrivate: f.isPrivate,
      createdAt: f.createdAt.toISOString(),
    }));

    const mappedStories: StoryProject[] = storyRows.map((s) => ({
      id: s.clientId,
      title: s.title,
      subtitle: s.subtitle,
      seriesName: s.seriesName,
      author: s.author,
      genre: s.genre,
      synopsis: s.synopsis,
      coverPalette: (s.coverPalette as StoryProject['coverPalette']) || 'emerald',
      coverImage: s.coverImage || undefined,
      plotBeats: s.plotBeats || [],
      characters: s.characters || [],
      locations: s.locations || [],
      timelineEvents: s.timelineEvents || [],
      dialogues: s.dialogues || [],
      worldRules: s.worldRules || [],
      updatedAt: s.updatedAt.toISOString(),
    }));

    const mappedDocs: VaultDocument[] = docRows.map((d) => ({
      id: d.clientId,
      title: d.title,
      subtitle: d.subtitle,
      content: d.content,
      collection: (d.collection as CollectionType) || 'stories',
      folderId: d.folderId || null,
      storyProjectId: d.storyProjectId || undefined,
      chapterNumber: d.chapterNumber ?? undefined,
      tags: d.tags || [],
      isPinned: d.isPinned,
      isFavorite: d.isFavorite,
      isPrivate: d.isPrivate,
      properties: d.properties || [],
      wordCount: d.wordCount,
      charCount: d.charCount,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    }));

    const settings = settingsRows[0];
    const theme: 'dark' | 'light' = settings?.theme === 'light' ? 'light' : 'dark';

    const vault: VaultData = {
      version: 2,
      folders: mappedFolders,
      stories: mappedStories,
      documents: mappedDocs,
      preferences: settings?.preferences || DEFAULT_PREFS,
      stats: settings?.stats || DEFAULT_STATS,
    };

    const lastSyncAt =
      userRows[0]?.lastSyncAt?.toISOString() || new Date().toISOString();

    const deletedIds: DeletedCloudIds = {
      folders: deletedFolderRows.map((r) => r.clientId),
      stories: deletedStoryRows.map((r) => r.clientId),
      documents: deletedDocRows.map((r) => r.clientId),
    };

    return { vault, theme, lastSyncAt, deletedIds };
  } catch (error) {
    console.error('Database query failed in pullVaultData:', error);
    throw new Error('Failed to load cloud vault.', { cause: error });
  }
}

export async function syncVaultChanges(
  uid: string,
  payload: CloudSyncPayload
): Promise<{
  vault: VaultData;
  theme: 'dark' | 'light';
  lastSyncAt: string;
  deletedIds: DeletedCloudIds;
  conflicts: ConflictRecord[];
}> {
  const conflicts: ConflictRecord[] = [];

  try {
    // 1. Upsert folders
    if (payload.upsertFolders?.length) {
      for (const f of payload.upsertFolders) {
        await db
          .insert(folders)
          .values({
            userUid: uid,
            clientId: f.id,
            name: f.name,
            parentId: f.parentId || null,
            collection: f.collection,
            isPrivate: f.isPrivate,
            deletedAt: null,
            createdAt: f.createdAt ? new Date(f.createdAt) : new Date(),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [folders.userUid, folders.clientId],
            set: {
              name: f.name,
              parentId: f.parentId || null,
              collection: f.collection,
              isPrivate: f.isPrivate,
              deletedAt: null,
              updatedAt: new Date(),
            },
          });
      }
    }

    // 2. Soft-delete folders
    if (payload.deletedFolderIds?.length) {
      for (const fid of payload.deletedFolderIds) {
        await db
          .update(folders)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(folders.userUid, uid), eq(folders.clientId, fid)));
      }
    }

    // 3. Upsert stories
    if (payload.upsertStories?.length) {
      for (const s of payload.upsertStories) {
        const incomingUpdated = s.updatedAt ? new Date(s.updatedAt) : new Date();
        await db
          .insert(stories)
          .values({
            userUid: uid,
            clientId: s.id,
            title: s.title,
            subtitle: s.subtitle || '',
            seriesName: s.seriesName || '',
            author: s.author || '',
            genre: s.genre || '',
            synopsis: s.synopsis || '',
            coverPalette: s.coverPalette || 'emerald',
            coverImage: s.coverImage || null,
            plotBeats: s.plotBeats || [],
            characters: s.characters || [],
            locations: s.locations || [],
            timelineEvents: s.timelineEvents || [],
            dialogues: s.dialogues || [],
            worldRules: s.worldRules || [],
            deletedAt: null,
            updatedAt: incomingUpdated,
          })
          .onConflictDoUpdate({
            target: [stories.userUid, stories.clientId],
            set: {
              title: s.title,
              subtitle: s.subtitle || '',
              seriesName: s.seriesName || '',
              author: s.author || '',
              genre: s.genre || '',
              synopsis: s.synopsis || '',
              coverPalette: s.coverPalette || 'emerald',
              coverImage: s.coverImage || null,
              plotBeats: s.plotBeats || [],
              characters: s.characters || [],
              locations: s.locations || [],
              timelineEvents: s.timelineEvents || [],
              dialogues: s.dialogues || [],
              worldRules: s.worldRules || [],
              deletedAt: null,
              updatedAt: incomingUpdated,
            },
          });
      }
    }

    // 4. Soft-delete stories
    if (payload.deletedStoryIds?.length) {
      for (const sid of payload.deletedStoryIds) {
        await db
          .update(stories)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(stories.userUid, uid), eq(stories.clientId, sid)));
      }
    }

    // 5. Upsert documents with conflict-preserving copy protection
    if (payload.upsertDocuments?.length) {
      for (const d of payload.upsertDocuments) {
        const existingRows = await db
          .select()
          .from(documents)
          .where(and(eq(documents.userUid, uid), eq(documents.clientId, d.id)))
          .limit(1);

        const existing = existingRows[0];
        const incomingUpdated = d.updatedAt ? new Date(d.updatedAt) : new Date();

        if (existing && !existing.deletedAt && d.baseUpdatedAt) {
          const baseTime = new Date(d.baseUpdatedAt).getTime();
          const serverTime = existing.updatedAt.getTime();
          const contentDiverged =
            existing.content !== d.content || existing.title !== d.title;

          if (serverTime > baseTime + 1500 && contentDiverged) {
            // Preserve the server's concurrent version as a conflict copy so nothing is lost
            const conflictId = `${d.id}-conflict-${Date.now()}`;
            await db.insert(documents).values({
              userUid: uid,
              clientId: conflictId,
              title: `${existing.title || 'Untitled'} (Conflict Copy)`,
              subtitle: existing.subtitle,
              content: existing.content,
              collection: existing.collection,
              folderId: existing.folderId,
              storyProjectId: existing.storyProjectId,
              chapterNumber: existing.chapterNumber,
              tags: existing.tags,
              isPinned: existing.isPinned,
              isFavorite: existing.isFavorite,
              isPrivate: existing.isPrivate,
              properties: existing.properties,
              wordCount: existing.wordCount,
              charCount: existing.charCount,
              createdAt: existing.createdAt,
              updatedAt: new Date(),
            });
            conflicts.push({
              originalDocId: d.id,
              conflictCopyId: conflictId,
              title: existing.title,
            });
          }
        }

        await db
          .insert(documents)
          .values({
            userUid: uid,
            clientId: d.id,
            title: d.title || 'Untitled Manuscript',
            subtitle: d.subtitle || '',
            content: d.content || '<p></p>',
            collection: d.collection || 'stories',
            folderId: d.folderId || null,
            storyProjectId: d.storyProjectId || null,
            chapterNumber: d.chapterNumber ?? null,
            tags: d.tags || [],
            isPinned: Boolean(d.isPinned),
            isFavorite: Boolean(d.isFavorite),
            isPrivate: Boolean(d.isPrivate),
            properties: d.properties || [],
            wordCount: d.wordCount || 0,
            charCount: d.charCount || 0,
            deletedAt: null,
            createdAt: d.createdAt ? new Date(d.createdAt) : new Date(),
            updatedAt: incomingUpdated,
          })
          .onConflictDoUpdate({
            target: [documents.userUid, documents.clientId],
            set: {
              title: d.title || 'Untitled Manuscript',
              subtitle: d.subtitle || '',
              content: d.content || '<p></p>',
              collection: d.collection || 'stories',
              folderId: d.folderId || null,
              storyProjectId: d.storyProjectId || null,
              chapterNumber: d.chapterNumber ?? null,
              tags: d.tags || [],
              isPinned: Boolean(d.isPinned),
              isFavorite: Boolean(d.isFavorite),
              isPrivate: Boolean(d.isPrivate),
              properties: d.properties || [],
              wordCount: d.wordCount || 0,
              charCount: d.charCount || 0,
              deletedAt: null,
              updatedAt: incomingUpdated,
            },
          });
      }
    }

    // 6. Soft-delete documents
    if (payload.deletedDocumentIds?.length) {
      for (const docId of payload.deletedDocumentIds) {
        await db
          .update(documents)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(documents.userUid, uid), eq(documents.clientId, docId)));
      }
    }

    // 7. Upsert user settings & theme
    if (payload.preferences || payload.stats || payload.theme) {
      const existingSettings = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userUid, uid))
        .limit(1);

      const cur = existingSettings[0];
      const nextPrefs = payload.preferences || cur?.preferences || DEFAULT_PREFS;
      const nextStats = payload.stats || cur?.stats || DEFAULT_STATS;
      const nextTheme = payload.theme || cur?.theme || 'dark';

      await db
        .insert(userSettings)
        .values({
          userUid: uid,
          preferences: nextPrefs,
          stats: nextStats,
          theme: nextTheme,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userSettings.userUid,
          set: {
            preferences: nextPrefs,
            stats: nextStats,
            theme: nextTheme,
            updatedAt: new Date(),
          },
        });
    }

    const syncTimestamp = new Date();
    await db
      .update(users)
      .set({ lastSyncAt: syncTimestamp, updatedAt: syncTimestamp })
      .where(eq(users.uid, uid));

    const latest = await pullVaultData(uid);
    return {
      ...latest,
      conflicts,
    };
  } catch (error) {
    console.error('Database sync failed in syncVaultChanges:', error);
    throw new Error('Cloud synchronization failed.', { cause: error });
  }
}

/**
 * Safely migrates local device vault data into the user's cloud account
 * without overwriting existing cloud data or creating duplicates.
 */
export async function migrateLocalVault(
  uid: string,
  localVault: VaultData,
  localTheme?: 'dark' | 'light'
): Promise<{
  migratedFolders: number;
  migratedStories: number;
  migratedDocuments: number;
  skippedDuplicates: number;
  vault: VaultData;
  theme: 'dark' | 'light';
  lastSyncAt: string;
}> {
  try {
    const existing = await pullVaultData(uid);
    const existingFolderIds = new Set(existing.vault.folders.map((f) => f.id));
    const existingFolderNames = new Set(
      existing.vault.folders.map((f) => `${f.collection}:${f.name.trim().toLowerCase()}`)
    );
    const existingStoryIds = new Set(existing.vault.stories.map((s) => s.id));
    const existingStoryTitles = new Set(
      existing.vault.stories.map((s) => s.title.trim().toLowerCase())
    );
    const existingDocIds = new Set(existing.vault.documents.map((d) => d.id));
    const existingDocFingerprints = new Set(
      existing.vault.documents.map(
        (d) => `${d.collection}:${d.title.trim().toLowerCase()}:${d.wordCount}`
      )
    );

    const foldersToInsert: Folder[] = [];
    const storiesToInsert: StoryProject[] = [];
    const docsToInsert: VaultDocument[] = [];
    let skippedDuplicates = 0;

    for (const f of localVault.folders) {
      const key = `${f.collection}:${f.name.trim().toLowerCase()}`;
      if (existingFolderIds.has(f.id) || existingFolderNames.has(key)) {
        skippedDuplicates++;
        continue;
      }
      foldersToInsert.push(f);
    }

    for (const s of localVault.stories) {
      const key = s.title.trim().toLowerCase();
      if (existingStoryIds.has(s.id) || existingStoryTitles.has(key)) {
        skippedDuplicates++;
        continue;
      }
      storiesToInsert.push(s);
    }

    for (const d of localVault.documents) {
      const fp = `${d.collection}:${d.title.trim().toLowerCase()}:${d.wordCount}`;
      if (existingDocIds.has(d.id) || existingDocFingerprints.has(fp)) {
        skippedDuplicates++;
        continue;
      }
      docsToInsert.push(d);
    }

    // Merge stats cleanly without losing existing cloud streak or word counts
    const mergedDailyWords: Record<string, number> = {
      ...localVault.stats.dailyWords,
    };
    for (const [day, count] of Object.entries(existing.vault.stats.dailyWords)) {
      mergedDailyWords[day] = Math.max(mergedDailyWords[day] || 0, count);
    }
    const mergedStats: WritingStats = {
      streakDays: Math.max(existing.vault.stats.streakDays, localVault.stats.streakDays),
      lastWriteDate:
        existing.vault.stats.lastWriteDate >= localVault.stats.lastWriteDate
          ? existing.vault.stats.lastWriteDate
          : localVault.stats.lastWriteDate,
      dailyWords: mergedDailyWords,
    };

    const existingSettingsRow = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userUid, uid))
      .limit(1);

    const syncRes = await syncVaultChanges(uid, {
      upsertFolders: foldersToInsert,
      upsertStories: storiesToInsert,
      upsertDocuments: docsToInsert,
      preferences: existingSettingsRow[0]?.preferences || localVault.preferences,
      stats: mergedStats,
      theme: existingSettingsRow[0]?.theme
        ? (existingSettingsRow[0].theme as 'dark' | 'light')
        : localTheme || 'dark',
    });

    return {
      migratedFolders: foldersToInsert.length,
      migratedStories: storiesToInsert.length,
      migratedDocuments: docsToInsert.length,
      skippedDuplicates,
      vault: syncRes.vault,
      theme: syncRes.theme,
      lastSyncAt: syncRes.lastSyncAt,
    };
  } catch (error) {
    console.error('Local vault migration failed:', error);
    throw new Error('Failed to migrate local data to cloud.', { cause: error });
  }
}

export async function recordDeviceSession(
  uid: string,
  sessionId: string,
  deviceLabel: string,
  userAgent: string
) {
  try {
    await db
      .insert(userSessions)
      .values({
        id: sessionId,
        userUid: uid,
        deviceLabel,
        userAgent,
        lastActiveAt: new Date(),
        revokedAt: null,
      })
      .onConflictDoUpdate({
        target: userSessions.id,
        set: {
          deviceLabel,
          userAgent,
          lastActiveAt: new Date(),
          revokedAt: null,
        },
      });
  } catch (error) {
    console.error('Failed to record device session:', error);
    throw new Error('Failed to update session list.', { cause: error });
  }
}

export async function listUserSessions(uid: string) {
  try {
    const rows = await db
      .select()
      .from(userSessions)
      .where(and(eq(userSessions.userUid, uid), isNull(userSessions.revokedAt)))
      .orderBy(desc(userSessions.lastActiveAt));

    return rows.map((r) => ({
      id: r.id,
      deviceLabel: r.deviceLabel,
      userAgent: r.userAgent,
      lastActiveAt: r.lastActiveAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to list user sessions:', error);
    throw new Error('Failed to load active sessions.', { cause: error });
  }
}

export async function revokeUserSession(uid: string, sessionId: string) {
  try {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userUid, uid), eq(userSessions.id, sessionId)));
  } catch (error) {
    console.error('Failed to revoke session:', error);
    throw new Error('Failed to revoke session.', { cause: error });
  }
}
