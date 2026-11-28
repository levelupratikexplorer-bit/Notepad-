import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronUp,
  Columns2,
  Download,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Pin,
  Plus,
  Printer,
  Quote,
  Redo2,
  Replace,
  Search,
  Star,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import type {
  CollectionType,
  DocumentProperty,
  EditorPreferences,
  Folder,
  StoryProject,
  VaultDocument,
} from '../types/vault';
import { exportDocumentAsDocx, exportDocumentAsMarkdown } from '../utils/exportDocuments';
import {
  computeTextMetrics,
  extractWikiLinks,
  formatRelativeDate,
  sanitizeEditorHtml,
} from '../utils/textMetrics';

interface RichTextEditorPaneProps {
  doc: VaultDocument;
  allDocuments: VaultDocument[];
  folders: Folder[];
  stories: StoryProject[];
  preferences: EditorPreferences;
  isFocusMode?: boolean;
  isSplitMode?: boolean;
  paneLabel?: string;
  onUpdateDocument: (docId: string, patch: Partial<VaultDocument>) => void;
  onUpdatePreferences: (patch: Partial<EditorPreferences>) => void;
  onSelectDocument: (docId: string) => void;
  onOpenInOtherPane?: (docId: string) => void;
  onToggleSplit?: () => void;
  onToggleFocusMode?: () => void;
  onClosePane?: () => void;
  onPrintDocument: (doc: VaultDocument) => void;
}

