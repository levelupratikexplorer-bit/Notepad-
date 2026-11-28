import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, FileText, Hash, Search, User, X } from 'lucide-react';
import type { StoryProject, VaultDocument } from '../types/vault';
import { formatRelativeDate } from '../utils/textMetrics';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  documents: VaultDocument[];
  stories: StoryProject[];
  showPrivateFolders: boolean;
  onSelectDocument: (docId: string, split?: boolean) => void;
  onSelectStory: (storyId: string) => void;
  onSelectTag: (tag: string) => void;
}

type SearchResult =
  | { kind: 'doc'; id: string; title: string; meta: string; doc: VaultDocument }
  | { kind: 'story'; id: string; title: string; meta: string }
  | { kind: 'character'; id: string; storyId: string; title: string; meta: string }
  | { kind: 'tag'; id: string; title: string; meta: string };

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  documents,
  stories,
  showPrivateFolders,
  onSelectDocument,
  onSelectStory,
  onSelectTag,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    const visibleDocs = documents.filter((d) => showPrivateFolders || !d.isPrivate);

    const items: SearchResult[] = [];

    for (const s of stories) {
      if (
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q)
      ) {
        items.push({
          kind: 'story',
          id: s.id,
          title: s.title,
          meta: `Story Studio · ${s.seriesName}`,
        });
      }
      for (const ch of s.characters) {
        if (!q || ch.name.toLowerCase().includes(q) || ch.role.toLowerCase().includes(q)) {
          items.push({
            kind: 'character',
            id: ch.id,
            storyId: s.id,
            title: ch.name,
            meta: `${s.title} · ${ch.role}`,
          });
        }
      }
    }

    for (const d of visibleDocs) {
      const hay = `${d.title} ${d.subtitle} ${d.tags.join(' ')} ${d.content}`.toLowerCase();
      if (!q || hay.includes(q)) {
        items.push({
          kind: 'doc',
          id: d.id,
          title: d.title || 'Untitled Manuscript',
          meta: `${d.collection} · ${d.wordCount} words · ${formatRelativeDate(d.updatedAt)}`,
          doc: d,
        });
      }
    }

    const tagCounts = new Map<string, number>();
    for (const d of visibleDocs) {
      for (const t of d.tags) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
    }
    for (const [tag, count] of tagCounts.entries()) {
      if (!q || tag.toLowerCase().includes(q) || `#${tag}`.toLowerCase().includes(q)) {
        items.push({
          kind: 'tag',
          id: tag,
          title: `#${tag}`,
          meta: `Filter by tag · ${count} document${count === 1 ? '' : 's'}`,
        });
      }
    }

    return items.slice(0, 14);
  }, [query, documents, stories, showPrivateFolders]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const activate = (item: SearchResult, split = false) => {
    if (item.kind === 'doc') onSelectDocument(item.id, split);
    if (item.kind === 'story') onSelectStory(item.id);
    if (item.kind === 'character') onSelectStory(item.storyId);
    if (item.kind === 'tag') onSelectTag(item.id);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length ? (prev - 1 + results.length) % results.length : 0
      );
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      activate(results[activeIndex], e.shiftKey);
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-hairline)]">
          <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search manuscripts, Bengali/English prose, characters, #tags..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {results.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">
              No matching manuscripts, characters, or tags found.
            </div>
          ) : (
            results.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <div
                  key={`${item.kind}-${item.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex items-center justify-between gap-4 px-4 py-3 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[var(--bg-elevated)]'
                      : 'hover:bg-[var(--bg-elevated)]/60'
                  }`}
                  onClick={() => activate(item, false)}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.kind === 'doc' && (
                      <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    )}
                    {item.kind === 'story' && (
                      <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    )}
                    {item.kind === 'character' && (
                      <User className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                    )}
                    {item.kind === 'tag' && (
                      <Hash className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] truncate">{item.meta}</div>
                    </div>
                  </div>
                  {item.kind === 'doc' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        activate(item, true);
                      }}
                      className="text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] px-2 py-1 rounded border border-[var(--border-hairline)] shrink-0 whitespace-nowrap"
                    >
                      Open Split
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-[var(--bg-inset)] border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Enter to open · Shift+Enter for split pane</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};
