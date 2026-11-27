import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Columns2,
  FileText,
  RotateCcw,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CollectionType, StoryProject, VaultDocument } from '../types/vault';
import { extractWikiLinks } from '../utils/textMetrics';

interface GraphViewProps {
  documents: VaultDocument[];
  stories: StoryProject[];
  showPrivateFolders: boolean;
  onOpenDocument: (docId: string) => void;
  onOpenSplit: (docId: string) => void;
  onOpenStory: (storyId: string) => void;
}

interface GraphNode {
  id: string;
  label: string;
  kind: 'story' | 'doc' | 'character';
  collection?: CollectionType;
  tags: string[];
  x: number;
  y: number;
  vx: number;
  vy: number;
  docId?: string;
  storyId?: string;
}

interface GraphEdge {
  source: string;
  target: string;
  reason: 'wiki' | 'story' | 'tag';
}

export const GraphView: React.FC<GraphViewProps> = ({
  documents,
  stories,
  showPrivateFolders,
  onOpenDocument,
  onOpenSplit,
  onOpenStory,
}) => {
  const [collectionFilter, setCollectionFilter] = useState<CollectionType | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [includeCharacters, setIncludeCharacters] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const dragRef = useRef<{ id: string; startX: number; startY: number } | null>(null);

  const visibleDocs = useMemo(
    () => documents.filter((d) => showPrivateFolders || !d.isPrivate),
    [documents, showPrivateFolders]
  );

  const allTags = useMemo(() => {
    const s = new Set<string>();
    visibleDocs.forEach((d) => d.tags.forEach((t) => s.add(t)));
    return Array.from(s).sort();
  }, [visibleDocs]);

  const { nodes, edges } = useMemo(() => {
    const builtNodes: GraphNode[] = [];
    const builtEdges: GraphEdge[] = [];

    const filteredDocs = visibleDocs.filter((d) => {
      if (collectionFilter !== 'all' && d.collection !== collectionFilter) return false;
      if (tagFilter !== 'all' && !d.tags.includes(tagFilter)) return false;
      return true;
    });

    stories.forEach((s, i) => {
      const angle = (i / Math.max(1, stories.length)) * Math.PI * 2;
      builtNodes.push({
        id: `story:${s.id}`,
        label: s.title,
        kind: 'story',
        tags: [],
        x: 420 + Math.cos(angle) * 140,
        y: 280 + Math.sin(angle) * 110,
        vx: 0,
        vy: 0,
        storyId: s.id,
      });

      if (includeCharacters) {
        s.characters.forEach((ch, ci) => {
          const cAngle = angle + (ci + 1) * 0.65;
          const charNodeId = `char:${ch.id}`;
          builtNodes.push({
            id: charNodeId,
            label: ch.name,
            kind: 'character',
            tags: [],
            x: 420 + Math.cos(cAngle) * 230,
            y: 280 + Math.sin(cAngle) * 180,
            vx: 0,
            vy: 0,
            storyId: s.id,
          });
          builtEdges.push({
            source: `story:${s.id}`,
            target: charNodeId,
            reason: 'story',
          });
        });
      }
    });

    filteredDocs.forEach((d, idx) => {
      const angle = (idx / Math.max(1, filteredDocs.length)) * Math.PI * 2 + 0.3;
      const radius = 190 + (idx % 3) * 45;
      builtNodes.push({
        id: `doc:${d.id}`,
        label: d.title || 'Untitled',
        kind: 'doc',
        collection: d.collection,
        tags: d.tags,
        x: 420 + Math.cos(angle) * radius,
        y: 280 + Math.sin(angle) * (radius * 0.72),
        vx: 0,
        vy: 0,
        docId: d.id,
        storyId: d.storyProjectId,
      });

      if (d.storyProjectId) {
        builtEdges.push({
          source: `doc:${d.id}`,
          target: `story:${d.storyProjectId}`,
          reason: 'story',
        });
      }
    });

    const nodeByLowerLabel = new Map<string, GraphNode>();
    builtNodes.forEach((n) => nodeByLowerLabel.set(n.label.toLowerCase(), n));

    filteredDocs.forEach((d) => {
      const links = extractWikiLinks(d.content);
      links.forEach((linkText) => {
        const lower = linkText.toLowerCase();
        const target =
          nodeByLowerLabel.get(lower) ||
          builtNodes.find((n) => n.label.toLowerCase().includes(lower));
        if (target && target.id !== `doc:${d.id}`) {
          builtEdges.push({
            source: `doc:${d.id}`,
            target: target.id,
            reason: 'wiki',
          });
        }
      });
    });

    for (let i = 0; i < filteredDocs.length; i++) {
      for (let j = i + 1; j < filteredDocs.length; j++) {
        const shared = filteredDocs[i].tags.filter((t) => filteredDocs[j].tags.includes(t));
        if (shared.length > 0) {
          builtEdges.push({
            source: `doc:${filteredDocs[i].id}`,
            target: `doc:${filteredDocs[j].id}`,
            reason: 'tag',
          });
        }
      }
    }

    for (let iter = 0; iter < 90; iter++) {
      for (let i = 0; i < builtNodes.length; i++) {
        for (let j = i + 1; j < builtNodes.length; j++) {
          const a = builtNodes[i];
          const b = builtNodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.max(18, Math.hypot(dx, dy));
          const repulse = 1800 / (dist * dist);
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      const byId = new Map(builtNodes.map((n) => [n.id, n]));
      builtEdges.forEach((e) => {
        const a = byId.get(e.source);
        const b = byId.get(e.target);
        if (!a || !b) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const targetDist = e.reason === 'wiki' ? 120 : 155;
        const pull = (dist - targetDist) * 0.02;
        const fx = (dx / dist) * pull;
        const fy = (dy / dist) * pull;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      });

      builtNodes.forEach((n) => {
        n.vx += (420 - n.x) * 0.006;
        n.vy += (280 - n.y) * 0.006;
        n.x = Math.max(60, Math.min(780, n.x + n.vx * 0.45));
        n.y = Math.max(50, Math.min(510, n.y + n.vy * 0.45));
        n.vx *= 0.6;
        n.vy *= 0.6;
      });
    }

    return { nodes: builtNodes, edges: builtEdges };
  }, [visibleDocs, stories, collectionFilter, tagFilter, includeCharacters]);

  useEffect(() => {
    const next: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n) => {
      next[n.id] = { x: n.x, y: n.y };
    });
    setPositions(next);
  }, [nodes]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id
    );
  }, [edges, selectedNode]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 840;
    const y = ((e.clientY - rect.top) / rect.height) * 560;
    setPositions((prev) => ({
      ...prev,
      [dragRef.current!.id]: {
        x: Math.max(40, Math.min(800, x)),
        y: Math.max(40, Math.min(520, y)),
      },
    }));
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      <div className="px-6 py-3.5 bg-[#151C19] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-semibold text-[#F2F7F4]">
            Knowledge Graph
          </h1>
          <p className="text-xs text-[#64786E]">
            Bidirectional [[wiki-links]], chapters, characters &amp; shared tags
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-[#0F1412] border border-white/[0.07] rounded-lg">
            {(['all', 'stories', 'poetry', 'ideas', 'journal'] as const).map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setCollectionFilter(col)}
                className={`px-2.5 py-1 text-xs rounded-md capitalize cursor-pointer whitespace-nowrap ${
                  collectionFilter === col
                    ? 'bg-[#1C2521] text-[#74C69D] font-medium'
                    : 'text-[#95A89E] hover:text-[#EEF3F0]'
                }`}
              >
                {col}
              </button>
            ))}
          </div>

          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="bg-[#0F1412] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-[#EEF3F0] outline-none"
          >
            <option value="all">All Tags</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-xs text-[#95A89E] cursor-pointer px-2">
            <input
              type="checkbox"
              checked={includeCharacters}
              onChange={(e) => setIncludeCharacters(e.target.checked)}
              className="accent-[#5FB388]"
            />
            <span>Characters</span>
          </label>

          <div className="flex items-center gap-1 border border-white/10 rounded-lg p-0.5 bg-[#0F1412]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}
              className="p-1.5 text-[#95A89E] hover:text-[#EEF3F0] cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="p-1.5 text-[#95A89E] hover:text-[#EEF3F0] cursor-pointer"
              title="Reset zoom"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))}
              className="p-1.5 text-[#95A89E] hover:text-[#EEF3F0] cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 bg-[#0F1412] relative overflow-hidden">
          {nodes.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-2">
              <p className="text-sm font-medium text-[#EEF3F0]">Knowledge Graph is Empty</p>
              <p className="text-xs text-[#64786E] max-w-md">
                As you create stories, chapters, notes, and [[wiki-links]], their connections will appear here automatically.
              </p>
            </div>
          ) : (
            <svg
              viewBox="0 0 840 560"
              className="w-full h-full select-none"
              onMouseMove={handleSvgMouseMove}
              onMouseUp={() => {
                dragRef.current = null;
              }}
              onMouseLeave={() => {
                dragRef.current = null;
              }}
            >
              <g transform={`translate(420 280) scale(${zoom}) translate(-420 -280)`}>
                {edges.map((edge, idx) => {
                  const a = positions[edge.source];
                  const b = positions[edge.target];
                  if (!a || !b) return null;
                  const isHighlighted =
                    selectedNode &&
                    (edge.source === selectedNode.id || edge.target === selectedNode.id);
                  return (
                    <line
                      key={`${edge.source}-${edge.target}-${idx}`}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={
                        isHighlighted
                          ? '#5FB388'
                          : edge.reason === 'wiki'
                          ? 'rgba(95, 179, 136, 0.35)'
                          : edge.reason === 'story'
                          ? 'rgba(255, 255, 255, 0.14)'
                          : 'rgba(255, 255, 255, 0.06)'
                      }
                      strokeWidth={isHighlighted ? 1.8 : 1}
                      strokeDasharray={edge.reason === 'tag' ? '3 3' : undefined}
                    />
                  );
                })}

                {nodes.map((node) => {
                  const pos = positions[node.id] || { x: node.x, y: node.y };
                  const isSelected = selectedNodeId === node.id;
                  const r = node.kind === 'story' ? 11 : node.kind === 'doc' ? 7.5 : 6;
                  const fill =
                    node.kind === 'story'
                      ? '#5FB388'
                      : node.kind === 'character'
                      ? '#95A89E'
                      : '#EEF3F0';

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      className="cursor-pointer"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = { id: node.id, startX: pos.x, startY: pos.y };
                        setSelectedNodeId(node.id);
                      }}
                    >
                      {isSelected && (
                        <circle
                          r={r + 6}
                          fill="none"
                          stroke="#5FB388"
                          strokeOpacity={0.5}
                          strokeWidth={1.5}
                        />
                      )}
                      <circle r={r} fill={fill} stroke="#0F1412" strokeWidth={2} />
                      <text
                        y={r + 14}
                        textAnchor="middle"
                        fill={isSelected ? '#74C69D' : '#BACAC1'}
                        fontSize="11"
                        fontFamily="'Plus Jakarta Sans', 'Noto Sans Bengali', sans-serif"
                      >
                        {node.label.length > 24 ? `${node.label.slice(0, 22)}…` : node.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}

          <div className="absolute bottom-4 left-4 bg-[#151C19]/90 border border-white/[0.08] rounded-lg px-3.5 py-2 flex items-center gap-4 text-[11px] text-[#95A89E]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#5FB388]" />
              <span>Story World</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EEF3F0]" />
              <span>Manuscript / Note</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#95A89E]" />
              <span>Character</span>
            </span>
          </div>
        </div>

        <aside className="w-full lg:w-80 shrink-0 bg-[#151C19] border-t lg:border-t-0 lg:border-l border-white/[0.07] p-5 overflow-y-auto space-y-5">
          {selectedNode ? (
            <>
              <div className="space-y-1.5">
                <div className="text-xs text-[#74C69D] capitalize flex items-center gap-1.5">
                  {selectedNode.kind === 'story' && <BookOpen className="w-3.5 h-3.5" />}
                  {selectedNode.kind === 'doc' && <FileText className="w-3.5 h-3.5" />}
                  {selectedNode.kind === 'character' && <User className="w-3.5 h-3.5" />}
                  <span>{selectedNode.kind}</span>
                </div>
                <h2 className="font-editorial text-2xl font-semibold text-[#F2F7F4]">
                  {selectedNode.label}
                </h2>
                {selectedNode.tags.length > 0 && (
                  <div className="text-xs text-[#95A89E]">
                    {selectedNode.tags.map((t) => `#${t}`).join(' · ')}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {selectedNode.docId && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(selectedNode.docId!)}
                      className="px-3.5 py-2 rounded-lg bg-[#5FB388] text-[#0F1412] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Open Manuscript</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenSplit(selectedNode.docId!)}
                      className="px-3 py-2 rounded-lg border border-white/10 hover:border-[#5FB388]/40 text-xs text-[#EEF3F0] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Columns2 className="w-3.5 h-3.5 text-[#5FB388]" />
                      <span>Split</span>
                    </button>
                  </>
                )}
                {selectedNode.kind !== 'doc' && selectedNode.storyId && (
                  <button
                    type="button"
                    onClick={() => onOpenStory(selectedNode.storyId!)}
                    className="px-3.5 py-2 rounded-lg bg-[#5FB388] text-[#0F1412] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Open in Story Studio</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="pt-4 border-t border-white/[0.07] space-y-2.5">
                <div className="text-xs font-medium text-[#95A89E]">
                  Connected Nodes ({connectedEdges.length})
                </div>
                {connectedEdges.length === 0 ? (
                  <p className="text-xs text-[#64786E]">
                    No direct connections yet. Insert [[Wiki Links]] or add tags to connect.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {connectedEdges.map((e, i) => {
                      const otherId =
                        e.source === selectedNode.id ? e.target : e.source;
                      const other = nodeMap.get(otherId);
                      if (!other) return null;
                      return (
                        <button
                          key={`${otherId}-${i}`}
                          type="button"
                          onClick={() => setSelectedNodeId(other.id)}
                          className="w-full text-left px-3 py-2 rounded-lg bg-[#0F1412] hover:bg-[#1C2521] border border-white/[0.06] flex items-center justify-between text-xs cursor-pointer"
                        >
                          <span className="text-[#EEF3F0] truncate">{other.label}</span>
                          <span className="text-[11px] text-[#64786E] shrink-0">
                            {e.reason === 'wiki'
                              ? '[[link]]'
                              : e.reason === 'story'
                              ? 'Story'
                              : '#tag'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col justify-center text-center space-y-2 py-12">
              <p className="text-sm font-medium text-[#EEF3F0]">Select a Graph Node</p>
              <p className="text-xs text-[#64786E]">
                Click or drag any node to inspect its bidirectional backlinks and open it directly in the editor.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
