import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Clock,
  FilePlus2,
  Globe2,
  Layers,
  MapPin,
  MessageSquareQuote,
  Plus,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type {
  DialogueEntry,
  PlotBeat,
  StoryCharacter,
  StoryLocation,
  StoryProject,
  TimelineEvent,
  VaultDocument,
  WorldRule,
} from '../types/vault';
import { formatRelativeDate } from '../utils/textMetrics';

type StudioTab =
  | 'overview'
  | 'plot'
  | 'characters'
  | 'locations'
  | 'timeline'
  | 'dialogue'
  | 'world';

interface StoryStudioViewProps {
  stories: StoryProject[];
  activeStoryId: string;
  documents: VaultDocument[];
  onSelectStory: (storyId: string) => void;
  onCreateStory: (payload: {
    title: string;
    subtitle: string;
    seriesName: string;
    genre: string;
    author: string;
  }) => void;
  onUpdateStory: (storyId: string, patch: Partial<StoryProject>) => void;
  onOpenDocument: (docId: string) => void;
  onCreateChapter: (storyId: string) => void;
}

const PALETTE_STYLES: Record<StoryProject['coverPalette'], string> = {
  gold: 'from-[#1D2D24] via-[#151E1A] to-[#0F1412]',
  crimson: 'from-[#2F1A1D] via-[#1D1517] to-[#0F1412]',
  emerald: 'from-[#163026] via-[#12201B] to-[#0F1412]',
  slate: 'from-[#1B242E] via-[#141A20] to-[#0F1412]',
};

