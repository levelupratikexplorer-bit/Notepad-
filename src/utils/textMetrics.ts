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
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  const withBreaks = html
    .replace(/<\/(p|div|h1|h2|h3|li|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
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
  const plain = htmlToPlainText(html);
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
  const plain = htmlToPlainText(html);
  const matches = plain.matchAll(/\[\[([^\[\]]{1,100})\]\]/g);
  const seen = new Set<string>();
  for (const m of matches) {
    const target = m[1].trim();
    if (target) seen.add(target);
  }
  return Array.from(seen);
}

/**
 * Sanitizes rich-text HTML to prevent XSS while preserving safe editorial markup.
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
    'H1',
    'H2',
    'H3',
    'UL',
    'OL',
    'LI',
    'BLOCKQUOTE',
    'SPAN',
    'DIV',
  ]);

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
          } else if (name === 'class' && attr.value === 'wiki-link-token') {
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
