export interface HighlightColorPreset {
  id: string;
  name: string;
  hex: string;
  /** Light-mode vivid highlighter fill top/bottom + subtle underline edge */
  lightTop: string;
  lightBottom: string;
  lightEdge: string;
  /** Dark-mode contrast-safe luminous fill top/bottom + glow edge */
  darkTop: string;
  darkBottom: string;
  darkEdge: string;
}

export const HIGHLIGHT_PRESETS: HighlightColorPreset[] = [
  {
    id: 'bright-yellow',
    name: 'Bright Yellow',
    hex: '#FFEA38',
    lightTop: '#FFF15C',
    lightBottom: '#FFE629',
    lightEdge: 'rgba(217, 178, 0, 0.45)',
    darkTop: 'rgba(255, 234, 56, 0.34)',
    darkBottom: 'rgba(255, 220, 20, 0.26)',
    darkEdge: 'rgba(255, 234, 56, 0.72)',
  },
  {
    id: 'lemon-yellow',
    name: 'Lemon Yellow',
    hex: '#F0FA55',
    lightTop: '#F5FD72',
    lightBottom: '#E9F63D',
    lightEdge: 'rgba(186, 202, 12, 0.42)',
    darkTop: 'rgba(240, 250, 85, 0.32)',
    darkBottom: 'rgba(220, 235, 55, 0.24)',
    darkEdge: 'rgba(240, 250, 85, 0.70)',
  },
  {
    id: 'soft-yellow',
    name: 'Soft Yellow',
    hex: '#FEF09F',
    lightTop: '#FFF5B8',
    lightBottom: '#FCE883',
    lightEdge: 'rgba(214, 184, 58, 0.36)',
    darkTop: 'rgba(254, 240, 159, 0.30)',
    darkBottom: 'rgba(245, 224, 118, 0.22)',
    darkEdge: 'rgba(254, 240, 159, 0.65)',
  },
  {
    id: 'orange',
    name: 'Orange',
    hex: '#FFB347',
    lightTop: '#FFC266',
    lightBottom: '#FFA52E',
    lightEdge: 'rgba(218, 116, 12, 0.40)',
    darkTop: 'rgba(255, 179, 71, 0.36)',
    darkBottom: 'rgba(245, 148, 35, 0.27)',
    darkEdge: 'rgba(255, 179, 71, 0.74)',
  },
  {
    id: 'coral',
    name: 'Coral',
    hex: '#FF9A8B',
    lightTop: '#FFACA0',
    lightBottom: '#FF8A78',
    lightEdge: 'rgba(214, 82, 66, 0.38)',
    darkTop: 'rgba(255, 138, 120, 0.36)',
    darkBottom: 'rgba(245, 110, 92, 0.27)',
    darkEdge: 'rgba(255, 154, 139, 0.74)',
  },
  {
    id: 'pink',
    name: 'Pink',
    hex: '#FF9CE3',
    lightTop: '#FFB2E9',
    lightBottom: '#FF87DC',
    lightEdge: 'rgba(209, 64, 168, 0.38)',
    darkTop: 'rgba(255, 135, 220, 0.35)',
    darkBottom: 'rgba(240, 105, 198, 0.26)',
    darkEdge: 'rgba(255, 156, 227, 0.74)',
  },
  {
    id: 'rose',
    name: 'Rose',
    hex: '#FFA8BE',
    lightTop: '#FFBCCB',
    lightBottom: '#FF96B0',
    lightEdge: 'rgba(205, 68, 108, 0.38)',
    darkTop: 'rgba(255, 145, 174, 0.36)',
    darkBottom: 'rgba(242, 112, 146, 0.26)',
    darkEdge: 'rgba(255, 168, 190, 0.74)',
  },
  {
    id: 'lavender',
    name: 'Lavender',
    hex: '#DAC2FF',
    lightTop: '#E5D3FF',
    lightBottom: '#CEB0FF',
    lightEdge: 'rgba(134, 92, 214, 0.36)',
    darkTop: 'rgba(196, 162, 255, 0.35)',
    darkBottom: 'rgba(176, 136, 248, 0.26)',
    darkEdge: 'rgba(218, 194, 255, 0.74)',
  },
  {
    id: 'purple',
    name: 'Purple',
    hex: '#C69BFF',
    lightTop: '#D4B3FF',
    lightBottom: '#B884FF',
    lightEdge: 'rgba(124, 62, 218, 0.40)',
    darkTop: 'rgba(184, 132, 255, 0.38)',
    darkBottom: 'rgba(162, 104, 246, 0.28)',
    darkEdge: 'rgba(198, 155, 255, 0.76)',
  },
  {
    id: 'sky-blue',
    name: 'Sky Blue',
    hex: '#8CD8FF',
    lightTop: '#A6E1FF',
    lightBottom: '#78CEFF',
    lightEdge: 'rgba(32, 136, 204, 0.38)',
    darkTop: 'rgba(116, 204, 255, 0.35)',
    darkBottom: 'rgba(84, 184, 245, 0.26)',
    darkEdge: 'rgba(140, 216, 255, 0.74)',
  },
  {
    id: 'cyan',
    name: 'Cyan',
    hex: '#67F0F7',
    lightTop: '#8CF5FA',
    lightBottom: '#4CE9F2',
    lightEdge: 'rgba(12, 164, 178, 0.40)',
    darkTop: 'rgba(72, 232, 242, 0.34)',
    darkBottom: 'rgba(42, 210, 224, 0.25)',
    darkEdge: 'rgba(103, 240, 247, 0.74)',
  },
  {
    id: 'mint-green',
    name: 'Mint Green',
    hex: '#84F5C5',
    lightTop: '#9FF8D2',
    lightBottom: '#6CEFB8',
    lightEdge: 'rgba(22, 166, 108, 0.38)',
    darkTop: 'rgba(98, 236, 178, 0.33)',
    darkBottom: 'rgba(66, 214, 152, 0.24)',
    darkEdge: 'rgba(132, 245, 197, 0.72)',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    hex: '#6AE8A6',
    lightTop: '#88F0B8',
    lightBottom: '#52DF95',
    lightEdge: 'rgba(18, 154, 88, 0.40)',
    darkTop: 'rgba(82, 224, 150, 0.35)',
    darkBottom: 'rgba(54, 198, 124, 0.26)',
    darkEdge: 'rgba(106, 232, 166, 0.74)',
  },
  {
    id: 'lime-green',
    name: 'Lime Green',
    hex: '#BFFA55',
    lightTop: '#CEFC77',
    lightBottom: '#B0F538',
    lightEdge: 'rgba(106, 178, 14, 0.40)',
    darkTop: 'rgba(182, 248, 72, 0.32)',
    darkBottom: 'rgba(156, 230, 42, 0.24)',
    darkEdge: 'rgba(191, 250, 85, 0.72)',
  },
];