export const RichTextEditorPane: React.FC<RichTextEditorPaneProps> = ({
  doc,
  allDocuments,
  folders,
  stories,
  preferences,
  isFocusMode = false,
  isSplitMode = false,
  paneLabel,
  onUpdateDocument,
  onUpdatePreferences,
  onSelectDocument,
  onOpenInOtherPane,
  onToggleSplit,
  onToggleFocusMode,
  onClosePane,
  onPrintDocument,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastDocIdRef = useRef<string>(doc.id);
  const pendingPatchRef = useRef<{ docId: string; patch: Partial<VaultDocument> } | null>(null);
  const onUpdateDocRef = useRef(onUpdateDocument);
  onUpdateDocRef.current = onUpdateDocument;

  const [title, setTitle] = useState(doc.title);
  const [subtitle, setSubtitle] = useState(doc.subtitle);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [showProperties, setShowProperties] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showWikiPicker, setShowWikiPicker] = useState(false);
  const [newTag, setNewTag] = useState('');

  const flushPendingSave = () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pendingPatchRef.current) {
      const { docId, patch } = pendingPatchRef.current;
      pendingPatchRef.current = null;
      onUpdateDocRef.current(docId, patch);
      setSaveState('saved');
    }
  };

  useEffect(() => {
    if (lastDocIdRef.current !== doc.id) {
      flushPendingSave();
      if (editorRef.current) {
        editorRef.current.innerHTML = sanitizeEditorHtml(doc.content);
      }
      lastDocIdRef.current = doc.id;
      setSaveState('saved');
    } else if (
      editorRef.current &&
      document.activeElement !== editorRef.current &&
      !pendingPatchRef.current
    ) {
      const cleanIncoming = sanitizeEditorHtml(doc.content);
      if (editorRef.current.innerHTML !== cleanIncoming) {
        editorRef.current.innerHTML = cleanIncoming;
      }
    }
    setTitle(doc.title);
    setSubtitle(doc.subtitle);
  }, [doc.id, doc.title, doc.subtitle, doc.content]);

  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeEditorHtml(doc.content);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      flushPendingSave();
    };
  }, []);

  const scheduleSave = (nextPatch: Partial<VaultDocument>) => {
    setSaveState('saving');
    const prevPending = pendingPatchRef.current;
    pendingPatchRef.current = {
      docId: doc.id,
      patch:
        prevPending && prevPending.docId === doc.id
          ? { ...prevPending.patch, ...nextPatch }
          : nextPatch,
    };
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      flushPendingSave();
    }, 300);
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    scheduleSave({ title: val });
  };

  const handleSubtitleChange = (val: string) => {
    setSubtitle(val);
    scheduleSave({ subtitle: val });
  };

  const handleEditorInput = () => {
    if (!editorRef.current) return;
    const rawHtml = editorRef.current.innerHTML;
    const clean = sanitizeEditorHtml(rawHtml);
    const metrics = computeTextMetrics(clean);
    scheduleSave({
      content: clean,
      wordCount: metrics.words,
      charCount: metrics.characters,
    });
  };

  const handleEditorKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== ' ') return;
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode) return;
    const text = sel.anchorNode.textContent || '';
    const trimmed = text.trim();

    const replaceBlockWith = (command: string, value?: string) => {
      if (sel.anchorNode) {
        sel.anchorNode.textContent = '';
      }
      document.execCommand(command, false, value);
      handleEditorInput();
    };

    if (trimmed === '#') replaceBlockWith('formatBlock', 'H1');
    else if (trimmed === '##') replaceBlockWith('formatBlock', 'H2');
    else if (trimmed === '###') replaceBlockWith('formatBlock', 'H3');
    else if (trimmed === '>') replaceBlockWith('formatBlock', 'BLOCKQUOTE');
    else if (trimmed === '-' || trimmed === '*') replaceBlockWith('insertUnorderedList');
    else if (trimmed === '1.') replaceBlockWith('insertOrderedList');
  };

  const execFormat = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    handleEditorInput();
  };

  const insertWikiLink = (targetTitle: string) => {
    editorRef.current?.focus();
    const token = `<span class="wiki-link-token">[[${targetTitle}]]</span>&nbsp;`;
    document.execCommand('insertHTML', false, token);
    handleEditorInput();
    setShowWikiPicker(false);
  };

  const handleReplaceAll = () => {
    if (!editorRef.current || !findText) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'g');
    const updated = editorRef.current.innerHTML.replace(regex, replaceText);
    const clean = sanitizeEditorHtml(updated);
    editorRef.current.innerHTML = clean;
    const metrics = computeTextMetrics(clean);
    onUpdateDocument(doc.id, {
      content: clean,
      wordCount: metrics.words,
      charCount: metrics.characters,
    });
    setSaveState('saved');
  };

  const liveMetrics = useMemo(() => computeTextMetrics(doc.content), [doc.content]);

  const backlinks = useMemo(() => {
    const titleLower = (doc.title || '').trim().toLowerCase();
    if (!titleLower) return [];
    return allDocuments.filter((other) => {
      if (other.id === doc.id) return false;
      const links = extractWikiLinks(other.content).map((l) => l.toLowerCase());
      return links.some((l) => l === titleLower || titleLower.includes(l));
    });
  }, [allDocuments, doc.id, doc.title]);

  const outgoingLinks = useMemo(() => extractWikiLinks(doc.content), [doc.content]);

  const addTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTag.replace(/^#/, '').trim().toLowerCase();
    if (!clean || doc.tags.includes(clean)) {
      setNewTag('');
      return;
    }
    onUpdateDocument(doc.id, { tags: [...doc.tags, clean] });
    setNewTag('');
  };

  const removeTag = (tag: string) => {
    onUpdateDocument(doc.id, { tags: doc.tags.filter((t) => t !== tag) });
  };

  const addProperty = () => {
    const next: DocumentProperty[] = [...doc.properties, { key: 'Note', value: '' }];
    onUpdateDocument(doc.id, { properties: next });
  };

  const updateProperty = (index: number, field: 'key' | 'value', val: string) => {
    const next = doc.properties.map((p, i) => (i === index ? { ...p, [field]: val } : p));
    onUpdateDocument(doc.id, { properties: next });
  };

  const removeProperty = (index: number) => {
    onUpdateDocument(doc.id, { properties: doc.properties.filter((_, i) => i !== index) });
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.classList.contains('wiki-link-token')) {
      const raw = target.textContent?.replace(/^\[\[|\]\]$/g, '').trim();
      if (!raw) return;
      const match = allDocuments.find(
        (d) =>
          d.title.toLowerCase() === raw.toLowerCase() ||
          d.title.toLowerCase().includes(raw.toLowerCase())
      );
      if (match) {
        if (isSplitMode && onOpenInOtherPane) {
          onOpenInOtherPane(match.id);
        } else {
          onSelectDocument(match.id);
        }
      }
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)] min-w-0">
      {/* Editor Top Utility Bar */}
      <div className="no-print px-4 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {paneLabel && (
            <span className="text-[11px] font-medium text-[var(--accent-text)] shrink-0">
              {paneLabel}
            </span>
          )}

          {isSplitMode && (
            <select
              value={doc.id}
              onChange={(e) => onSelectDocument(e.target.value)}
              className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-md px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none max-w-[200px] truncate"
            >
              {allDocuments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title || 'Untitled'}
                </option>
              ))}
            </select>
          )}

          <select
            value={doc.collection}
            onChange={(e) =>
              onUpdateDocument(doc.id, { collection: e.target.value as CollectionType })
            }
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] outline-none"
          >
            <option value="stories">Stories</option>
            <option value="poetry">Poetry</option>
            <option value="ideas">Ideas</option>
            <option value="journal">Journal</option>
          </select>

          <select
            value={doc.folderId || ''}
            onChange={(e) => onUpdateDocument(doc.id, { folderId: e.target.value || null })}
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] outline-none max-w-[150px]"
          >
            <option value="">No Folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          {stories.length > 0 && (
            <select
              value={doc.storyProjectId || ''}
              onChange={(e) =>
                onUpdateDocument(doc.id, { storyProjectId: e.target.value || undefined })
              }
              className="hidden xl:block bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] outline-none max-w-[160px]"
            >
              <option value="">Standalone Note</option>
              {stories.map((s) => (
                <option key={s.id} value={s.id}>
                  Story: {s.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-muted)] mr-1.5 font-mono-tabular">
            {saveState === 'saving' ? 'Saving...' : 'Saved'}
          </span>

          <button
            type="button"
            onClick={() => onUpdateDocument(doc.id, { isPinned: !doc.isPinned })}
            title="Pin to top"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              doc.isPinned
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onUpdateDocument(doc.id, { isFavorite: !doc.isFavorite })}
            title="Favorite"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              doc.isFavorite
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
          </button>

          {onToggleSplit && (
            <button
              type="button"
              onClick={onToggleSplit}
              title={isSplitMode ? 'Single Pane' : 'Split Pane Editor'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isSplitMode
                  ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              title={isFocusMode ? 'Exit Focus Mode' : 'Focus Mode'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isFocusMode
                  ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isFocusMode ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-xs text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Export</span>
            </button>
            {showExportMenu && (
              <div
                className="absolute right-0 mt-1.5 w-44 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl py-1 z-30"
                onMouseLeave={() => setShowExportMenu(false)}
              >
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsDocx(doc);
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Word (.docx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsMarkdown(doc);
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Markdown (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    onPrintDocument(doc);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Print / Save PDF</span>
                </button>
              </div>
            )}
          </div>

          {onClosePane && (
            <button
              type="button"
              onClick={onClosePane}
              title="Close Pane"
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Rich Formatting Ribbon */}
      <div className="no-print px-4 py-1.5 bg-[var(--bg-toolbar)] border-b border-[var(--border-hairline)] flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={() => execFormat('undo')}
          title="Undo"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('redo')}
          title="Redo"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('bold')}
          title="Bold"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('italic')}
          title="Italic"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('underline')}
          title="Underline"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'H1')}
          title="Heading 1"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Heading1 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'H2')}
          title="Heading 2"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Heading2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'H3')}
          title="Heading 3"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Heading3 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'BLOCKQUOTE')}
          title="Blockquote"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Quote className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('insertUnorderedList')}
          title="Bullet List"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('insertOrderedList')}
          title="Numbered List"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('justifyLeft')}
          title="Align Left"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('justifyCenter')}
          title="Align Center"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('justifyRight')}
          title="Align Right"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        {/* Wiki Link Insertion */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowWikiPicker(!showWikiPicker)}
            className="px-2 py-1 rounded text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Link Note</span>
          </button>
          {showWikiPicker && (
            <div className="absolute left-0 mt-1 w-64 max-h-60 overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl py-1 z-30">
              <div className="px-3 py-1.5 text-[11px] text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
                Insert [[Wiki Link]]
              </div>
              {allDocuments.filter((d) => d.id !== doc.id).length === 0 ? (
                <div className="px-3 py-2 text-xs text-[var(--text-muted)]">No other notes yet.</div>
              ) : (
                allDocuments
                  .filter((d) => d.id !== doc.id)
                  .map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => insertWikiLink(d.title || 'Untitled')}
                      className="w-full px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] truncate cursor-pointer"
                    >
                      {d.title || 'Untitled'}
                    </button>
                  ))
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowFindReplace(!showFindReplace)}
          title="Find & Replace"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            showFindReplace
              ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
        </button>

        <div className="ml-auto flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({
                editorFont: preferences.editorFont === 'sans' ? 'serif' : 'sans',
              })
            }
            className="px-2 py-0.5 rounded border border-[var(--border-hairline)] hover:border-[var(--accent)] cursor-pointer"
          >
            {preferences.editorFont === 'serif' ? 'Serif' : 'Sans + বাংলা'}
          </button>
          <select
            value={preferences.fontSize}
            onChange={(e) => onUpdatePreferences({ fontSize: Number(e.target.value) })}
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] outline-none"
            title="Font size"
          >
            {[15, 16, 17, 18, 20, 22].map((sz) => (
              <option key={sz} value={sz}>
                {sz}px
              </option>
            ))}
          </select>
          <select
            value={preferences.lineHeight}
            onChange={(e) => onUpdatePreferences({ lineHeight: Number(e.target.value) })}
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] outline-none"
            title="Line spacing"
          >
            <option value={1.5}>1.5x</option>
            <option value={1.75}>1.75x</option>
            <option value={2.0}>2.0x</option>
          </select>
        </div>
      </div>

      {/* Find & Replace Bar */}
      {showFindReplace && (
        <div className="no-print px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            placeholder="Find text..."
            className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-3 py-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Replace className="w-3 h-3" />
            <span>Replace All</span>
          </button>
          <button
            type="button"
            onClick={() => setShowFindReplace(false)}
            className="ml-auto text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Manuscript Scroll Area */}
      <div className="flex-1 overflow-y-auto px-6 sm:px-10 lg:px-14 py-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="space-y-2">
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="Manuscript Title..."
              className="w-full bg-transparent font-editorial text-3xl sm:text-4xl font-semibold text-[var(--text-heading)] placeholder:text-[var(--text-placeholder)] outline-none"
            />
            <input
              type="text"
              value={subtitle}
              onChange={(e) => handleSubtitleChange(e.target.value)}
              placeholder="Subtitle, chapter note, or premise..."
              className="w-full bg-transparent text-sm text-[var(--text-secondary)] placeholder:text-[var(--text-placeholder)] outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              {doc.tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 text-[var(--accent-text)]">
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                    aria-label={`Remove tag ${tag}`}
                  >
                    ×
                  </button>
                </span>
              ))}
              <form onSubmit={addTag} className="inline-flex items-center">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="+ add tag"
                  className="bg-transparent text-xs text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] outline-none w-24 focus:w-32 transition-all"
                />
              </form>
            </div>

            <button
              type="button"
              onClick={() => setShowProperties(!showProperties)}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Properties ({doc.properties.length})</span>
              {showProperties ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {showProperties && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Manuscript Properties
                </span>
                <button
                  type="button"
                  onClick={addProperty}
                  className="text-xs text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add property</span>
                </button>
              </div>
              {doc.properties.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">
                  No properties defined yet (e.g., Status, POV, Setting, Target).
                </div>
              ) : (
                <div className="space-y-2">
                  {doc.properties.map((prop, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={prop.key}
                        onChange={(e) => updateProperty(idx, 'key', e.target.value)}
                        className="col-span-4 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-2.5 py-1.5 text-xs text-[var(--text-secondary)] outline-none focus:border-[var(--accent)]"
                      />
                      <input
                        type="text"
                        value={prop.value}
                        onChange={(e) => updateProperty(idx, 'value', e.target.value)}
                        placeholder="Value..."
                        className="col-span-7 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => removeProperty(idx)}
                        className="col-span-1 p-1 text-[var(--text-muted)] hover:text-red-500 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={handleEditorInput}
            onKeyUp={handleEditorKeyUp}
            onClick={handleEditorClick}
            data-placeholder="Type # for heading, > for quote, or begin writing in English or বাংলা..."
            style={{
              fontSize: `${preferences.fontSize}px`,
              lineHeight: preferences.lineHeight,
              fontFamily:
                preferences.editorFont === 'serif'
                  ? "'Cormorant Garamond', 'Noto Sans Bengali', Georgia, serif"
                  : "'Plus Jakarta Sans', 'Noto Sans Bengali', sans-serif",
            }}
            className="ink-editor-content min-h-[420px] text-[var(--text-primary)] pb-12 empty:before:content-[attr(data-placeholder)] empty:before:text-[var(--text-placeholder)]"
          />

          {(backlinks.length > 0 || outgoingLinks.length > 0) && (
            <div className="pt-6 border-t border-[var(--border-hairline)] space-y-4">
              {backlinks.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                    Linked Mentions (Backlinks · {backlinks.length})
                  </div>
                  <div className="space-y-1.5">
                    {backlinks.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          isSplitMode && onOpenInOtherPane
                            ? onOpenInOtherPane(b.id)
                            : onSelectDocument(b.id)
                        }
                        className="w-full text-left px-3 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-between text-xs cursor-pointer transition-colors"
                      >
                        <span className="text-[var(--text-primary)] truncate">{b.title}</span>
                        <span className="text-[var(--text-muted)] shrink-0">
                          {b.collection} · {formatRelativeDate(b.updatedAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Clean Writing Metrics Bar */}
      <div className="no-print px-5 py-2 bg-[var(--bg-surface)] border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
        <div className="flex items-center gap-4">
          <span>{liveMetrics.words.toLocaleString()} words</span>
          <span>{liveMetrics.characters.toLocaleString()} chars</span>
          <span>{liveMetrics.readingMinutes} min read</span>
          {liveMetrics.hasBengali && (
            <span className="text-[var(--accent-text)]">বাংলা Unicode Active</span>
          )}
        </div>
        <span className="hidden sm:inline text-[var(--text-muted)]">
          Updated {formatRelativeDate(doc.updatedAt)}
        </span>
      </div>
    </div>
  );
};