export const StoryStudioView: React.FC<StoryStudioViewProps> = ({
  stories,
  activeStoryId,
  documents,
  onSelectStory,
  onCreateStory,
  onUpdateStory,
  onOpenDocument,
  onCreateChapter,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('overview');
  const [showNewStoryModal, setShowNewStoryModal] = useState(false);

  const [nsTitle, setNsTitle] = useState('');
  const [nsSubtitle, setNsSubtitle] = useState('');
  const [nsSeries, setNsSeries] = useState('Book I');
  const [nsGenre, setNsGenre] = useState('Literary Fiction');
  const [nsAuthor, setNsAuthor] = useState('');

  const [newBeatTitle, setNewBeatTitle] = useState('');
  const [newBeatAct, setNewBeatAct] = useState('Act I');
  const [newBeatSummary, setNewBeatSummary] = useState('');

  const [newCharName, setNewCharName] = useState('');
  const [newCharRole, setNewCharRole] = useState('');
  const [newCharTraits, setNewCharTraits] = useState('');
  const [newCharBio, setNewCharBio] = useState('');

  const [newLocName, setNewLocName] = useState('');
  const [newLocRegion, setNewLocRegion] = useState('');
  const [newLocAtmosphere, setNewLocAtmosphere] = useState('');
  const [newLocDesc, setNewLocDesc] = useState('');
  const [selectedLocId, setSelectedLocId] = useState<string | null>(null);

  const [newTlDate, setNewTlDate] = useState('');
  const [newTlTitle, setNewTlTitle] = useState('');
  const [newTlDesc, setNewTlDesc] = useState('');

  const [newDlgSpeaker, setNewDlgSpeaker] = useState('');
  const [newDlgLine, setNewDlgLine] = useState('');
  const [newDlgContext, setNewDlgContext] = useState('');

  const [newRuleCat, setNewRuleCat] = useState('Lore & History');
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');

  const story = useMemo(
    () => stories.find((s) => s.id === activeStoryId) || stories[0] || null,
    [stories, activeStoryId]
  );

  const storyChapters = useMemo(() => {
    if (!story) return [];
    return documents
      .filter((d) => d.storyProjectId === story.id)
      .sort((a, b) => (a.chapterNumber || 999) - (b.chapterNumber || 999));
  }, [documents, story]);

  const totalStoryWords = useMemo(
    () => storyChapters.reduce((sum, c) => sum + c.wordCount, 0),
    [storyChapters]
  );

  const handleCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !story) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateStory(story.id, { coverImage: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCharacterAvatarUpload = (
    charId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !story) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateStory(story.id, {
          characters: story.characters.map((c) =>
            c.id === charId ? { ...c, avatarImage: reader.result as string } : c
          ),
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateStorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nsTitle.trim()) return;
    onCreateStory({
      title: nsTitle.trim(),
      subtitle: nsSubtitle.trim(),
      seriesName: nsSeries.trim() || 'Standalone Novel',
      genre: nsGenre.trim() || 'Fiction',
      author: nsAuthor.trim() || 'Author',
    });
    setNsTitle('');
    setNsSubtitle('');
    setShowNewStoryModal(false);
  };

  const addBeat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !newBeatTitle.trim()) return;
    const beat: PlotBeat = {
      id: `beat-${Date.now()}`,
      act: newBeatAct.trim() || 'Act I',
      title: newBeatTitle.trim(),
      summary: newBeatSummary.trim(),
      status: 'Draft',
    };
    onUpdateStory(story.id, { plotBeats: [...story.plotBeats, beat] });
    setNewBeatTitle('');
    setNewBeatSummary('');
  };

  const addCharacter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !newCharName.trim()) return;
    const char: StoryCharacter = {
      id: `char-${Date.now()}`,
      name: newCharName.trim(),
      role: newCharRole.trim() || 'Supporting Character',
      traits: newCharTraits.trim(),
      bio: newCharBio.trim(),
      accentTone: '#5FB388',
    };
    onUpdateStory(story.id, { characters: [...story.characters, char] });
    setNewCharName('');
    setNewCharRole('');
    setNewCharTraits('');
    setNewCharBio('');
  };

  const addLocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !newLocName.trim()) return;
    const loc: StoryLocation = {
      id: `loc-${Date.now()}`,
      name: newLocName.trim(),
      region: newLocRegion.trim() || 'Unknown Region',
      atmosphere: newLocAtmosphere.trim(),
      description: newLocDesc.trim(),
      mapX: Math.floor(20 + Math.random() * 60),
      mapY: Math.floor(20 + Math.random() * 60),
    };
    onUpdateStory(story.id, { locations: [...story.locations, loc] });
    setSelectedLocId(loc.id);
    setNewLocName('');
    setNewLocRegion('');
    setNewLocAtmosphere('');
    setNewLocDesc('');
  };

  const addTimelineEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !newTlTitle.trim()) return;
    const ev: TimelineEvent = {
      id: `tl-${Date.now()}`,
      eraOrDate: newTlDate.trim() || 'Chapter Event',
      title: newTlTitle.trim(),
      description: newTlDesc.trim(),
    };
    onUpdateStory(story.id, { timelineEvents: [...story.timelineEvents, ev] });
    setNewTlDate('');
    setNewTlTitle('');
    setNewTlDesc('');
  };

  const addDialogue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !newDlgLine.trim()) return;
    const entry: DialogueEntry = {
      id: `dlg-${Date.now()}`,
      speaker: newDlgSpeaker.trim() || 'Unknown',
      line: newDlgLine.trim(),
      context: newDlgContext.trim(),
    };
    onUpdateStory(story.id, { dialogues: [...story.dialogues, entry] });
    setNewDlgSpeaker('');
    setNewDlgLine('');
    setNewDlgContext('');
  };

  const addWorldRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !newRuleTitle.trim()) return;
    const rule: WorldRule = {
      id: `rule-${Date.now()}`,
      category: newRuleCat.trim() || 'World Rule',
      title: newRuleTitle.trim(),
      description: newRuleDesc.trim(),
    };
    onUpdateStory(story.id, { worldRules: [...story.worldRules, rule] });
    setNewRuleTitle('');
    setNewRuleDesc('');
  };

  const activeLocation = story
    ? story.locations.find((l) => l.id === selectedLocId) || story.locations[0] || null
    : null;

  return (
    <div className="flex-1 overflow-y-auto px-6 lg:px-10 py-7 space-y-7">
      {!story ? (
        <div className="h-full flex items-center justify-center py-20">
          <div className="max-w-md text-center space-y-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-8">
            <BookOpen className="w-10 h-10 text-[var(--accent)] mx-auto" />
            <h2 className="font-editorial text-2xl font-semibold text-[var(--text-heading)]">
              Create Your First Story World
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              Story Studio organizes your novels and long stories with dedicated sections for Chapters, Plot beats, Characters, Locations, Timeline, Dialogue Bank, and World Building.
            </p>
            <button
              type="button"
              onClick={() => setShowNewStoryModal(true)}
              className="px-5 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>New Story Project</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Studio Project Selector Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs font-medium text-[var(--text-muted)]">Story World</span>
              <select
                value={story.id}
                onChange={(e) => onSelectStory(e.target.value)}
                className="bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2 text-sm font-medium text-[var(--text-primary)] outline-none"
              >
                {stories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowNewStoryModal(true)}
                className="px-3.5 py-2 rounded-lg border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>New Story Project</span>
              </button>
              <button
                type="button"
                onClick={() => onCreateChapter(story.id)}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Add Chapter</span>
              </button>
            </div>
          </div>

          {/* Series Showcase Banner */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-6 lg:p-7 flex flex-col md:flex-row gap-7 items-stretch">
            <div className="relative group w-40 h-56 shrink-0 rounded-xl overflow-hidden border border-[#5FB388]/30 mx-auto md:mx-0">
              {story.coverImage ? (
                <img
                  src={story.coverImage}
                  alt={story.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${
                    PALETTE_STYLES[story.coverPalette]
                  } p-4 flex flex-col justify-between`}
                >
                  <div className="text-[10px] tracking-widest uppercase text-[#74C69D]">
                    {story.seriesName}
                  </div>
                  <div>
                    <div className="font-editorial text-xl font-semibold text-[#F2F7F4] leading-snug">
                      {story.title}
                    </div>
                    <div className="w-8 h-px bg-[#5FB388]/60 my-2" />
                    <div className="text-[11px] text-[#95A89E]">{story.genre}</div>
                  </div>
                  <div className="text-xs text-[#D4E4DC] font-medium">{story.author}</div>
                </div>
              )}

              <label className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5 cursor-pointer text-xs text-[#EEF3F0]">
                <Upload className="w-4 h-4 text-[#5FB388]" />
                <span>Upload Cover</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[var(--accent-text)] font-medium">
                    {story.seriesName} · {story.genre}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(['emerald', 'gold', 'crimson', 'slate'] as const).map((pal) => (
                      <button
                        key={pal}
                        type="button"
                        onClick={() =>
                          onUpdateStory(story.id, { coverPalette: pal, coverImage: undefined })
                        }
                        title={`Cover theme: ${pal}`}
                        className={`w-4 h-4 rounded-full border cursor-pointer ${
                          story.coverPalette === pal && !story.coverImage
                            ? 'border-[var(--accent)] scale-110'
                            : 'border-[var(--border-strong)]'
                        } ${
                          pal === 'emerald'
                            ? 'bg-[#2E6B52]'
                            : pal === 'gold'
                            ? 'bg-[#5FB388]'
                            : pal === 'crimson'
                            ? 'bg-[#7A353E]'
                            : 'bg-[#41516B]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <h1 className="font-editorial text-3xl lg:text-4xl font-semibold text-[var(--text-heading)] mt-1">
                  {story.title}
                </h1>
                {story.subtitle && (
                  <p className="text-sm text-[var(--text-secondary)] mt-1">{story.subtitle}</p>
                )}

                <textarea
                  rows={3}
                  value={story.synopsis}
                  onChange={(e) => onUpdateStory(story.id, { synopsis: e.target.value })}
                  placeholder="Write your story premise or series synopsis..."
                  className="w-full mt-3 bg-[var(--bg-inset)] border border-[var(--border-hairline)] focus:border-[var(--accent)] rounded-lg p-3 text-xs sm:text-sm text-[var(--text-prose)] leading-relaxed outline-none resize-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2 text-xs text-[var(--text-secondary)] font-mono-tabular">
                <span>{storyChapters.length} Chapters</span>
                <span>{totalStoryWords.toLocaleString()} Words Drafted</span>
                <span>{story.characters.length} Characters</span>
                <span>{story.locations.length} Locations</span>
                <span>{story.plotBeats.length} Plot Beats</span>
              </div>
            </div>
          </div>

          {/* Story Studio Module Tabs */}
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl overflow-x-auto">
            {(
              [
                { id: 'overview', label: 'Chapters & Overview', icon: BookOpen },
                { id: 'plot', label: 'Plot', icon: Layers },
                { id: 'characters', label: 'Characters', icon: Users },
                { id: 'locations', label: 'Locations', icon: MapPin },
                { id: 'timeline', label: 'Timeline', icon: Clock },
                { id: 'dialogue', label: 'Dialogue Bank', icon: MessageSquareQuote },
                { id: 'world', label: 'World Building', icon: Globe2 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Overview & Chapters */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-editorial text-2xl font-semibold text-[var(--text-heading)]">
                  Manuscript Chapters
                </h2>
                <button
                  type="button"
                  onClick={() => onCreateChapter(story.id)}
                  className="text-xs text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Chapter</span>
                </button>
              </div>

              {storyChapters.length === 0 ? (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-10 text-center space-y-3">
                  <p className="text-sm text-[var(--text-secondary)]">
                    No chapters linked to this story yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => onCreateChapter(story.id)}
                    className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                  >
                    Draft Chapter 1
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {storyChapters.map((chap, idx) => (
                    <div
                      key={chap.id}
                      onClick={() => onOpenDocument(chap.id)}
                      className="group bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--accent)] rounded-xl p-5 flex items-center justify-between gap-4 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs text-[var(--accent-text)] font-mono-tabular">
                          Chapter {chap.chapterNumber || idx + 1}
                        </div>
                        <h3 className="font-editorial text-xl font-semibold text-[var(--text-heading)] mt-0.5 truncate group-hover:text-[var(--accent-text)] transition-colors">
                          {chap.title}
                        </h3>
                        <div className="text-xs text-[var(--text-muted)] mt-1 font-mono-tabular">
                          {chap.wordCount.toLocaleString()} words · Updated{' '}
                          {formatRelativeDate(chap.updatedAt)}
                        </div>
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] shrink-0" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Plot */}
          {activeTab === 'plot' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-3">
                {story.plotBeats.map((beat) => (
                  <div
                    key={beat.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[var(--accent-text)]">
                        {beat.act}
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          value={beat.status}
                          onChange={(e) =>
                            onUpdateStory(story.id, {
                              plotBeats: story.plotBeats.map((b) =>
                                b.id === beat.id
                                  ? { ...b, status: e.target.value as PlotBeat['status'] }
                                  : b
                              ),
                            })
                          }
                          className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] outline-none"
                        >
                          <option value="Draft">Draft</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Final">Final</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStory(story.id, {
                              plotBeats: story.plotBeats.filter((b) => b.id !== beat.id),
                            })
                          }
                          className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <h3 className="font-editorial text-xl font-semibold text-[var(--text-heading)]">
                      {beat.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                      {beat.summary}
                    </p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={addBeat}
                className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Add Plot Beat</h3>
                <input
                  type="text"
                  value={newBeatAct}
                  onChange={(e) => setNewBeatAct(e.target.value)}
                  placeholder="Act (e.g. Act II · Rising Action)"
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="text"
                  value={newBeatTitle}
                  onChange={(e) => setNewBeatTitle(e.target.value)}
                  placeholder="Beat title..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <textarea
                  rows={3}
                  value={newBeatSummary}
                  onChange={(e) => setNewBeatSummary(e.target.value)}
                  placeholder="Describe the turning point or scene..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-none"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                >
                  Add Plot Beat
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: Characters */}
          {activeTab === 'characters' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {story.characters.map((char) => (
                  <div
                    key={char.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start gap-4">
                        <label className="relative group w-16 h-16 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shrink-0 overflow-hidden flex items-center justify-center cursor-pointer">
                          {char.avatarImage ? (
                            <img
                              src={char.avatarImage}
                              alt={char.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="font-editorial text-2xl font-semibold text-[var(--accent-text)]">
                              {char.name.slice(0, 1)}
                            </span>
                          )}
                          <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <Upload className="w-3.5 h-3.5 text-[#5FB388]" />
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleCharacterAvatarUpload(char.id, e)}
                            className="hidden"
                          />
                        </label>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-editorial text-xl font-semibold text-[var(--text-heading)] truncate">
                              {char.name}
                            </h3>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStory(story.id, {
                                  characters: story.characters.filter((c) => c.id !== char.id),
                                })
                              }
                              className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="text-xs text-[var(--accent-text)]">{char.role}</div>
                        </div>
                      </div>

                      {char.traits && (
                        <div className="text-xs text-[var(--text-secondary)]">
                          <span className="text-[var(--text-muted)]">Traits: </span>
                          {char.traits}
                        </div>
                      )}
                      <p className="text-xs text-[var(--text-prose)] leading-relaxed">{char.bio}</p>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={addCharacter}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-3"
              >
                <div className="md:col-span-2 text-sm font-semibold text-[var(--text-primary)]">
                  Add Character Profile
                </div>
                <input
                  type="text"
                  value={newCharName}
                  onChange={(e) => setNewCharName(e.target.value)}
                  placeholder="Character Name (বাংলা বা ইংরেজি)..."
                  className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="text"
                  value={newCharRole}
                  onChange={(e) => setNewCharRole(e.target.value)}
                  placeholder="Role (e.g. Protagonist, Mentor)..."
                  className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="text"
                  value={newCharTraits}
                  onChange={(e) => setNewCharTraits(e.target.value)}
                  placeholder="Key traits..."
                  className="md:col-span-2 bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <textarea
                  rows={2}
                  value={newCharBio}
                  onChange={(e) => setNewCharBio(e.target.value)}
                  placeholder="Character backstory & motivation..."
                  className="md:col-span-2 bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-none"
                />
                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                  >
                    Add Character
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 4: Locations & Interactive Story Map */}
          {activeTab === 'locations' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Interactive Story Atlas
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      Click a location pin to inspect its atmosphere, or click anywhere on the atlas to reposition the selected pin
                    </p>
                  </div>
                </div>

                <div
                  onClick={(e) => {
                    if (!activeLocation) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
                    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
                    onUpdateStory(story.id, {
                      locations: story.locations.map((l) =>
                        l.id === activeLocation.id
                          ? {
                              ...l,
                              mapX: Math.max(8, Math.min(92, x)),
                              mapY: Math.max(10, Math.min(90, y)),
                            }
                          : l
                      ),
                    });
                  }}
                  className="relative h-80 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] overflow-hidden cursor-crosshair"
                >
                  <svg className="absolute inset-0 w-full h-full opacity-25 pointer-events-none">
                    <defs>
                      <pattern
                        id="atlas-grid"
                        width="40"
                        height="40"
                        patternUnits="userSpaceOnUse"
                      >
                        <path
                          d="M 40 0 L 0 0 0 40"
                          fill="none"
                          stroke="#5FB388"
                          strokeWidth="0.5"
                        />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#atlas-grid)" />
                    <circle
                      cx="50%"
                      cy="50%"
                      r="110"
                      fill="none"
                      stroke="#5FB388"
                      strokeDasharray="4 4"
                      strokeWidth="0.8"
                    />
                  </svg>

                  {story.locations.map((loc) => {
                    const selected = activeLocation?.id === loc.id;
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLocId(loc.id);
                        }}
                        style={{ left: `${loc.mapX}%`, top: `${loc.mapY}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer"
                      >
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center border transition-transform ${
                            selected
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--text-heading)] scale-110'
                              : 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border-[var(--accent)] hover:scale-105'
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </span>
                        <span className="mt-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[11px] text-[var(--text-primary)] whitespace-nowrap">
                          {loc.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeLocation && (
                  <div className="p-4 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h4 className="font-editorial text-xl font-semibold text-[var(--text-heading)]">
                        {activeLocation.name}
                      </h4>
                      <span className="text-xs text-[var(--accent-text)]">
                        {activeLocation.region}
                      </span>
                    </div>
                    {activeLocation.atmosphere && (
                      <div className="text-xs text-[var(--text-secondary)]">
                        Atmosphere: {activeLocation.atmosphere}
                      </div>
                    )}
                    <p className="text-xs text-[var(--text-prose)] leading-relaxed">
                      {activeLocation.description}
                    </p>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="space-y-2.5">
                  {story.locations.map((loc) => (
                    <div
                      key={loc.id}
                      onClick={() => setSelectedLocId(loc.id)}
                      className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                        activeLocation?.id === loc.id
                          ? 'bg-[var(--bg-elevated)] border-[var(--accent)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-[var(--text-primary)]">
                          {loc.name}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateStory(story.id, {
                              locations: story.locations.filter((l) => l.id !== loc.id),
                            });
                          }}
                          className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5">{loc.region}</div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={addLocation}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Add Story Location
                  </div>
                  <input
                    type="text"
                    value={newLocName}
                    onChange={(e) => setNewLocName(e.target.value)}
                    placeholder="Location Name..."
                    className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <input
                    type="text"
                    value={newLocRegion}
                    onChange={(e) => setNewLocRegion(e.target.value)}
                    placeholder="Region / City..."
                    className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <input
                    type="text"
                    value={newLocAtmosphere}
                    onChange={(e) => setNewLocAtmosphere(e.target.value)}
                    placeholder="Sensory atmosphere..."
                    className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <textarea
                    rows={2}
                    value={newLocDesc}
                    onChange={(e) => setNewLocDesc(e.target.value)}
                    placeholder="Description..."
                    className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none resize-none"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                  >
                    Place on Atlas
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 5: Timeline */}
          {activeTab === 'timeline' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-3">
                {story.timelineEvents.map((ev, idx) => (
                  <div
                    key={ev.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-mono-tabular text-[var(--accent-text)]">
                        {String(idx + 1).padStart(2, '0')}. {ev.eraOrDate}
                      </div>
                      <h4 className="font-editorial text-xl font-semibold text-[var(--text-heading)]">
                        {ev.title}
                      </h4>
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                        {ev.description}
                      </p>
                      {ev.linkedDocId && (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(ev.linkedDocId!)}
                          className="text-xs text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 pt-1 cursor-pointer"
                        >
                          <span>Open Linked Chapter</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStory(story.id, {
                          timelineEvents: story.timelineEvents.filter((t) => t.id !== ev.id),
                        })
                      }
                      className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={addTimelineEvent}
                className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Add Chronology Event
                </h3>
                <input
                  type="text"
                  value={newTlDate}
                  onChange={(e) => setNewTlDate(e.target.value)}
                  placeholder="Date / Era..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                />
                <input
                  type="text"
                  value={newTlTitle}
                  onChange={(e) => setNewTlTitle(e.target.value)}
                  placeholder="Event title..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                />
                <textarea
                  rows={3}
                  value={newTlDesc}
                  onChange={(e) => setNewTlDesc(e.target.value)}
                  placeholder="What happens in this moment..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none resize-none"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                >
                  Add to Timeline
                </button>
              </form>
            </div>
          )}

          {/* TAB 6: Dialogue Bank */}
          {activeTab === 'dialogue' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-4">
                {story.dialogues.map((dlg) => (
                  <div
                    key={dlg.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--accent-text)]">
                        {dlg.speaker}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStory(story.id, {
                            dialogues: story.dialogues.filter((d) => d.id !== dlg.id),
                          })
                        }
                        className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <blockquote className="font-editorial text-xl italic text-[var(--text-heading)] leading-relaxed">
                      “{dlg.line}”
                    </blockquote>
                    {dlg.context && (
                      <div className="text-xs text-[var(--text-muted)]">{dlg.context}</div>
                    )}
                  </div>
                ))}
              </div>

              <form
                onSubmit={addDialogue}
                className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Save Dialogue Line
                </h3>
                <input
                  type="text"
                  value={newDlgSpeaker}
                  onChange={(e) => setNewDlgSpeaker(e.target.value)}
                  placeholder="Speaker name..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                />
                <textarea
                  rows={3}
                  value={newDlgLine}
                  onChange={(e) => setNewDlgLine(e.target.value)}
                  placeholder="Memorable dialogue line (বাংলা / English)..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none resize-none"
                />
                <input
                  type="text"
                  value={newDlgContext}
                  onChange={(e) => setNewDlgContext(e.target.value)}
                  placeholder="Scene context..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                >
                  Save to Dialogue Bank
                </button>
              </form>
            </div>
          )}

          {/* TAB 7: World Building */}
          {activeTab === 'world' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4 h-fit">
                {story.worldRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--accent-text)]">{rule.category}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStory(story.id, {
                            worldRules: story.worldRules.filter((r) => r.id !== rule.id),
                          })
                        }
                        className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <h4 className="font-editorial text-xl font-semibold text-[var(--text-heading)]">
                      {rule.title}
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {rule.description}
                    </p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={addWorldRule}
                className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Add World-Building Rule
                </h3>
                <input
                  type="text"
                  value={newRuleCat}
                  onChange={(e) => setNewRuleCat(e.target.value)}
                  placeholder="Category (History, Politics, Magic)..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                />
                <input
                  type="text"
                  value={newRuleTitle}
                  onChange={(e) => setNewRuleTitle(e.target.value)}
                  placeholder="Rule or lore title..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                />
                <textarea
                  rows={3}
                  value={newRuleDesc}
                  onChange={(e) => setNewRuleDesc(e.target.value)}
                  placeholder="Describe how this rule governs your story world..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none resize-none"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                >
                  Add World Rule
                </button>
              </form>
            </div>
          )}
        </>
      )}

      {/* New Story Project Modal */}
      {showNewStoryModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowNewStoryModal(false)}
        >
          <form
            onSubmit={handleCreateStorySubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-editorial text-2xl font-semibold text-[var(--text-heading)]">
              New Story Studio Project
            </h3>
            <input
              type="text"
              autoFocus
              value={nsTitle}
              onChange={(e) => setNsTitle(e.target.value)}
              placeholder="Story or Novel Title..."
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
            <input
              type="text"
              value={nsSubtitle}
              onChange={(e) => setNsSubtitle(e.target.value)}
              placeholder="Subtitle or logline..."
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={nsSeries}
                onChange={(e) => setNsSeries(e.target.value)}
                placeholder="Series Name"
                className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
              />
              <input
                type="text"
                value={nsGenre}
                onChange={(e) => setNsGenre(e.target.value)}
                placeholder="Genre"
                className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
              />
            </div>
            <input
              type="text"
              value={nsAuthor}
              onChange={(e) => setNsAuthor(e.target.value)}
              placeholder="Author Name"
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
            />
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowNewStoryModal(false)}
                className="px-4 py-2 text-xs text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
              >
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
