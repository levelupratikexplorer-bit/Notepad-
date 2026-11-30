import React, { useState } from 'react';
import { Check, Eraser, Palette } from 'lucide-react';
import {
  HIGHLIGHT_PRESETS,
  type HighlightChoice,
  normalizeHexColor,
} from '../utils/textHighlight';

interface HighlightPalettePopoverProps {
  activeColor?: string | null;
  lastUsedChoice: HighlightChoice;
  recentChoices: HighlightChoice[];
  canRemove: boolean;
  onSelectColor: (choice: HighlightChoice) => void;
  onRemoveHighlight: () => void;
  onClose?: () => void;
  align?: 'left' | 'right';
}

export const HighlightPalettePopover: React.FC<HighlightPalettePopoverProps> = ({
  activeColor,
  lastUsedChoice,
  recentChoices,
  canRemove,
  onSelectColor,
  onRemoveHighlight,
  onClose,
  align = 'left',
}) => {
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const [customHex, setCustomHex] = useState<string>(
    normalizeHexColor(activeColor) || lastUsedChoice.hex || '#FFEA38'
  );

  const currentHex = normalizeHexColor(activeColor);
  const displayLabel =
    hoveredName ||
    HIGHLIGHT_PRESETS.find((p) => p.hex.toUpperCase() === currentHex)?.name ||
    (currentHex ? `Custom ${currentHex}` : lastUsedChoice.name || 'Choose highlight');

  return (
    <div
      data-highlight-popover="true"
      onMouseDown={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (tag !== 'INPUT') {
          e.preventDefault();
        }
      }}
      className={`w-64 bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] rounded-xl shadow-2xl p-3 z-50 space-y-2.5 text-left ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
    >
      {/* Header with dynamic hovered color name */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--text-heading)] truncate">
          {displayLabel}
        </span>
        {onClose && (
          <span className="text-[10px] font-mono-tabular text-[var(--text-muted)] shrink-0">
            Ctrl+Shift+H
          </span>
        )}
      </div>

      {/* Recently Used Colors */}
      {recentChoices.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Recently Used
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {recentChoices.map((choice) => {
              const isSelected = currentHex === choice.hex.toUpperCase();
              return (
                <button
                  key={`recent-${choice.hex}`}
                  type="button"
                  onMouseEnter={() => setHoveredName(choice.name || choice.hex)}
                  onMouseLeave={() => setHoveredName(null)}
                  onClick={() => onSelectColor(choice)}
                  title={choice.name || choice.hex}
                  aria-label={`Highlight ${choice.name || choice.hex}`}
                  style={{ backgroundColor: choice.hex }}
                  className={`w-6 h-6 rounded-md border transition-transform hover:scale-110 flex items-center justify-center cursor-pointer shadow-xs ${
                    isSelected
                      ? 'border-[var(--text-heading)] ring-2 ring-[var(--accent)]'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3 text-[#111D17] stroke-[2.75]" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 14 Curated Palette Colors */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          Highlight Colors
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {HIGHLIGHT_PRESETS.map((preset) => {
            const isSelected = currentHex === preset.hex.toUpperCase();
            return (
              <button
                key={preset.id}
                type="button"
                onMouseEnter={() => setHoveredName(preset.name)}
                onMouseLeave={() => setHoveredName(null)}
                onClick={() =>
                  onSelectColor({
                    hex: preset.hex,
                    presetId: preset.id,
                    name: preset.name,
                  })
                }
                title={preset.name}
                aria-label={`Highlight ${preset.name}`}
                style={{
                  backgroundImage: `linear-gradient(180deg, ${preset.lightTop} 0%, ${preset.lightBottom} 100%)`,
                }}
                className={`w-7 h-7 rounded-lg border transition-transform hover:scale-110 flex items-center justify-center cursor-pointer shadow-xs ${
                  isSelected
                    ? 'border-[var(--text-heading)] ring-2 ring-[var(--accent)]'
                    : 'border-black/15 dark:border-white/20'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5 text-[#111D17] stroke-[2.75]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Color Picker + Remove Highlight Action */}
      <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
        <label
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          title="Pick any custom highlight color"
        >
          <Palette className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span>Custom</span>
          <input
            type="color"
            value={customHex}
            onChange={(e) => {
              const nextHex = normalizeHexColor(e.target.value) || '#FFEA38';
              setCustomHex(nextHex);
              onSelectColor({ hex: nextHex, name: `Custom ${nextHex}` });
            }}
            className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer rounded overflow-hidden"
            aria-label="Custom highlight color"
          />
        </label>

        <button
          type="button"
          disabled={!canRemove}
          onClick={onRemoveHighlight}
          title={canRemove ? 'Remove highlight (keeps text)' : 'Select highlighted text to remove'}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
            canRemove
              ? 'bg-[var(--bg-elevated)] hover:bg-red-500/15 text-[var(--text-primary)] hover:text-red-500 cursor-pointer'
              : 'text-[var(--text-muted)] opacity-50 cursor-not-allowed'
          }`}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span>Remove</span>
        </button>
      </div>
    </div>
  );
};