export const PRESET_MAP = new Map<string, HighlightColorPreset>(
  HIGHLIGHT_PRESETS.map((p) => [p.id, p])
);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const RECENT_COLORS_STORAGE_KEY = 'pratiks_pen_recent_highlights_v1';
const LAST_COLOR_STORAGE_KEY = 'pratiks_pen_last_highlight_v1';
const MAX_RECENT_COLORS = 7;

export interface HighlightChoice {
  hex: string;
  presetId?: string;
  name?: string;
}

export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (HEX_COLOR_RE.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const shortMatch = trimmed.match(/^#([0-9a-fA-F]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  if (rgbMatch) {
    const r = Math.max(0, Math.min(255, Number(rgbMatch[1]))).toString(16).padStart(2, '0');
    const g = Math.max(0, Math.min(255, Number(rgbMatch[2]))).toString(16).padStart(2, '0');
    const b = Math.max(0, Math.min(255, Number(rgbMatch[3]))).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`.toUpperCase();
  }
  return null;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex) || '#FFEA38';
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

function relativeLuminance(r: number, g: number, b: number): number {
  const lin = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function mixRgb(
  fg: { r: number; g: number; b: number },
  bg: { r: number; g: number; b: number },
  fgWeight: number
): string {
  const r = Math.round(fg.r * fgWeight + bg.r * (1 - fgWeight));
  const g = Math.round(fg.g * fgWeight + bg.g * (1 - fgWeight));
  const b = Math.round(fg.b * fgWeight + bg.b * (1 - fgWeight));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Generates guaranteed high-contrast inline CSS variable styles for any preset or custom hex color
 * so the highlight sits cleanly BEHIND text in both Light Mode (#18241E) and Dark Mode (#EEF3F0),
 * never fading or washing out the text itself.
 */
export function buildHighlightInlineStyle(hex: string, presetId?: string | null): string {
  const normalizedHex = normalizeHexColor(hex) || HIGHLIGHT_PRESETS[0].hex;
  const preset = presetId ? PRESET_MAP.get(presetId) : undefined;

  if (preset) {
    return [
      `--hl-l-top: ${preset.lightTop}`,
      `--hl-l-bot: ${preset.lightBottom}`,
      `--hl-l-edge: ${preset.lightEdge}`,
      `--hl-d-top: ${preset.darkTop}`,
      `--hl-d-bot: ${preset.darkBottom}`,
      `--hl-d-edge: ${preset.darkEdge}`,
    ].join('; ');
  }

  const rgb = hexToRgb(normalizedHex);
  const lum = relativeLuminance(rgb.r, rgb.g, rgb.b);
  const paperWhite = { r: 255, g: 255, b: 255 };

  // Ensure Light-mode ink (#18241E) always keeps > 7:1 contrast even if user picks a dark custom color
  let lightWeight = 0.88;
  if (lum < 0.22) lightWeight = 0.28;
  else if (lum < 0.40) lightWeight = 0.44;
  else if (lum < 0.58) lightWeight = 0.68;

  const lightTop = mixRgb(rgb, paperWhite, Math.max(0.22, lightWeight - 0.08));
  const lightBottom = mixRgb(rgb, paperWhite, lightWeight);
  const lightEdge = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.42)`;

  // Ensure Dark-mode ink (#EEF3F0) keeps high contrast even if user picks a neon/white custom color
  const darkAlphaTop = lum > 0.65 ? 0.32 : lum > 0.35 ? 0.38 : 0.48;
  const darkAlphaBot = Math.max(0.22, darkAlphaTop - 0.09);
  const darkTop = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${darkAlphaTop})`;
  const darkBottom = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${darkAlphaBot})`;
  const darkEdge = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.74)`;

  return [
    `--hl-l-top: ${lightTop}`,
    `--hl-l-bot: ${lightBottom}`,
    `--hl-l-edge: ${lightEdge}`,
    `--hl-d-top: ${darkTop}`,
    `--hl-d-bot: ${darkBottom}`,
    `--hl-d-edge: ${darkEdge}`,
  ].join('; ');
}

export function findPresetByHex(hex: string): HighlightColorPreset | undefined {
  const norm = normalizeHexColor(hex);
  if (!norm) return undefined;
  return HIGHLIGHT_PRESETS.find((p) => p.hex.toUpperCase() === norm);
}

export function loadLastHighlightChoice(): HighlightChoice {
  try {
    const raw = localStorage.getItem(LAST_COLOR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as HighlightChoice;
      const hex = normalizeHexColor(parsed.hex);
      if (hex) {
        const preset = parsed.presetId ? PRESET_MAP.get(parsed.presetId) : findPresetByHex(hex);
        return {
          hex: preset ? preset.hex : hex,
          presetId: preset?.id,
          name: preset?.name || parsed.name || hex,
        };
      }
    }
  } catch {
    // Ignore storage access issues
  }
  return {
    hex: HIGHLIGHT_PRESETS[0].hex,
    presetId: HIGHLIGHT_PRESETS[0].id,
    name: HIGHLIGHT_PRESETS[0].name,
  };
}

export function saveLastHighlightChoice(choice: HighlightChoice): void {
  try {
    localStorage.setItem(LAST_COLOR_STORAGE_KEY, JSON.stringify(choice));
  } catch {
    // Ignore storage access issues
  }
}

export function loadRecentHighlightChoices(): HighlightChoice[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as HighlightChoice[];
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const valid: HighlightChoice[] = [];
    for (const item of arr) {
      const hex = normalizeHexColor(item?.hex);
      if (!hex || seen.has(hex)) continue;
      seen.add(hex);
      const preset = item?.presetId ? PRESET_MAP.get(item.presetId) : findPresetByHex(hex);
      valid.push({
        hex: preset ? preset.hex : hex,
        presetId: preset?.id,
        name: preset?.name || item?.name || hex,
      });
    }
    return valid.slice(0, MAX_RECENT_COLORS);
  } catch {
    return [];
  }
}

export function recordRecentHighlightChoice(choice: HighlightChoice): HighlightChoice[] {
  const hex = normalizeHexColor(choice.hex) || HIGHLIGHT_PRESETS[0].hex;
  const preset = choice.presetId ? PRESET_MAP.get(choice.presetId) : findPresetByHex(hex);
  const normalized: HighlightChoice = {
    hex: preset ? preset.hex : hex,
    presetId: preset?.id,
    name: preset?.name || choice.name || hex,
  };
  const current = loadRecentHighlightChoices().filter((c) => c.hex.toUpperCase() !== normalized.hex);
  const next = [normalized, ...current].slice(0, MAX_RECENT_COLORS);
  try {
    localStorage.setItem(RECENT_COLORS_STORAGE_KEY, JSON.stringify(next));
    saveLastHighlightChoice(normalized);
  } catch {
    // Ignore storage access issues
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* Non-Destructive Inline DOM Range Highlighting Engine                        */
/* -------------------------------------------------------------------------- */

function isInsideNonTextWidget(node: Node): boolean {
  let cur: Node | null = node;
  while (cur) {
    if (cur instanceof HTMLElement) {
      if (
        cur.classList.contains('ink-image-block') ||
        cur.classList.contains('ink-image-row') ||
        cur.tagName === 'FIGURE' ||
        cur.tagName === 'FIGCAPTION'
      ) {
        return true;
      }
    }
    cur = cur.parentNode;
  }
  return false;
}

function getClosestHighlightMark(node: Node | null, editorRoot: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== editorRoot) {
    if (
      cur instanceof HTMLElement &&
      cur.tagName === 'MARK' &&
      cur.classList.contains('ink-highlight')
    ) {
      return cur;
    }
    cur = cur.parentNode;
  }
  return null;
}

function createHighlightMarkElement(choice: HighlightChoice): HTMLElement {
  const mark = document.createElement('mark');
  const hex = normalizeHexColor(choice.hex) || HIGHLIGHT_PRESETS[0].hex;
  const preset = choice.presetId ? PRESET_MAP.get(choice.presetId) : findPresetByHex(hex);
  mark.className = 'ink-highlight';
  mark.setAttribute('data-hl-color', preset ? preset.hex : hex);
  if (preset) {
    mark.setAttribute('data-hl-preset', preset.id);
  }
  mark.setAttribute('style', buildHighlightInlineStyle(preset ? preset.hex : hex, preset?.id));
  return mark;
}

export function updateMarkColor(mark: HTMLElement, choice: HighlightChoice): void {
  const hex = normalizeHexColor(choice.hex) || HIGHLIGHT_PRESETS[0].hex;
  const preset = choice.presetId ? PRESET_MAP.get(choice.presetId) : findPresetByHex(hex);
  mark.className = 'ink-highlight';
  mark.setAttribute('data-hl-color', preset ? preset.hex : hex);
  if (preset) {
    mark.setAttribute('data-hl-preset', preset.id);
  } else {
    mark.removeAttribute('data-hl-preset');
  }
  mark.setAttribute('style', buildHighlightInlineStyle(preset ? preset.hex : hex, preset?.id));
}

function hasVisibleInlineContent(frag: DocumentFragment): boolean {
  if ((frag.textContent || '').length > 0) return true;
  return Boolean(frag.querySelector('br, img'));
}

function unwrapMarkElement(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) {
    parent.insertBefore(mark.firstChild, mark);
  }
  parent.removeChild(mark);
  if (parent instanceof Element) {
    parent.normalize();
  }
}

/**
 * Computes linear text offsets [start, end] relative to editorRoot for reliable selection
 * restoration even after text node splitting and mark normalization.
 */
function getEditorTextOffsets(
  editorRoot: HTMLElement,
  range: Range
): { start: number; end: number } {
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return isInsideNonTextWidget(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });

  let acc = 0;
  let start = 0;
  let end = 0;
  let foundStart = false;
  let foundEnd = false;

  // Handle boundary when container is an element node
  const resolveBoundary = (container: Node, offset: number): number | null => {
    if (container.nodeType === Node.TEXT_NODE) return null;
    const probe = document.createRange();
    probe.selectNodeContents(editorRoot);
    try {
      probe.setEnd(container, offset);
    } catch {
      return 0;
    }
    const subWalker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        return isInsideNonTextWidget(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    let len = 0;
    let cur = subWalker.nextNode() as Text | null;
    while (cur) {
      if (probe.intersectsNode(cur)) {
        const cmpEnd = probe.comparePoint(cur, cur.length);
        if (cmpEnd >= 0) {
          len += cur.length;
        } else {
          // cur spans across probe end
          const cmpStart = probe.comparePoint(cur, 0);
          if (cmpStart <= 0) {
            len += cur.length;
          }
        }
      }
      cur = subWalker.nextNode() as Text | null;
    }
    return len;
  };

  let cur = walker.nextNode() as Text | null;
  while (cur) {
    if (!foundStart && cur === range.startContainer) {
      start = acc + range.startOffset;
      foundStart = true;
    }
    if (!foundEnd && cur === range.endContainer) {
      end = acc + range.endOffset;
      foundEnd = true;
      break;
    }
    acc += cur.length;
    cur = walker.nextNode() as Text | null;
  }

  if (!foundStart) {
    start = resolveBoundary(range.startContainer, range.startOffset) ?? 0;
  }
  if (!foundEnd) {
    end = resolveBoundary(range.endContainer, range.endOffset) ?? start;
  }

  return { start, end: Math.max(start, end) };
}

function restoreEditorTextSelection(
  editorRoot: HTMLElement,
  startOffset: number,
  endOffset: number
): Range | null {
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return isInsideNonTextWidget(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });

  let acc = 0;
  let startNode: Text | null = null;
  let startLocal = 0;
  let endNode: Text | null = null;
  let endLocal = 0;

  const isCollapsed = startOffset === endOffset;
  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const nextAcc = acc + cur.length;
    if (
      !startNode &&
      cur.length > 0 &&
      (isCollapsed ? startOffset <= nextAcc : startOffset < nextAcc)
    ) {
      startNode = cur;
      startLocal = Math.max(0, startOffset - acc);
    }
    if (!endNode && cur.length > 0 && endOffset <= nextAcc) {
      endNode = cur;
      endLocal = Math.max(0, endOffset - acc);
      break;
    }
    acc = nextAcc;
    cur = walker.nextNode() as Text | null;
  }

  if (!startNode || !endNode) return null;
  const sel = window.getSelection();
  if (!sel) return null;
  const restored = document.createRange();
  restored.setStart(startNode, Math.min(startLocal, startNode.length));
  restored.setEnd(endNode, Math.min(endLocal, endNode.length));
  sel.removeAllRanges();
  sel.addRange(restored);
  return restored;
}

function getTextSliceInRange(tn: Text, range: Range): { start: number; end: number } | null {
  if (!tn.length) return null;
  const tnRange = document.createRange();
  tnRange.selectNodeContents(tn);

  // Quick check: does range overlap tn?
  if (
    range.compareBoundaryPoints(Range.END_TO_START, tnRange) >= 0 ||
    range.compareBoundaryPoints(Range.START_TO_END, tnRange) <= 0
  ) {
    return null;
  }

  let start = 0;
  if (range.compareBoundaryPoints(Range.START_TO_START, tnRange) > 0) {
    start = range.startContainer === tn ? range.startOffset : 0;
  }

  let end = tn.length;
  if (range.compareBoundaryPoints(Range.END_TO_END, tnRange) < 0) {
    end = range.endContainer === tn ? range.endOffset : tn.length;
  }

  if (end <= start) return null;
  return { start, end };
}

/**
 * Splits an ancestor <mark.ink-highlight> around a single isolated text node `tn`
 * while preserving any nested inline tags (<b>, <i>, <u>, etc.).
 * Either re-colors `tn`'s mark or removes highlighting from `tn`.
 */
function isolateTextNodeFromMark(
  existingMark: HTMLElement,
  tn: Text,
  newChoice: HighlightChoice | null
): void {
  if (!existingMark.contains(tn)) return;

  const beforeRange = document.createRange();
  beforeRange.setStart(existingMark, 0);
  beforeRange.setEndBefore(tn);
  const beforeFrag = beforeRange.extractContents();

  const afterRange = document.createRange();
  afterRange.setStartAfter(tn);
  afterRange.setEnd(existingMark, existingMark.childNodes.length);
  const afterFrag = afterRange.extractContents();

  if (hasVisibleInlineContent(beforeFrag)) {
    const beforeClone = existingMark.cloneNode(false) as HTMLElement;
    beforeClone.appendChild(beforeFrag);
    existingMark.parentNode?.insertBefore(beforeClone, existingMark);
  }

  if (hasVisibleInlineContent(afterFrag)) {
    const afterClone = existingMark.cloneNode(false) as HTMLElement;
    afterClone.appendChild(afterFrag);
    existingMark.parentNode?.insertBefore(afterClone, existingMark.nextSibling);
  }

  if (newChoice === null) {
    unwrapMarkElement(existingMark);
  } else {
    updateMarkColor(existingMark, newChoice);
  }
}

/**
 * Merges immediately adjacent <mark.ink-highlight> siblings that share the exact same color & preset.
 */
function normalizeAdjacentMarks(editorRoot: HTMLElement): void {
  const marks = Array.from(editorRoot.querySelectorAll<HTMLElement>('mark.ink-highlight'));
  for (const mark of marks) {
    if (!mark.isConnected) continue;
    if (!mark.textContent || mark.textContent.length === 0) {
      mark.remove();
      continue;
    }
    let next = mark.nextSibling;
    while (
      next instanceof HTMLElement &&
      next.tagName === 'MARK' &&
      next.classList.contains('ink-highlight') &&
      next.getAttribute('data-hl-color') === mark.getAttribute('data-hl-color') &&
      (next.getAttribute('data-hl-preset') || '') === (mark.getAttribute('data-hl-preset') || '')
    ) {
      const following = next.nextSibling;
      while (next.firstChild) {
        mark.appendChild(next.firstChild);
      }
      next.remove();
      next = following;
    }
    mark.normalize();
  }
}

export interface SelectionHighlightContext {
  hasSelection: boolean;
  insideHighlight: boolean;
  activeMark: HTMLElement | null;
  activeColor: string | null;
  activePresetId: string | null;
  /** True if every selected text character already shares this color */
  fullyHighlightedWithActive: boolean;
}

export function getSelectionHighlightContext(
  editorRoot: HTMLElement | null,
  range: Range | null
): SelectionHighlightContext {
  if (!editorRoot || !range || !editorRoot.contains(range.commonAncestorContainer)) {
    return {
      hasSelection: false,
      insideHighlight: false,
      activeMark: null,
      activeColor: null,
      activePresetId: null,
      fullyHighlightedWithActive: false,
    };
  }

  if (range.collapsed) {
    const mark = getClosestHighlightMark(range.startContainer, editorRoot);
    return {
      hasSelection: false,
      insideHighlight: Boolean(mark),
      activeMark: mark,
      activeColor: mark?.getAttribute('data-hl-color') || null,
      activePresetId: mark?.getAttribute('data-hl-preset') || null,
      fullyHighlightedWithActive: Boolean(mark),
    };
  }

  // Non-collapsed selection: inspect intersecting text nodes
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return isInsideNonTextWidget(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });

  let anyHighlighted = false;
  let allHighlighted = true;
  let firstMark: HTMLElement | null = null;
  let firstColor: string | null = null;
  let firstPreset: string | null = null;
  let sameColorAcrossAll = true;
  let hasAnyRealText = false;

  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const slice = getTextSliceInRange(cur, range);
    if (slice) {
      const selectedPart = (cur.textContent || '').slice(slice.start, slice.end);
      if (selectedPart.length > 0) {
        // Ignore pure inter-element newlines/indentation if outside paragraphs
        const inBlock = cur.parentElement && cur.parentElement !== editorRoot;
        if (inBlock || selectedPart.trim().length > 0) {
          hasAnyRealText = true;
          const mark = getClosestHighlightMark(cur, editorRoot);
          if (mark) {
            anyHighlighted = true;
            const c = mark.getAttribute('data-hl-color');
            const p = mark.getAttribute('data-hl-preset');
            if (!firstMark) {
              firstMark = mark;
              firstColor = c;
              firstPreset = p;
            } else if (c !== firstColor) {
              sameColorAcrossAll = false;
            }
          } else {
            allHighlighted = false;
          }
        }
      }
    }
    cur = walker.nextNode() as Text | null;
  }

  return {
    hasSelection: hasAnyRealText,
    insideHighlight: anyHighlighted,
    activeMark: firstMark,
    activeColor: firstColor,
    activePresetId: firstPreset,
    fullyHighlightedWithActive: hasAnyRealText && allHighlighted && sameColorAcrossAll,
  };
}

/**
 * Applies a highlight color cleanly to the exact text inside `range` (or recolors `activeMark` if collapsed).
 * Never alters surrounding text, spacing, bold/italic formatting, or image blocks.
 * Returns the updated Range so selection remains intact.
 */
export function applyHighlightToSelection(
  editorRoot: HTMLElement,
  range: Range,
  choice: HighlightChoice
): { changed: boolean; restoredRange: Range | null } {
  if (!editorRoot.contains(range.commonAncestorContainer)) {
    return { changed: false, restoredRange: null };
  }

  if (range.collapsed) {
    const mark = getClosestHighlightMark(range.startContainer, editorRoot);
    if (!mark) return { changed: false, restoredRange: range };
    updateMarkColor(mark, choice);
    normalizeAdjacentMarks(editorRoot);
    return { changed: true, restoredRange: range };
  }

  const offsets = getEditorTextOffsets(editorRoot, range);

  // Collect intersecting text nodes BEFORE mutating DOM
  const targets: { node: Text; start: number; end: number }[] = [];
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return isInsideNonTextWidget(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });

  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const slice = getTextSliceInRange(cur, range);
    if (slice) {
      const sliceStr = (cur.textContent || '').slice(slice.start, slice.end);
      // Skip bare structural whitespace directly under editorRoot
      const isBareStructural = cur.parentElement === editorRoot && sliceStr.trim().length === 0;
      if (!isBareStructural && sliceStr.length > 0) {
        targets.push({ node: cur, start: slice.start, end: slice.end });
      }
    }
    cur = walker.nextNode() as Text | null;
  }

  if (targets.length === 0) {
    return { changed: false, restoredRange: null };
  }

  for (const item of targets) {
    let tn = item.node;
    if (!tn.isConnected) continue;

    if (item.end < tn.length) {
      tn.splitText(item.end);
    }
    if (item.start > 0) {
      tn = tn.splitText(item.start);
    }

    const existingMark = getClosestHighlightMark(tn, editorRoot);
    if (existingMark) {
      isolateTextNodeFromMark(existingMark, tn, choice);
    } else {
      const mark = createHighlightMarkElement(choice);
      tn.parentNode?.insertBefore(mark, tn);
      mark.appendChild(tn);
    }
  }

  normalizeAdjacentMarks(editorRoot);
  const restoredRange = restoreEditorTextSelection(editorRoot, offsets.start, offsets.end);
  return { changed: true, restoredRange };
}

/**
 * Removes highlighting cleanly from `range` (or unwraps the <mark> under a collapsed caret)
 * without deleting or modifying any text or inline formatting.
 */
export function removeHighlightFromSelection(
  editorRoot: HTMLElement,
  range: Range
): { changed: boolean; restoredRange: Range | null } {
  if (!editorRoot.contains(range.commonAncestorContainer)) {
    return { changed: false, restoredRange: null };
  }

  if (range.collapsed) {
    const mark = getClosestHighlightMark(range.startContainer, editorRoot);
    if (!mark) return { changed: false, restoredRange: range };
    const offsets = getEditorTextOffsets(editorRoot, range);
    unwrapMarkElement(mark);
    normalizeAdjacentMarks(editorRoot);
    const restoredRange = restoreEditorTextSelection(editorRoot, offsets.start, offsets.end);
    return { changed: true, restoredRange };
  }

  const offsets = getEditorTextOffsets(editorRoot, range);

  const targets: { node: Text; start: number; end: number }[] = [];
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return isInsideNonTextWidget(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });

  let cur = walker.nextNode() as Text | null;
  while (cur) {
    const slice = getTextSliceInRange(cur, range);
    if (slice && getClosestHighlightMark(cur, editorRoot)) {
      targets.push({ node: cur, start: slice.start, end: slice.end });
    }
    cur = walker.nextNode() as Text | null;
  }

  if (targets.length === 0) {
    return { changed: false, restoredRange: null };
  }

  for (const item of targets) {
    let tn = item.node;
    if (!tn.isConnected) continue;

    if (item.end < tn.length) {
      tn.splitText(item.end);
    }
    if (item.start > 0) {
      tn = tn.splitText(item.start);
    }

    const existingMark = getClosestHighlightMark(tn, editorRoot);
    if (existingMark) {
      isolateTextNodeFromMark(existingMark, tn, null);
    }
  }

  normalizeAdjacentMarks(editorRoot);
  const restoredRange = restoreEditorTextSelection(editorRoot, offsets.start, offsets.end);
  return { changed: true, restoredRange };
}
