import {
  HIGHLIGHT_PRESETS,
  PRESET_MAP,
  buildHighlightInlineStyle,
  findPresetByHex,
  normalizeHexColor,
} from './textHighlight';

export interface TextMetrics {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  readingMinutes: number;
  hasBengali: boolean;
}

/**
 * Strips HTML tags into clean plain text while preserving block spacing.
 */
export function htmlToPlainText(
  html: string,
  options?: { includeImagePlaceholders?: boolean }
): string {
  if (!html) return '';
  const includeImages = options?.includeImagePlaceholders !== false;
  let normalized = html;
  if (!includeImages) {
    normalized = normalized
      .replace(
        /<figure\b[^>]*class=["'][^"']*ink-image-block[^"']*["'][^>]*>[\s\S]*?<\/figure>/gi,
        '\n'
      )
      .replace(
        /<figure\b[^>]*class=["'][^"']*ink-media-block[^"']*["'][^>]*>[\s\S]*?<\/figure>/gi,
        '\n'
      );
  } else {
    normalized = normalized
      .replace(
        /<figure\b[^>]*class=["'][^"']*ink-image-block[^"']*["'][^>]*>([\s\S]*?)<\/figure>/gi,
        (_full, inner: string) => {
          const capMatch = inner.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
          const capText = capMatch ? capMatch[1].replace(/<[^>]+>/g, '').trim() : '';
          return capText ? `\n[Image: ${capText}]\n` : '\n[Image]\n';
        }
      )
      .replace(
        /<figure\b[^>]*class=["'][^"']*ink-media-block[^"']*["'][^>]*>([\s\S]*?)<\/figure>/gi,
        (full, inner: string) => {
          const isVideo = /data-media-type=["']video["']|ink-video-block/i.test(full);
          const label = isVideo ? 'Video' : 'Audio';
          const titleMatch = inner.match(
            /<span\b[^>]*class=["'][^"']*ink-media-title[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
          );
          const capMatch = inner.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
          const titleText = (capMatch?.[1] || titleMatch?.[1] || '').replace(/<[^>]+>/g, '').trim();
          return titleText ? `\n[${label}: ${titleText}]\n` : `\n[${label}]\n`;
        }
      );
  }
  const withBreaks = normalized
    .replace(/<\/(p|div|h1|h2|h3|li|blockquote|figure|figcaption)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(mark|b|strong|i|em|u|s|span)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
  return withBreaks.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

/**
 * Accurate word and character counter supporting English, Bengali Unicode (যুক্তাক্ষর, দাঁড়ি ।),
 * and mixed-script documents.
 */
export function computeTextMetrics(html: string): TextMetrics {
  const plain = htmlToPlainText(html, { includeImagePlaceholders: false });
  if (!plain) {
    return {
      words: 0,
      characters: 0,
      charactersNoSpaces: 0,
      readingMinutes: 0,
      hasBengali: false,
    };
  }

  const hasBengali = /[\u0980-\u09FF]/.test(plain);

  // Normalize punctuation (including Bengali Dari '।' and Double Dari '॥') to spaces for word splitting
  const normalizedForWords = plain
    .replace(/[।॥.,!?;:"'()[\]{}<>/\\|@#$%^&*_+=~`—–-]+/g, ' ')
    .trim();

  const wordTokens = normalizedForWords
    ? normalizedForWords.split(/\s+/).filter((t) => t.length > 0)
    : [];

  // Use Intl.Segmenter if available for accurate grapheme cluster counting in Bengali conjuncts
  let characters = plain.length;
  let charactersNoSpaces = plain.replace(/\s+/g, '').length;

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const SegmenterCtor = (
        Intl as unknown as {
          Segmenter: new (
            locale: string,
            options: { granularity: 'grapheme' }
          ) => { segment: (input: string) => Iterable<unknown> };
        }
      ).Segmenter;
      const segmenter = new SegmenterCtor('bn', { granularity: 'grapheme' });
      characters = Array.from(segmenter.segment(plain)).length;
      charactersNoSpaces = Array.from(segmenter.segment(plain.replace(/\s+/g, ''))).length;
    } catch {
      // Fallback to string length
    }
  }

  const words = wordTokens.length;
  const readingMinutes = words > 0 ? Math.max(1, Math.ceil(words / 200)) : 0;

  return {
    words,
    characters,
    charactersNoSpaces,
    readingMinutes,
    hasBengali,
  };
}

/**
 * Extracts [[Wiki Link]] targets from document HTML or text.
 */
export function extractWikiLinks(html: string): string[] {
  const plain = htmlToPlainText(html, { includeImagePlaceholders: false });
  const matches = plain.matchAll(/\[\[([^\[\]]{1,100})\]\]/g);
  const seen = new Set<string>();
  for (const m of matches) {
    const target = m[1].trim();
    if (target) seen.add(target);
  }
  return Array.from(seen);
}

/**
 * Sanitizes rich-text HTML to prevent XSS while preserving safe editorial markup
 * and lightweight attachment-referenced inline image blocks.
 */
export function sanitizeEditorHtml(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const allowedTags = new Set([
    'P',
    'BR',
    'B',
    'STRONG',
    'I',
    'EM',
    'U',
    'S',
    'MARK',
    'H1',
    'H2',
    'H3',
    'UL',
    'OL',
    'LI',
    'BLOCKQUOTE',
    'SPAN',
    'DIV',
    'FIGURE',
    'IMG',
    'AUDIO',
    'VIDEO',
    'FIGCAPTION',
  ]);

  const validSizes = new Set([
    'small',
    'medium',
    'large',
    'custom',
    '25',
    '33',
    '50',
    '66',
    '75',
    '100',
  ]);
  const validFits = new Set(['fit', 'crop']);
  const validAligns = new Set(['left', 'center', 'right']);
  const validRowSizes = new Set(['25', '33', '50', '66', '75', '100', 'custom']);
  const validGaps = new Set(['compact', 'normal', 'wide']);

  const walk = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (!allowedTags.has(el.tagName)) {
          if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'IFRAME') {
            el.remove();
            continue;
          }
          // Unwrap disallowed formatting elements safely
          const textNode = doc.createTextNode(el.textContent || '');
          el.replaceWith(textNode);
          continue;
        }

        if (el.tagName === 'FIGURE') {
          const attId = (el.getAttribute('data-att-id') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
          if (!attId) {
            el.remove();
            continue;
          }

          const rawMediaType = el.getAttribute('data-media-type');
          const isMediaBlock =
            el.classList.contains('ink-media-block') ||
            rawMediaType === 'audio' ||
            rawMediaType === 'video';

          if (isMediaBlock) {
            const mediaType =
              rawMediaType === 'video' || el.classList.contains('ink-video-block')
                ? 'video'
                : 'audio';
            const rawAlign = el.getAttribute('data-align') || 'center';
            const align = validAligns.has(rawAlign) ? rawAlign : 'center';
            const rawPct = Number(el.getAttribute('data-pct'));
            const pctVal =
              Number.isFinite(rawPct) && rawPct >= 25 && rawPct <= 100
                ? String(Math.round(rawPct))
                : '';
            const rawDurAttr = (el.getAttribute('data-duration') || '').trim();
            const rawDurNum = Number(rawDurAttr);
            const durVal = /^\d{1,3}(:\d{2}){1,2}$/.test(rawDurAttr)
              ? rawDurAttr
              : rawDurAttr !== '' && Number.isFinite(rawDurNum) && rawDurNum >= 0 && rawDurNum <= 86400
                ? String(Math.round(rawDurNum))
                : '';
            const titleAttr = (el.getAttribute('data-title') || '').slice(0, 240);

            for (const attr of Array.from(el.attributes)) {
              el.removeAttribute(attr.name);
            }
            el.setAttribute('class', `ink-media-block ink-${mediaType}-block`);
            el.setAttribute('data-media-type', mediaType);
            el.setAttribute('data-att-id', attId);
            el.setAttribute('data-align', align);
            if (pctVal) el.setAttribute('data-pct', pctVal);
            if (durVal) el.setAttribute('data-duration', durVal);
            if (titleAttr) el.setAttribute('data-title', titleAttr);
            el.setAttribute('contenteditable', 'false');
            walk(el);
            continue;
          }

          const rawSize = el.getAttribute('data-size') || 'medium';
          const size = validSizes.has(rawSize) ? rawSize : 'medium';
          const rawFit = el.getAttribute('data-fit') || 'fit';
          const fit = validFits.has(rawFit) ? rawFit : 'fit';
          const rawAlign = el.getAttribute('data-align') || 'center';
          const align = validAligns.has(rawAlign) ? rawAlign : 'center';
          const rawWidth = Number(el.getAttribute('data-width'));
          const widthVal =
            Number.isFinite(rawWidth) && rawWidth >= 50 && rawWidth <= 1200
              ? String(Math.round(rawWidth))
              : '';
          const rawPct = Number(el.getAttribute('data-pct'));
          const pctVal =
            Number.isFinite(rawPct) && rawPct >= 10 && rawPct <= 100
              ? String(Math.round(rawPct))
              : '';

          for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
          }
          el.setAttribute('class', 'ink-image-block');
          el.setAttribute('data-att-id', attId);
          el.setAttribute('data-size', size);
          el.setAttribute('data-fit', fit);
          el.setAttribute('data-align', align);
          if (widthVal) {
            el.setAttribute('data-width', widthVal);
          }
          if (pctVal) {
            el.setAttribute('data-pct', pctVal);
          }
          el.setAttribute('contenteditable', 'false');
          walk(el);
          continue;
        }

        if (el.tagName === 'AUDIO' || el.tagName === 'VIDEO') {
          const attId = (
            el.getAttribute('data-att-id') ||
            el.parentElement?.getAttribute('data-att-id') ||
            ''
          )
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, 128);
          if (!attId || !el.parentElement?.classList.contains('ink-media-block')) {
            el.remove();
            continue;
          }
          for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
          }
          el.setAttribute('data-att-id', attId);
          el.setAttribute('controls', '');
          el.setAttribute('preload', 'metadata');
          if (el.tagName === 'VIDEO') {
            el.setAttribute('playsinline', '');
          }
          continue;
        }

        if (el.tagName === 'IMG') {
          const attId = (el.getAttribute('data-att-id') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
          if (!attId) {
            // Do not allow arbitrary external/untracked <img> tags
            el.remove();
            continue;
          }
          const alt = (el.getAttribute('alt') || 'Reference image').slice(0, 260);
          for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
          }
          el.setAttribute('data-att-id', attId);
          el.setAttribute('alt', alt);
          el.setAttribute('loading', 'lazy');
          el.setAttribute('draggable', 'false');
          continue;
        }

        if (el.tagName === 'FIGCAPTION') {
          const parentIsImageBlock = el.parentElement?.tagName === 'FIGURE';
          if (!parentIsImageBlock) {
            el.remove();
            continue;
          }
          for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
          }
          el.setAttribute('class', 'ink-image-caption');
          // Keep plain text only inside figcaption
          const captionText = (el.textContent || '').slice(0, 500);
          el.textContent = captionText;
          continue;
        }

        if (el.tagName === 'DIV' && (el.classList.contains('ink-image-row') || el.getAttribute('data-layout') === 'row')) {
          walk(el);
          // Keep only valid ink-image-block figures inside the horizontal row
          for (const rowChild of Array.from(el.childNodes)) {
            if (
              !(rowChild instanceof HTMLElement) ||
              rowChild.tagName !== 'FIGURE' ||
              !rowChild.classList.contains('ink-image-block')
            ) {
              rowChild.parentNode?.removeChild(rowChild);
            }
          }
          const figures = Array.from(el.children).filter(
            (c): c is HTMLElement => c.tagName === 'FIGURE'
          );
          if (figures.length === 0) {
            el.remove();
            continue;
          }
          if (figures.length === 1) {
            const sole = figures[0];
            el.replaceWith(sole);
            continue;
          }
          const rawRowAlign = el.getAttribute('data-align') || 'center';
          const rowAlign = validAligns.has(rawRowAlign) ? rawRowAlign : 'center';
          const rawRowSize = el.getAttribute('data-size') || '100';
          const rowSize = validRowSizes.has(rawRowSize) ? rawRowSize : '100';
          const rawRowPct = Number(el.getAttribute('data-pct'));
          const rowPctVal =
            Number.isFinite(rawRowPct) && rawRowPct >= 25 && rawRowPct <= 100
              ? String(Math.round(rawRowPct))
              : '';
          const rawGap = el.getAttribute('data-gap') || 'normal';
          const rowGap = validGaps.has(rawGap) ? rawGap : 'normal';
          for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
          }
          el.setAttribute('class', 'ink-image-row');
          el.setAttribute('data-layout', 'row');
          el.setAttribute('data-align', rowAlign);
          el.setAttribute('data-size', rowSize);
          el.setAttribute('data-gap', rowGap);
          el.setAttribute('data-count', String(figures.length));
          if (rowPctVal) {
            el.setAttribute('data-pct', rowPctVal);
          }
          el.setAttribute('contenteditable', 'false');
          continue;
        }

        if (el.tagName === 'MARK') {
          const rawPreset = el.getAttribute('data-hl-preset') || '';
          const presetFromId = rawPreset ? PRESET_MAP.get(rawPreset) : undefined;
          const styleStr = el.getAttribute('style') || '';
          const bgMatch = styleStr.match(/background(?:-color)?:\s*([^;]+)/i);
          const resolvedHex =
            normalizeHexColor(el.getAttribute('data-hl-color')) ||
            (presetFromId ? presetFromId.hex : null) ||
            (bgMatch ? normalizeHexColor(bgMatch[1]) : null) ||
            HIGHLIGHT_PRESETS[0].hex;
          const matchedPreset = presetFromId || findPresetByHex(resolvedHex);

          for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
          }
          el.setAttribute('class', 'ink-highlight');
          el.setAttribute('data-hl-color', matchedPreset ? matchedPreset.hex : resolvedHex);
          if (matchedPreset) {
            el.setAttribute('data-hl-preset', matchedPreset.id);
          }
          el.setAttribute(
            'style',
            buildHighlightInlineStyle(
              matchedPreset ? matchedPreset.hex : resolvedHex,
              matchedPreset?.id
            )
          );
          walk(el);
          continue;
        }

        // Strip event handlers & unsafe attributes, keep only safe align style/class
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name === 'style') {
            const alignMatch = attr.value.match(/text-align:\s*(left|center|right|justify)/i);
            if (alignMatch) {
              el.setAttribute('style', `text-align: ${alignMatch[1].toLowerCase()}`);
            } else {
              el.removeAttribute('style');
            }
          } else if (
            name === 'class' &&
            (attr.value === 'wiki-link-token' ||
              attr.value === 'ink-image-frame' ||
              attr.value === 'ink-media-header' ||
              attr.value === 'ink-media-title' ||
              attr.value === 'ink-media-duration')
          ) {
            // allow
          } else {
            el.removeAttribute(attr.name);
          }
        }
        walk(el);
      }
    }
  };

  walk(doc.body);
  return doc.body.innerHTML;
}

export function formatRelativeDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
