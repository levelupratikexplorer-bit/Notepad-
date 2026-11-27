import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  Feather,
  FilePlus2,
  Folder as FolderIcon,
  FolderPlus,
  Hash,
  Home,
  Lightbulb,
  Lock,
  Network,
  NotebookPen,
  PanelLeftClose,
  ShieldCheck,
} from 'lucide-react';
import type {
  CollectionType,
  Folder,
  VaultDocument,
  WorkspaceMode,
} from '../types/vault';

const COLLECTION_ITEMS: {
  id: CollectionType;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'stories', label: 'Stories', sublabel: 'গল্প ও উপন্যাস', icon: BookOpen },
  { id: 'poetry', label: 'Poetry', sublabel: 'কবিতা ও ছন্দ', icon: Feather },
  { id: 'ideas', label: 'Ideas', sublabel: 'হঠাৎ আইডিয়া', icon: Lightbulb },
  { id: 'journal', label: 'Journal', sublabel: 'ডায়রি ও স্মৃতি', icon: NotebookPen },
];

interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  workspace: WorkspaceMode;
  onChangeWorkspace: (mode: WorkspaceMode) => void;
  documents: VaultDocument[];
  folders: Folder[];
  activeCollectionFilter: CollectionType | 'all';
  activeFolderFilter: string | null;
  activeTagFilter: string | null;
  showPrivateFolders: boolean;
  encryptionEnabled: boolean;
  onSelectCollection: (col: CollectionType | 'all') => void;
  onSelectFolder: (folderId: string | null) => void;
  onSelectTag: (tag: string | null) => void;
  onTogglePrivateFolders: () => void;
  onCreateFolder: (payload: {
    name: string;
    parentId: string | null;
    collection: CollectionType;
    isPrivate: boolean;
  }) => void;
  onNewDocument: (collection?: CollectionType, folderId?: string | null) => void;
  onOpenQuickIdea: () => void;
  onLockOrSecurity: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isCollapsed,
  onToggleCollapse,
  workspace,
  onChangeWorkspace,
  documents,
  folders,
  activeCollectionFilter,
  activeFolderFilter,
  activeTagFilter,
  showPrivateFolders,
  encryptionEnabled,
  onSelectCollection,
  onSelectFolder,
  onSelectTag,
  onTogglePrivateFolders,
  onCreateFolder,
  onNewDocument,
  onOpenQuickIdea,
  onLockOrSecurity,
}) => {
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    'folder-amar-golpo': true,
  });
  const [showNewFolderForm, setShowNewFolderForm] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderParent, setNewFolderParent] = useState<string>('');
  const [newFolderCollection, setNewFolderCollection] = useState<CollectionType>('stories');
  const [newFolderPrivate, setNewFolderPrivate] = useState(false);

  const visibleDocs = useMemo(
    () => documents.filter((d) => showPrivateFolders || !d.isPrivate),
    [documents, showPrivateFolders]
  );

  const collectionCounts = useMemo(() => {
    const counts: Record<CollectionType, number> = {
      stories: 0,
      poetry: 0,
      ideas: 0,
      journal: 0,
    };
    for (const d of visibleDocs) {
      counts[d.collection] = (counts[d.collection] || 0) + 1;
    }
    return counts;
  }, [visibleDocs]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of visibleDocs) {
      for (const t of d.tags) {
        map.set(t, (map.get(t) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [visibleDocs]);

  const toggleExpand = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    onCreateFolder({
      name: newFolderName.trim(),
      parentId: newFolderParent || null,
      collection: newFolderCollection,
      isPrivate: newFolderPrivate,
    });
    setNewFolderName('');
    setNewFolderParent('');
    setNewFolderPrivate(false);
    setShowNewFolderForm(false);
  };

  const renderFolderTree = (parentId: string | null, depth = 0) => {
    const branch = folders.filter(
      (f) => f.parentId === parentId && (showPrivateFolders || !f.isPrivate)
    );
    return branch.map((folder) => {
      const children = folders.filter(
        (f) => f.parentId === folder.id && (showPrivateFolders || !f.isPrivate)
      );
      const isExpanded = !!expandedFolders[folder.id];
      const isSelected = activeFolderFilter === folder.id && workspace === 'dashboard';
      const count = visibleDocs.filter((d) => d.folderId === folder.id).length;

      return (
        <div key={folder.id}>
          <div
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            className={`group flex items-center justify-between pr-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              isSelected
                ? 'bg-[#1C2521] text-[#74C69D] font-medium'
                : 'text-[#95A89E] hover:text-[#EEF3F0] hover:bg-white/[0.03]'
            }`}
            onClick={() => {
              onSelectFolder(folder.id);
              onChangeWorkspace('dashboard');
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {children.length > 0 ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(folder.id);
                  }}
                  className="p-0.5 text-[#64786E] hover:text-[#EEF3F0]"
                  aria-label="Toggle folder"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}
              <FolderIcon className="w-3.5 h-3.5 shrink-0 text-[#5FB388]/80" />
              <span className="truncate">{folder.name}</span>
              {folder.isPrivate && <Lock className="w-3 h-3 text-[#5FB388] shrink-0" />}
            </div>
            <span className="text-[11px] text-[#64786E] font-mono-tabular">{count}</span>
          </div>
          {children.length > 0 && isExpanded && renderFolderTree(folder.id, depth + 1)}
        </div>
      );
    });
  };

  if (isCollapsed) {
    return (
      <aside className="no-print w-14 shrink-0 bg-[#151C19] border-r border-white/[0.07] flex flex-col items-center py-4 justify-between">
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand Sidebar"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#95A89E] hover:text-[#74C69D] hover:bg-[#1C2521] transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#5FB388]" />
          </button>
          <div className="w-6 h-px bg-white/[0.08]" />
          {[
            { id: 'dashboard' as const, icon: Home, label: 'Dashboard' },
            { id: 'studio' as const, icon: BookOpen, label: 'Story Studio' },
            { id: 'split' as const, icon: Columns2, label: 'Split Editor' },
            { id: 'graph' as const, icon: Network, label: 'Graph View' },
            { id: 'security' as const, icon: ShieldCheck, label: 'Security & Backup' },
          ].map((nav) => {
            const Icon = nav.icon;
            const active = workspace === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                title={nav.label}
                onClick={() => onChangeWorkspace(nav.id)}
                className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1C2521] text-[#74C69D]'
                    : 'text-[#95A89E] hover:text-[#EEF3F0] hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => onNewDocument()}
            title="New Manuscript"
            className="w-9 h-9 rounded-lg bg-[#5FB388] text-[#0F1412] flex items-center justify-center hover:bg-[#74C69D] transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onLockOrSecurity}
            title={encryptionEnabled ? 'Lock Vault' : 'Vault Security'}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#95A89E] hover:text-[#74C69D] hover:bg-[#1C2521] transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="no-print w-[264px] shrink-0 bg-[#151C19] border-r border-white/[0.07] flex flex-col h-full select-none">
      {/* Brand Header */}
      <div className="px-4 py-4 border-b border-white/[0.07] flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            onSelectCollection('all');
            onSelectFolder(null);
            onSelectTag(null);
            onChangeWorkspace('dashboard');
          }}
          className="text-left cursor-pointer group"
        >
          <div className="font-editorial text-xl font-semibold tracking-wide text-[#F2F7F4] group-hover:text-[#74C69D] transition-colors">
            PRATIK&apos;S PEN
          </div>
          <div className="text-[11px] text-[#64786E]">Your Words. Your Vault.</div>
        </button>
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Collapse Sidebar"
          className="p-1.5 rounded-md text-[#64786E] hover:text-[#EEF3F0] hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Workspaces */}
        <div className="space-y-1">
          <div className="px-2.5 pb-1 text-[11px] font-medium text-[#64786E]">
            Workspaces
          </div>
          {[
            { id: 'dashboard' as const, label: 'Library & Dashboard', icon: Home },
            { id: 'studio' as const, label: 'Story Studio', icon: BookOpen },
            { id: 'split' as const, label: 'Multi-Pane Split', icon: Columns2 },
            { id: 'graph' as const, label: 'Knowledge Graph', icon: Network },
            { id: 'security' as const, label: 'Security & Backup', icon: ShieldCheck },
          ].map((item) => {
            const Icon = item.icon;
            const active = workspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeWorkspace(item.id)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#1C2521] text-[#74C69D]'
                    : 'text-[#95A89E] hover:text-[#EEF3F0] hover:bg-white/[0.03]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Collections */}
        <div className="space-y-1">
          <div className="px-2.5 pb-1 flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#64786E]">Collections</span>
            {activeCollectionFilter !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectCollection('all')}
                className="text-[11px] text-[#74C69D] hover:underline cursor-pointer"
              >
                All
              </button>
            )}
          </div>
          {COLLECTION_ITEMS.map((col) => {
            const Icon = col.icon;
            const active =
              activeCollectionFilter === col.id &&
              !activeFolderFilter &&
              !activeTagFilter &&
              workspace === 'dashboard';
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => {
                  onSelectCollection(col.id);
                  onChangeWorkspace('dashboard');
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1C2521] text-[#74C69D] font-medium'
                    : 'text-[#95A89E] hover:text-[#EEF3F0] hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-3.5 h-3.5 shrink-0 text-[#5FB388]/85" />
                  <span className="truncate">{col.label}</span>
                </div>
                <span className="text-[11px] text-[#64786E] font-mono-tabular">
                  {collectionCounts[col.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Folders */}
        <div className="space-y-1">
          <div className="px-2.5 pb-1 flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#64786E]">Folders</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePrivateFolders}
                title={showPrivateFolders ? 'Hide Private Folders' : 'Reveal Private Folders'}
                className="p-1 text-[#64786E] hover:text-[#74C69D] transition-colors cursor-pointer"
              >
                {showPrivateFolders ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowNewFolderForm(!showNewFolderForm)}
                title="Create New Folder"
                className="p-1 text-[#64786E] hover:text-[#74C69D] transition-colors cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {showNewFolderForm && (
            <form
              onSubmit={handleCreateFolderSubmit}
              className="mx-1 mb-2 p-2.5 rounded-lg bg-[#0F1412] border border-white/10 space-y-2"
            >
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name (e.g. নতুন গল্প)"
                className="w-full bg-[#151C19] border border-white/10 rounded px-2.5 py-1.5 text-xs text-[#EEF3F0] outline-none focus:border-[#5FB388]"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newFolderCollection}
                  onChange={(e) => setNewFolderCollection(e.target.value as CollectionType)}
                  className="bg-[#151C19] border border-white/10 rounded px-2 py-1 text-[11px] text-[#95A89E] outline-none"
                >
                  <option value="stories">Stories</option>
                  <option value="poetry">Poetry</option>
                  <option value="ideas">Ideas</option>
                  <option value="journal">Journal</option>
                </select>
                <select
                  value={newFolderParent}
                  onChange={(e) => setNewFolderParent(e.target.value)}
                  className="bg-[#151C19] border border-white/10 rounded px-2 py-1 text-[11px] text-[#95A89E] outline-none"
                >
                  <option value="">Root level</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      In: {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-[#95A89E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newFolderPrivate}
                  onChange={(e) => setNewFolderPrivate(e.target.checked)}
                  className="accent-[#5FB388]"
                />
                <span>Private Folder</span>
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewFolderForm(false)}
                  className="text-[11px] text-[#64786E] hover:text-[#EEF3F0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="text-[11px] font-semibold text-[#74C69D] hover:underline"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">{renderFolderTree(null)}</div>
        </div>

        {/* Tags */}
        {tagCounts.length > 0 && (
          <div className="space-y-1">
            <div className="px-2.5 pb-1 text-[11px] font-medium text-[#64786E]">Tags</div>
            <div className="space-y-0.5">
              {tagCounts.slice(0, 10).map(([tag, count]) => {
                const active = activeTagFilter === tag && workspace === 'dashboard';
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      onSelectTag(active ? null : tag);
                      onChangeWorkspace('dashboard');
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1C2521] text-[#74C69D] font-medium'
                        : 'text-[#95A89E] hover:text-[#EEF3F0] hover:bg-white/[0.03]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Hash className="w-3 h-3 text-[#64786E]" />
                      <span className="truncate">{tag}</span>
                    </span>
                    <span className="text-[11px] text-[#64786E] font-mono-tabular">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Footer Actions */}
      <div className="p-3 border-t border-white/[0.07] space-y-2">
        <button
          type="button"
          onClick={onOpenQuickIdea}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[#1C2521] hover:bg-[#232f2a] border border-white/[0.06] text-xs text-[#EEF3F0] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Lightbulb className="w-3.5 h-3.5 text-[#5FB388]" />
            <span>Quick Idea</span>
          </span>
          <span className="text-[10px] text-[#64786E] font-mono-tabular">Ctrl+Shift+I</span>
        </button>
        <button
          type="button"
          onClick={onLockOrSecurity}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-[#95A89E] hover:text-[#74C69D] hover:bg-white/[0.03] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Lock className="w-3.5 h-3.5" />
            <span>{encryptionEnabled ? 'Lock Vault Now' : 'Enable Vault Lock'}</span>
          </span>
          <span className="text-[10px] text-[#64786E]">
            {encryptionEnabled ? 'AES-GCM' : 'Setup'}
          </span>
        </button>
      </div>
    </aside>
  );
};
