import React, { useState } from 'react';
import { Lightbulb, Sparkles, X } from 'lucide-react';
import type { StoryProject } from '../types/vault';

interface QuickIdeaModalProps {
  isOpen: boolean;
  onClose: () => void;
  stories: StoryProject[];
  onSaveIdea: (payload: {
    title: string;
    content: string;
    tags: string[];
    attachStoryId?: string;
    convertToStory?: boolean;
  }) => void;
}

export const QuickIdeaModal: React.FC<QuickIdeaModalProps> = ({
  isOpen,
  onClose,
  stories,
  onSaveIdea,
}) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsText, setTagsText] = useState('idea');
  const [attachStoryId, setAttachStoryId] = useState<string>('');
  const [convertToStory, setConvertToStory] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !body.trim()) return;
    const parsedTags = tagsText
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);

    const htmlContent = body
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => `<p>${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
      .join('');

    onSaveIdea({
      title: title.trim() || 'Untitled Spark',
      content: htmlContent || '<p></p>',
      tags: parsedTags,
      attachStoryId: attachStoryId || undefined,
      convertToStory,
    });

    setTitle('');
    setBody('');
    setTagsText('idea');
    setAttachStoryId('');
    setConvertToStory(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <Lightbulb className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Quick Idea Capture
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="হঠাৎ মাথায় আসা আইডিয়া বা গল্পের শিরোনাম..."
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>

          <div>
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write your plot spark, dialogue line, or [[Wiki Link]] in Bengali or English..."
              className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none resize-none leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Tags</label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="thriller, bengali"
                className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                Attach to Story
              </label>
              <select
                value={attachStoryId}
                onChange={(e) => setAttachStoryId(e.target.value)}
                className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] focus:border-[var(--accent)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
              >
                <option value="">Standalone Idea</option>
                {stories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={convertToStory}
              onChange={(e) => setConvertToStory(e.target.checked)}
              className="accent-[var(--accent)] rounded"
            />
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Convert immediately into a new Story Studio project</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors cursor-pointer"
            >
              Save to Vault
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
