import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  FilePlus2,
  Lock,
  Menu,
  Search,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { DashboardView } from './components/DashboardView';
import { GraphView } from './components/GraphView';
import { PrintSheet } from './components/PrintSheet';
import { QuickIdeaModal } from './components/QuickIdeaModal';
import { RichTextEditorPane } from './components/RichTextEditorPane';
import { SecurityBackupView } from './components/SecurityBackupView';
import { Sidebar } from './components/Sidebar';
import { StoryStudioView } from './components/StoryStudioView';
import { VaultLockScreen } from './components/VaultLockScreen';
import { INITIAL_VAULT_DATA } from './data/seedVault';
import type {
  CollectionType,
  EditorPreferences,
  Folder,
  StoryProject,
  VaultData,
  VaultDocument,
  VaultSecurityMeta,
  WorkspaceMode,
} from './types/vault';
import {
  changeMasterPasswordWithDek,
  disableVaultEncryption,
  enableVaultEncryption,
  loadPlainVault,
  loadSecurityMeta,
  saveEncryptedVault,
  savePlainVault,
  saveSecurityMeta,
  unlockVaultWithCredential,
  updatePinWithDek,
} from './utils/storageManager';
import { getTodayKey } from './utils/textMetrics';

export default function App() {
  const [securityMeta, setSecurityMeta] = useState<VaultSecurityMeta | null>(() =>
    loadSecurityMeta()
  );
  const [dek, setDek] = useState<CryptoKey | null>(null);
  // Require password setup on initial launch if not yet protected, or unlock screen if encrypted
  const [isLocked, setIsLocked] = useState<boolean>(true);

  const [vaultData, setVaultData] = useState<VaultData>(() => {
    const meta = loadSecurityMeta();
    if (meta?.encryptionEnabled) {
      return INITIAL_VAULT_DATA;
    }
    return loadPlainVault() || INITIAL_VAULT_DATA;
  });

  const [workspace, setWorkspace] = useState<WorkspaceMode>('dashboard');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [showPrivateFolders, setShowPrivateFolders] = useState(false);

  const [activeCollectionFilter, setActiveCollectionFilter] = useState<
    CollectionType | 'all'
  >('all');
  const [activeFolderFilter, setActiveFolderFilter] = useState<string | null>(null);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);

  const [primaryDocId, setPrimaryDocId] = useState<string>('');
  const [secondaryDocId, setSecondaryDocId] = useState<string>('');
  const [activeStoryId, setActiveStoryId] = useState<string>('');

  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isQuickIdeaOpen, setIsQuickIdeaOpen] = useState(false);
  const [printDoc, setPrintDoc] = useState<VaultDocument | null>(null);

  // Persist vault changes (encrypted or plaintext)
  useEffect(() => {
    if (isLocked) return;
    if (securityMeta?.encryptionEnabled && dek) {
      saveEncryptedVault(dek, vaultData).catch(console.error);
    } else if (!securityMeta?.encryptionEnabled) {
      savePlainVault(vaultData);
    }
  }, [vaultData, isLocked, securityMeta, dek]);

  const lockVault = useCallback(() => {
    if (!securityMeta?.encryptionEnabled) {
      setWorkspace('security');
      return;
    }
    setDek(null);
    setIsLocked(true);
    setIsFocusMode(false);
  }, [securityMeta]);

  // Inactivity Auto-Lock timer
  useEffect(() => {
    if (isLocked || !securityMeta?.encryptionEnabled) return;
    const mins = vaultData.preferences.autoLockMinutes;
    if (!mins || mins <= 0) return;

    let timerId = window.setTimeout(lockVault, mins * 60 * 1000);
    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(lockVault, mins * 60 * 1000);
    };

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer));
    return () => {
      window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [isLocked, securityMeta, vaultData.preferences.autoLockMinutes, lockVault]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+Shift+I, Esc)
  useEffect(() => {
    if (isLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setIsQuickIdeaOpen((prev) => !prev);
      } else if (e.key === 'Escape' && isFocusMode) {
        setIsFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, isFocusMode]);

  const handleInitialPasswordSetup = async (masterPassword: string, pin?: string) => {
    const res = await enableVaultEncryption(
      vaultData,
      masterPassword,
      pin,
      vaultData.preferences.autoLockMinutes
    );
    setDek(res.dek);
    setSecurityMeta(res.meta);
    setIsLocked(false);
  };

  const handleUnlock = async (credential: string, mode: 'master' | 'pin') => {
    try {
      const result = await unlockVaultWithCredential(credential, mode);
      setDek(result.dek);
      setVaultData(result.data);
      setSecurityMeta(result.meta);
      setIsLocked(false);
      if (result.data.documents[0]) setPrimaryDocId(result.data.documents[0].id);
      if (result.data.documents[1]) setSecondaryDocId(result.data.documents[1].id);
      if (result.data.stories[0]) setActiveStoryId(result.data.stories[0].id);
    } catch (err) {
      setSecurityMeta(loadSecurityMeta());
      throw err;
    }
  };

  const handleRestoreBackup = async (restoredData: VaultData) => {
    if (securityMeta?.encryptionEnabled && dek) {
      await saveEncryptedVault(dek, restoredData);
    } else if (securityMeta?.encryptionEnabled && !dek) {
      await disableVaultEncryption(restoredData);
      setSecurityMeta(null);
    } else {
      savePlainVault(restoredData);
    }
    setVaultData(restoredData);
    setIsLocked(false);
    if (restoredData.documents[0]) setPrimaryDocId(restoredData.documents[0].id);
    if (restoredData.stories[0]) setActiveStoryId(restoredData.stories[0].id);
    setWorkspace('dashboard');
  };

  const handleUpdateDocument = useCallback(
    (docId: string, patch: Partial<VaultDocument>) => {
      setVaultData((prev) => {
        const existing = prev.documents.find((d) => d.id === docId);
        const wordDelta =
          existing && typeof patch.wordCount === 'number'
            ? Math.max(0, patch.wordCount - existing.wordCount)
            : 0;

        const today = getTodayKey();
        let nextStats = prev.stats;
        if (wordDelta > 0) {
          const isNewDay = prev.stats.lastWriteDate !== today;
          const prevDayDate = prev.stats.lastWriteDate
            ? new Date(prev.stats.lastWriteDate)
            : null;
          const todayDate = new Date(today);
          const dayDiff = prevDayDate
            ? Math.round((todayDate.getTime() - prevDayDate.getTime()) / 86400000)
            : 0;
          const nextStreak = isNewDay
            ? dayDiff === 1
              ? prev.stats.streakDays + 1
              : 1
            : Math.max(1, prev.stats.streakDays);
          nextStats = {
            streakDays: nextStreak,
            lastWriteDate: today,
            dailyWords: {
              ...prev.stats.dailyWords,
              [today]: (prev.stats.dailyWords[today] || 0) + wordDelta,
            },
          };
        }

        return {
          ...prev,
          stats: nextStats,
          documents: prev.documents.map((d) =>
            d.id === docId
              ? { ...d, ...patch, updatedAt: new Date().toISOString() }
              : d
          ),
        };
      });
    },
    []
  );

  const handleCreateDocument = (
    collection: CollectionType = 'stories',
    folderId: string | null = null,
    storyProjectId?: string
  ) => {
    const id = `doc-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const isPrivateFolder = folderId
      ? Boolean(vaultData.folders.find((f) => f.id === folderId)?.isPrivate)
      : false;

    const existingChapters = storyProjectId
      ? vaultData.documents.filter((d) => d.storyProjectId === storyProjectId).length
      : 0;

    const newDoc: VaultDocument = {
      id,
      title: storyProjectId ? `Chapter ${existingChapters + 1}` : 'Untitled Manuscript',
      subtitle: '',
      content: '<p></p>',
      collection,
      folderId,
      storyProjectId,
      chapterNumber: storyProjectId ? existingChapters + 1 : undefined,
      tags: [],
      isPinned: false,
      isFavorite: false,
      isPrivate: isPrivateFolder,
      properties: [],
      wordCount: 0,
      charCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setVaultData((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));
    setPrimaryDocId(id);
    setWorkspace('editor');
  };

  const handleDeleteDocument = (docId: string) => {
    setVaultData((prev) => {
      const remaining = prev.documents.filter((d) => d.id !== docId);
      if (primaryDocId === docId) setPrimaryDocId(remaining[0]?.id || '');
      if (secondaryDocId === docId) setSecondaryDocId(remaining[0]?.id || '');
      return { ...prev, documents: remaining };
    });
  };

  const handleCreateFolder = (payload: {
    name: string;
    parentId: string | null;
    collection: CollectionType;
    isPrivate: boolean;
  }) => {
    const folder: Folder = {
      id: `folder-${Date.now()}`,
      name: payload.name,
      parentId: payload.parentId,
      collection: payload.collection,
      isPrivate: payload.isPrivate,
      createdAt: new Date().toISOString(),
    };
    setVaultData((prev) => ({
      ...prev,
      folders: [...prev.folders, folder],
    }));
    if (payload.isPrivate) setShowPrivateFolders(true);
  };

  const handleCreateStory = (payload: {
    title: string;
    subtitle: string;
    seriesName: string;
    genre: string;
    author: string;
  }) => {
    const id = `story-${Date.now()}`;
    const newStory: StoryProject = {
      id,
      title: payload.title,
      subtitle: payload.subtitle,
      seriesName: payload.seriesName,
      author: payload.author,
      genre: payload.genre,
      synopsis: '',
      coverPalette: 'emerald',
      plotBeats: [],
      characters: [],
      locations: [],
      timelineEvents: [],
      dialogues: [],
      worldRules: [],
      updatedAt: new Date().toISOString(),
    };
    setVaultData((prev) => ({
      ...prev,
      stories: [newStory, ...prev.stories],
    }));
    setActiveStoryId(id);
    setWorkspace('studio');
  };

  const handleUpdateStory = (storyId: string, patch: Partial<StoryProject>) => {
    setVaultData((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === storyId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
      ),
    }));
  };

  const handleSaveQuickIdea = (payload: {
    title: string;
    content: string;
    tags: string[];
    attachStoryId?: string;
    convertToStory?: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    let targetStoryId = payload.attachStoryId;

    if (payload.convertToStory) {
      const storyId = `story-${Date.now()}`;
      const newStory: StoryProject = {
        id: storyId,
        title: payload.title,
        subtitle: 'Converted from Quick Idea',
        seriesName: 'New Story',
        author: 'Author',
        genre: 'Fiction',
        synopsis: payload.content.replace(/<[^>]+>/g, ' ').trim(),
        coverPalette: 'emerald',
        plotBeats: [],
        characters: [],
        locations: [],
        timelineEvents: [],
        dialogues: [],
        worldRules: [],
        updatedAt: nowIso,
      };
      setVaultData((prev) => ({
        ...prev,
        stories: [newStory, ...prev.stories],
      }));
      targetStoryId = storyId;
      setActiveStoryId(storyId);
    }

    const docId = `doc-${Date.now()}`;
    const newDoc: VaultDocument = {
      id: docId,
      title: payload.title,
      subtitle: payload.convertToStory ? 'Chapter 1 Draft' : 'Quick Idea Spark',
      content: payload.content,
      collection: payload.convertToStory ? 'stories' : 'ideas',
      folderId: null,
      storyProjectId: targetStoryId,
      tags: payload.tags,
      isPinned: false,
      isFavorite: false,
      isPrivate: false,
      properties: [],
      wordCount: payload.content.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length,
      charCount: payload.content.replace(/<[^>]+>/g, '').length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setVaultData((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));

    if (payload.convertToStory) {
      setWorkspace('studio');
    } else {
      setPrimaryDocId(docId);
      setWorkspace('editor');
    }
  };

  const handleOpenDocument = (docId: string, split = false) => {
    if (split) {
      if (primaryDocId && primaryDocId !== docId) {
        setSecondaryDocId(docId);
      } else {
        setPrimaryDocId(docId);
      }
      setWorkspace('split');
    } else {
      setPrimaryDocId(docId);
      setWorkspace('editor');
    }
  };

  const handlePrintDocument = (doc: VaultDocument) => {
    setPrintDoc(doc);
    setTimeout(() => {
      window.print();
    }, 100);
  };

  const primaryDoc = useMemo(
    () =>
      vaultData.documents.find((d) => d.id === primaryDocId) ||
      vaultData.documents[0] ||
      null,
    [vaultData.documents, primaryDocId]
  );

  const secondaryDoc = useMemo(
    () =>
      vaultData.documents.find((d) => d.id === secondaryDocId) ||
      vaultData.documents[1] ||
      vaultData.documents[0] ||
      null,
    [vaultData.documents, secondaryDocId]
  );

  if (isLocked) {
    return (
      <VaultLockScreen
        meta={securityMeta}
        onSetupPassword={handleInitialPasswordSetup}
        onUnlock={handleUnlock}
        onRestoreBackup={handleRestoreBackup}
      />
    );
  }

  const workspaceLabel: Record<WorkspaceMode, string> = {
    dashboard: 'Library & Dashboard',
    editor: primaryDoc?.title || 'Manuscript Editor',
    split: 'Multi-Pane Split Editor',
    studio: 'Story Studio',
    graph: 'Knowledge Graph',
    security: 'Password Protection & Backup',
  };

  return (
    <>
      <div className="no-print h-screen w-screen overflow-hidden bg-[#0F1412] text-[#EEF3F0] flex">
        {!isFocusMode && (
          <Sidebar
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed((p) => !p)}
            workspace={workspace}
            onChangeWorkspace={(mode) => setWorkspace(mode)}
            documents={vaultData.documents}
            folders={vaultData.folders}
            activeCollectionFilter={activeCollectionFilter}
            activeFolderFilter={activeFolderFilter}
            activeTagFilter={activeTagFilter}
            showPrivateFolders={showPrivateFolders}
            encryptionEnabled={Boolean(securityMeta?.encryptionEnabled)}
            onSelectCollection={(col) => {
              setActiveCollectionFilter(col);
              setActiveFolderFilter(null);
              setActiveTagFilter(null);
            }}
            onSelectFolder={(folderId) => {
              setActiveFolderFilter(folderId);
              setActiveCollectionFilter('all');
              setActiveTagFilter(null);
            }}
            onSelectTag={(tag) => {
              setActiveTagFilter(tag);
              setActiveFolderFilter(null);
            }}
            onTogglePrivateFolders={() => setShowPrivateFolders((p) => !p)}
            onCreateFolder={handleCreateFolder}
            onNewDocument={(col, folderId) => handleCreateDocument(col, folderId)}
            onOpenQuickIdea={() => setIsQuickIdeaOpen(true)}
            onLockOrSecurity={lockVault}
          />
        )}

        {/* Main Workspace Canvas */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {!isFocusMode && (
            <header className="px-5 py-3 bg-[#0F1412] border-b border-white/[0.07] flex items-center justify-between gap-6 shrink-0">
              {/* Zone 1: Context Breadcrumb */}
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsSidebarCollapsed((p) => !p)}
                  className="md:hidden p-1.5 rounded-md text-[#95A89E] hover:text-[#EEF3F0]"
                  aria-label="Toggle navigation"
                >
                  <Menu className="w-4 h-4" />
                </button>
                {(workspace === 'editor' || workspace === 'split') && (
                  <button
                    type="button"
                    onClick={() => setWorkspace('dashboard')}
                    className="p-1.5 rounded-md text-[#95A89E] hover:text-[#74C69D] hover:bg-[#151C19] transition-colors cursor-pointer"
                    title="Back to Dashboard"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="text-sm font-medium text-[#EEF3F0] truncate">
                  {workspaceLabel[workspace]}
                </div>
              </div>

              {/* Zone 2: Command Search Trigger */}
              <button
                type="button"
                onClick={() => setIsCommandOpen(true)}
                className="hidden sm:flex items-center justify-between gap-8 px-3.5 py-1.5 rounded-lg bg-[#151C19] hover:bg-[#1C2521] border border-white/[0.08] text-xs text-[#95A89E] w-72 lg:w-96 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="w-3.5 h-3.5 text-[#5FB388] shrink-0" />
                  <span className="truncate">Search manuscripts, characters, #tags...</span>
                </span>
                <span className="text-[11px] text-[#64786E] font-mono-tabular shrink-0">
                  Ctrl+K
                </span>
              </button>

              {/* Zone 3: Primary Action */}
              <div className="flex items-center gap-2.5 shrink-0">
                {workspace === 'split' && (
                  <button
                    type="button"
                    onClick={() => {
                      const temp = primaryDocId;
                      setPrimaryDocId(secondaryDocId);
                      setSecondaryDocId(temp);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-white/10 hover:border-[#5FB388]/50 text-xs text-[#EEF3F0] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#5FB388]" />
                    <span className="hidden lg:inline">Swap Panes</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleCreateDocument(
                      activeCollectionFilter === 'all' ? 'stories' : activeCollectionFilter,
                      activeFolderFilter
                    )
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-[#5FB388] hover:bg-[#74C69D] text-[#0F1412] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>New Note</span>
                </button>
              </div>
            </header>
          )}

          {/* Active Workspace Viewport */}
          {workspace === 'dashboard' && (
            <DashboardView
              documents={vaultData.documents}
              folders={vaultData.folders}
              stories={vaultData.stories}
              stats={vaultData.stats}
              encryptionEnabled={Boolean(securityMeta?.encryptionEnabled)}
              showPrivateFolders={showPrivateFolders}
              activeCollectionFilter={activeCollectionFilter}
              activeFolderFilter={activeFolderFilter}
              activeTagFilter={activeTagFilter}
              onClearFilters={() => {
                setActiveCollectionFilter('all');
                setActiveFolderFilter(null);
                setActiveTagFilter(null);
              }}
              onSelectCollection={(col) => {
                setActiveCollectionFilter(col);
                setActiveFolderFilter(null);
              }}
              onOpenDocument={(id) => handleOpenDocument(id, false)}
              onOpenSplit={(id) => handleOpenDocument(id, true)}
              onOpenStory={(storyId) => {
                setActiveStoryId(storyId);
                setWorkspace('studio');
              }}
              onCreateStoryWorkspace={() => setWorkspace('studio')}
              onCreateDocument={(col, fid) => handleCreateDocument(col, fid)}
              onTogglePin={(id) => {
                const target = vaultData.documents.find((d) => d.id === id);
                if (target) handleUpdateDocument(id, { isPinned: !target.isPinned });
              }}
              onToggleFavorite={(id) => {
                const target = vaultData.documents.find((d) => d.id === id);
                if (target) handleUpdateDocument(id, { isFavorite: !target.isFavorite });
              }}
              onDeleteDocument={handleDeleteDocument}
              onOpenSecurity={() => setWorkspace('security')}
            />
          )}

          {workspace === 'editor' &&
            (primaryDoc ? (
              <RichTextEditorPane
                doc={primaryDoc}
                allDocuments={vaultData.documents}
                folders={vaultData.folders}
                stories={vaultData.stories}
                preferences={vaultData.preferences}
                isFocusMode={isFocusMode}
                onUpdateDocument={handleUpdateDocument}
                onUpdatePreferences={(patch: Partial<EditorPreferences>) =>
                  setVaultData((prev) => ({
                    ...prev,
                    preferences: { ...prev.preferences, ...patch },
                  }))
                }
                onSelectDocument={(id) => setPrimaryDocId(id)}
                onToggleSplit={() => setWorkspace('split')}
                onToggleFocusMode={() => setIsFocusMode((p) => !p)}
                onPrintDocument={handlePrintDocument}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="text-sm text-[#95A89E]">No manuscripts open yet.</p>
                <button
                  type="button"
                  onClick={() => handleCreateDocument('stories')}
                  className="px-4 py-2 rounded-lg bg-[#5FB388] text-[#0F1412] text-xs font-semibold cursor-pointer"
                >
                  Create First Manuscript
                </button>
              </div>
            ))}

          {workspace === 'split' &&
            (primaryDoc && secondaryDoc ? (
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08] overflow-hidden">
                <RichTextEditorPane
                  doc={primaryDoc}
                  allDocuments={vaultData.documents}
                  folders={vaultData.folders}
                  stories={vaultData.stories}
                  preferences={vaultData.preferences}
                  isSplitMode
                  paneLabel="Pane A"
                  onUpdateDocument={handleUpdateDocument}
                  onUpdatePreferences={(patch) =>
                    setVaultData((prev) => ({
                      ...prev,
                      preferences: { ...prev.preferences, ...patch },
                    }))
                  }
                  onSelectDocument={(id) => setPrimaryDocId(id)}
                  onOpenInOtherPane={(id) => setSecondaryDocId(id)}
                  onToggleSplit={() => setWorkspace('editor')}
                  onPrintDocument={handlePrintDocument}
                />
                <RichTextEditorPane
                  doc={secondaryDoc}
                  allDocuments={vaultData.documents}
                  folders={vaultData.folders}
                  stories={vaultData.stories}
                  preferences={vaultData.preferences}
                  isSplitMode
                  paneLabel="Pane B"
                  onUpdateDocument={handleUpdateDocument}
                  onUpdatePreferences={(patch) =>
                    setVaultData((prev) => ({
                      ...prev,
                      preferences: { ...prev.preferences, ...patch },
                    }))
                  }
                  onSelectDocument={(id) => setSecondaryDocId(id)}
                  onOpenInOtherPane={(id) => setPrimaryDocId(id)}
                  onClosePane={() => setWorkspace('editor')}
                  onPrintDocument={handlePrintDocument}
                />
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <p className="text-sm text-[#95A89E]">
                  Create at least one note or chapter to use the Split Editor.
                </p>
                <button
                  type="button"
                  onClick={() => handleCreateDocument('stories')}
                  className="px-4 py-2 rounded-lg bg-[#5FB388] text-[#0F1412] text-xs font-semibold cursor-pointer"
                >
                  Create Note
                </button>
              </div>
            ))}

          {workspace === 'studio' && (
            <StoryStudioView
              stories={vaultData.stories}
              activeStoryId={activeStoryId}
              documents={vaultData.documents}
              onSelectStory={(id) => setActiveStoryId(id)}
              onCreateStory={handleCreateStory}
              onUpdateStory={handleUpdateStory}
              onOpenDocument={(id) => handleOpenDocument(id, false)}
              onCreateChapter={(storyId) =>
                handleCreateDocument('stories', null, storyId)
              }
            />
          )}

          {workspace === 'graph' && (
            <GraphView
              documents={vaultData.documents}
              stories={vaultData.stories}
              showPrivateFolders={showPrivateFolders}
              onOpenDocument={(id) => handleOpenDocument(id, false)}
              onOpenSplit={(id) => handleOpenDocument(id, true)}
              onOpenStory={(storyId) => {
                setActiveStoryId(storyId);
                setWorkspace('studio');
              }}
            />
          )}

          {workspace === 'security' && (
            <SecurityBackupView
              vaultData={vaultData}
              securityMeta={securityMeta}
              showPrivateFolders={showPrivateFolders}
              onEnableEncryption={async (masterPassword, pin) => {
                const res = await enableVaultEncryption(
                  vaultData,
                  masterPassword,
                  pin,
                  vaultData.preferences.autoLockMinutes
                );
                setDek(res.dek);
                setSecurityMeta(res.meta);
              }}
              onChangeMasterPassword={async (newPass) => {
                if (!dek || !securityMeta) return;
                const updated = await changeMasterPasswordWithDek(
                  dek,
                  securityMeta,
                  newPass
                );
                setSecurityMeta(updated);
              }}
              onDisableEncryption={async () => {
                await disableVaultEncryption(vaultData);
                setDek(null);
                setSecurityMeta(null);
              }}
              onUpdatePin={async (pin) => {
                if (!dek || !securityMeta) return;
                const updated = await updatePinWithDek(dek, securityMeta, pin);
                setSecurityMeta(updated);
              }}
              onUpdateAutoLock={(minutes) => {
                setVaultData((prev) => ({
                  ...prev,
                  preferences: { ...prev.preferences, autoLockMinutes: minutes },
                }));
                if (securityMeta) {
                  const updatedMeta = { ...securityMeta, autoLockMinutes: minutes };
                  saveSecurityMeta(updatedMeta);
                  setSecurityMeta(updatedMeta);
                }
              }}
              onLockNow={lockVault}
              onToggleFolderPrivacy={(folderId) => {
                setVaultData((prev) => {
                  const nextFolders = prev.folders.map((f) =>
                    f.id === folderId ? { ...f, isPrivate: !f.isPrivate } : f
                  );
                  const toggled = nextFolders.find((f) => f.id === folderId);
                  const nextDocs = prev.documents.map((d) =>
                    d.folderId === folderId && toggled
                      ? { ...d, isPrivate: toggled.isPrivate }
                      : d
                  );
                  return { ...prev, folders: nextFolders, documents: nextDocs };
                });
              }}
              onToggleShowPrivateFolders={() => setShowPrivateFolders((p) => !p)}
              onRestoreVault={handleRestoreBackup}
            />
          )}
        </div>

        {/* Modals */}
        <CommandPalette
          isOpen={isCommandOpen}
          onClose={() => setIsCommandOpen(false)}
          documents={vaultData.documents}
          stories={vaultData.stories}
          showPrivateFolders={showPrivateFolders}
          onSelectDocument={(id, split) => handleOpenDocument(id, Boolean(split))}
          onSelectStory={(storyId) => {
            setActiveStoryId(storyId);
            setWorkspace('studio');
          }}
          onSelectTag={(tag) => {
            setActiveTagFilter(tag);
            setActiveCollectionFilter('all');
            setActiveFolderFilter(null);
            setWorkspace('dashboard');
          }}
        />

        <QuickIdeaModal
          isOpen={isQuickIdeaOpen}
          onClose={() => setIsQuickIdeaOpen(false)}
          stories={vaultData.stories}
          onSaveIdea={handleSaveQuickIdea}
        />

        {securityMeta?.encryptionEnabled && isFocusMode && (
          <button
            type="button"
            onClick={lockVault}
            title="Lock Vault"
            className="fixed bottom-4 right-4 p-2.5 rounded-full bg-[#151C19] border border-white/10 text-[#95A89E] hover:text-[#74C69D] shadow-lg cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Printable Manuscript Overlay for PDF Export */}
      <PrintSheet doc={printDoc} />
    </>
  );
}
