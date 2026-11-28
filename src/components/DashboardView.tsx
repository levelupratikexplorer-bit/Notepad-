import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Columns2,
  FilePlus2,
  Lock,
  Pin,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  CollectionType,
  Folder,
  StoryProject,
  VaultDocument,
  WritingStats,
} from '../types/vault';
import { formatRelativeDate, htmlToPlainText } from '../utils/textMetrics';

interface DashboardViewProps {
  documents: VaultDocument[];
  folders: Folder[];
  stories: StoryProject[];
  stats: WritingStats;
  encryptionEnabled: boolean;
  showPrivateFolders: boolean;
  activeCollectionFilter: CollectionType | 'all';
  activeFolderFilter: string | null;
  activeTagFilter: string | null;
  onClearFilters: () => void;
  onSelectCollection: (col: CollectionType | 'all') => void;
  onOpenDocument: (docId: string) => void;
  onOpenSplit: (docId: string) => void;
  onOpenStory: (storyId: string) => void;
  onCreateStoryWorkspace: () => void;
  onCreateDocument: (collection?: CollectionType, folderId?: string | null) => void;
  onTogglePin: (docId: string) => void;
  onToggleFavorite: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onOpenSecurity: () => void;
}

const COVER_GRADIENTS: Record<StoryProject['coverPalette'], string> = {
  gold: 'from-[#1D2D24] via-[#151E1A] to-[#0F1412]',
  crimson: 'from-[#2C1B1E] via-[#1B1416] to-[#0F1412]',
  emerald: 'from-[#163026] via-[#12201B] to-[#0F1412]',
  slate: 'from-[#1B242E] via-[#141A20] to-[#0F1412]',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  documents,
  folders,
  stories,
  stats,
  encryptionEnabled,
  showPrivateFolders,
  activeCollectionFilter,
  activeFolderFilter,
  activeTagFilter,
  onClearFilters,
  onSelectCollection,
  onOpenDocument,
  onOpenSplit,
  onOpenStory,
  onCreateStoryWorkspace,
  onCreateDocument,
  onTogglePin,
  onToggleFavorite,
  onDeleteDocument,
  onOpenSecurity,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const visibleDocuments = useMemo(() => {
    return documents.filter((doc) => showPrivateFolders || !doc.isPrivate);
  }, [documents, showPrivateFolders]);

  const sortedRecent = useMemo(() => {
    return [...visibleDocuments].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [visibleDocuments]);

  const continueDoc = sortedRecent[0] || null;

  const totalWords = useMemo(
    () => visibleDocuments.reduce((acc, d) => acc + d.wordCount, 0),
    [visibleDocuments]
  );
  const totalChars = useMemo(
    () => visibleDocuments.reduce((acc, d) => acc + d.charCount, 0),
    [visibleDocuments]
  );

  const folderMap = useMemo(() => {
    const map = new Map<string, Folder>();
    folders.forEach((f) => map.set(f.id, f));
    return map;
  }, [folders]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleDocuments
      .filter((doc) => {
        if (activeCollectionFilter !== 'all' && doc.collection !== activeCollectionFilter) {
          return false;
        }
        if (activeFolderFilter && doc.folderId !== activeFolderFilter) {
          return false;
        }
        if (activeTagFilter && !doc.tags.includes(activeTagFilter)) {
          return false;
        }
        if (onlyFavorites && !doc.isFavorite) {
          return false;
        }
        if (q) {
          const text = `${doc.title} ${doc.subtitle} ${doc.tags.join(' ')} ${htmlToPlainText(
            doc.content
          )}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [
    visibleDocuments,
    activeCollectionFilter,
    activeFolderFilter,
    activeTagFilter,
    onlyFavorites,
    searchQuery,
  ]);

  const activeFolderObj = activeFolderFilter ? folderMap.get(activeFolderFilter) : null;
  const hasActiveFilter =
    activeCollectionFilter !== 'all' ||
    Boolean(activeFolderFilter) ||
    Boolean(activeTagFilter) ||
    onlyFavorites ||
    searchQuery.trim().length > 0;

  return (
    <div className="flex-1 overflow-y-auto px-6 lg:px-10 py-8 space-y-10">
      {/* Top Continue Writing Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-4">
              <span className="text-xs font-medium text-[var(--accent-text)]">
                {continueDoc ? 'Continue Writing' : 'Personal Writing Sanctuary'}
              </span>
              {continueDoc && (
                <span className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                  {continueDoc.wordCount.toLocaleString()} words ·{' '}
                  {formatRelativeDate(continueDoc.updatedAt)}
                </span>
              )}
            </div>

            {continueDoc ? (
              <>
                <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--text-heading)] leading-tight text-balance">
                  {continueDoc.title || 'Untitled Manuscript'}
                </h1>
                {continueDoc.subtitle && (
                  <p className="text-sm text-[var(--text-secondary)] mt-2">
                    {continueDoc.subtitle}
                  </p>
                )}
                <p className="text-sm text-[var(--text-prose)] mt-4 leading-relaxed line-clamp-3 max-w-2xl">
                  {htmlToPlainText(continueDoc.content) || 'Blank manuscript ready for your prose.'}
                </p>
              </>
            ) : (
              <div>
                <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--text-heading)] text-balance">
                  Your Encrypted Digital Library
                </h1>
                <p className="text-sm text-[var(--text-secondary)] mt-2.5 max-w-xl leading-relaxed">
                  Your vault is clean and ready. Begin writing your own stories, poetry, ideas, or private journal entries in English or বাংলা.
                </p>
              </div>
            )}
          </div>

          <div className="mt-7 pt-5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-[var(--text-muted)]">
              {continueDoc
                ? `${continueDoc.collection.charAt(0).toUpperCase() + continueDoc.collection.slice(1)}${
                    continueDoc.folderId && folderMap.get(continueDoc.folderId)
                      ? ` · ${folderMap.get(continueDoc.folderId)!.name}`
                      : ''
                  }`
                : 'Ready for your first manuscript'}
            </div>
            <div className="flex items-center gap-3">
              {continueDoc ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenSplit(continueDoc.id)}
                    className="px-3.5 py-2 rounded-lg border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Open Split View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDocument(continueDoc.id)}
                    className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Resume Manuscript</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onCreateStoryWorkspace}
                    className="px-3.5 py-2 rounded-lg border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Start a Story World</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreateDocument('stories')}
                    className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Write First Note</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Vault Metrics Summary */}
        <div className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Writer’s Ledger
              </span>
              <button
                type="button"
                onClick={onOpenSecurity}
                className="text-xs text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Lock className="w-3 h-3" />
                <span>{encryptionEnabled ? 'AES-256 Protected' : 'Account & Lock'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-5 pt-1">
              <div>
                <div className="text-2xl font-semibold font-mono-tabular text-[var(--text-heading)]">
                  {totalWords.toLocaleString()}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">Total Words</div>
              </div>
              <div>
                <div className="text-2xl font-semibold font-mono-tabular text-[var(--accent-text)]">
                  {stats.streakDays} {stats.streakDays === 1 ? 'Day' : 'Days'}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">Writing Streak</div>
              </div>
              <div>
                <div className="text-2xl font-semibold font-mono-tabular text-[var(--text-heading)]">
                  {visibleDocuments.length}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  Manuscripts &amp; Notes
                </div>
              </div>
              <div>
                <div className="text-2xl font-semibold font-mono-tabular text-[var(--text-heading)]">
                  {totalChars.toLocaleString()}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">Unicode Characters</div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Active Story Worlds</span>
            <span className="font-mono-tabular text-[var(--text-primary)]">
              {stories.length} Projects
            </span>
          </div>
        </div>
      </section>

      {/* Story Studio Shelf */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--text-heading)]">
              Story Studio Worlds
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Create your own novels &amp; long-form stories with Plot, Characters, Locations, Timeline &amp; World Building
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateStoryWorkspace}
            className="px-3.5 py-2 rounded-lg border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>New Story World</span>
          </button>
        </div>

        {stories.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-left">
              <div className="text-sm font-medium text-[var(--text-primary)]">
                No story worlds yet
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Add your own novel or short story project to organize chapters, characters, locations, and plot arcs.
              </p>
            </div>
            <button
              type="button"
              onClick={onCreateStoryWorkspace}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Your Story</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {stories.map((story) => {
              const chapterCount = documents.filter((d) => d.storyProjectId === story.id).length;
              return (
                <div
                  key={story.id}
                  onClick={() => onOpenStory(story.id)}
                  className="group bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent)] rounded-xl p-5 flex gap-5 cursor-pointer transition-all"
                >
                  <div
                    className={`w-24 h-34 shrink-0 rounded-lg bg-gradient-to-br ${
                      COVER_GRADIENTS[story.coverPalette]
                    } border border-[#5FB388]/30 p-3 flex flex-col justify-between relative overflow-hidden`}
                  >
                    {story.coverImage ? (
                      <img
                        src={story.coverImage}
                        alt={story.title}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <div className="text-[9px] tracking-widest uppercase text-[#74C69D]/80 truncate">
                          {story.seriesName}
                        </div>
                        <div className="font-editorial text-sm font-semibold text-[#F2F7F4] leading-snug line-clamp-3">
                          {story.title}
                        </div>
                        <div className="text-[9px] text-[#95A89E] truncate">{story.author}</div>
                      </>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="text-xs text-[var(--accent-text)] truncate">
                        {story.seriesName}
                      </div>
                      <h3 className="font-editorial text-xl font-semibold text-[var(--text-heading)] mt-0.5 truncate group-hover:text-[var(--accent-text)] transition-colors">
                        {story.title}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-1.5 line-clamp-2 leading-relaxed">
                        {story.synopsis || 'No synopsis written yet.'}
                      </p>
                    </div>

                    <div className="pt-3 mt-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span className="font-mono-tabular">
                        {chapterCount} chapters · {story.characters.length} characters ·{' '}
                        {story.locations.length} locations
                      </span>
                      <span className="text-[var(--accent-text)] inline-flex items-center gap-1 whitespace-nowrap">
                        <span>Enter Studio</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Manuscripts & Notes Library */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--text-heading)]">
              {activeFolderObj
                ? activeFolderObj.name
                : activeTagFilter
                ? `#${activeTagFilter}`
                : activeCollectionFilter !== 'all'
                ? `${activeCollectionFilter.charAt(0).toUpperCase() + activeCollectionFilter.slice(1)} Archive`
                : 'All Manuscripts & Notes'}
            </h2>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  onClearFilters();
                  setOnlyFavorites(false);
                  setSearchQuery('');
                }}
                className="text-xs text-[var(--accent-text)] hover:underline mt-0.5 cursor-pointer"
              >
                Clear active filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter list..."
                className="bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none w-48"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg">
              {(['all', 'stories', 'poetry', 'ideas', 'journal'] as const).map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => onSelectCollection(col)}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors capitalize cursor-pointer whitespace-nowrap ${
                    activeCollectionFilter === col && !activeFolderFilter
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-medium'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {col}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setOnlyFavorites(!onlyFavorites)}
              className={`px-3 py-1.5 rounded-lg border text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                onlyFavorites
                  ? 'bg-[var(--bg-elevated)] border-[var(--accent)] text-[var(--accent-text)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>Favorites</span>
            </button>
          </div>
        </div>

        {filteredDocuments.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl py-14 px-6 text-center space-y-3">
            <BookOpen className="w-7 h-7 text-[var(--text-muted)] mx-auto" />
            <div className="text-sm font-medium text-[var(--text-primary)]">
              {visibleDocuments.length === 0
                ? 'Your vault is empty'
                : 'No manuscripts match this view'}
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              {visibleDocuments.length === 0
                ? 'Create your first note, poem, journal entry, or story chapter.'
                : 'Create a new entry or clear your active collection, folder, or tag filters.'}
            </p>
            <button
              type="button"
              onClick={() =>
                onCreateDocument(
                  activeCollectionFilter === 'all' ? 'stories' : activeCollectionFilter,
                  activeFolderFilter
                )
              }
              className="mt-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>New Manuscript</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredDocuments.map((doc) => {
              const folderName = doc.folderId ? folderMap.get(doc.folderId)?.name : null;
              const excerpt = htmlToPlainText(doc.content);
              return (
                <article
                  key={doc.id}
                  onClick={() => onOpenDocument(doc.id)}
                  className="group bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent)] rounded-xl p-5 flex flex-col justify-between cursor-pointer transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-editorial text-xl font-semibold text-[var(--text-heading)] group-hover:text-[var(--accent-text)] transition-colors line-clamp-1">
                        {doc.title || 'Untitled Manuscript'}
                      </h3>
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onTogglePin(doc.id)}
                          title={doc.isPinned ? 'Unpin' : 'Pin to top'}
                          className={`p-1 rounded hover:bg-[var(--bg-hover-subtle)] cursor-pointer ${
                            doc.isPinned
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(doc.id)}
                          title={doc.isFavorite ? 'Remove Favorite' : 'Favorite'}
                          className={`p-1 rounded hover:bg-[var(--bg-hover-subtle)] cursor-pointer ${
                            doc.isFavorite
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenSplit(doc.id)}
                          title="Open in Split Pane"
                          className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
                        >
                          <Columns2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDocument(doc.id)}
                          title="Delete"
                          className="p-1 rounded text-[var(--text-muted)] hover:text-red-500 hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {doc.subtitle && (
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-1">
                        {doc.subtitle}
                      </div>
                    )}

                    <p className="text-xs text-[var(--text-secondary)] mt-3 line-clamp-3 leading-relaxed">
                      {excerpt || 'Empty document — click to begin writing.'}
                    </p>
                  </div>

                  {/* Clean Zero-Pill Unboxed Metadata */}
                  <div className="mt-5 pt-3.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <div className="truncate">
                      <span className="capitalize text-[var(--text-secondary)]">
                        {doc.collection}
                      </span>
                      {folderName && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{folderName}</span>
                        </>
                      )}
                      {doc.tags.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[var(--accent-text)]">
                            {doc.tags
                              .slice(0, 2)
                              .map((t) => `#${t}`)
                              .join(' ')}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="font-mono-tabular shrink-0">
                      {doc.wordCount}w · {formatRelativeDate(doc.updatedAt)}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
