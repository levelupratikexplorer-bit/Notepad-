import JSZip from 'jszip';
import type {
  CollectionType,
  Folder,
  StoryProject,
  VaultAttachment,
  VaultData,
  VaultDocument,
} from '../types/vault';
import { getAttachmentBlobAsync, getAttachmentDataUrlAsync } from './attachmentStore';
import {
  decryptBinaryWithKey,
  decryptJsonWithStandalonePassphrase,
  decryptWithStandalonePassphrase,
  deriveStandaloneKey,
  encryptBinaryWithKey,
  encryptJsonWithStandalonePassphrase,
  encryptWithStandalonePassphrase,
  generateRandomSalt,
} from './cryptoVault';
import { formatFileSizeShort } from './mediaProcessor';
import { htmlToPlainText, sanitizeEditorHtml } from './textMetrics';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|#\x00-\x1f]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 96);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'pratiks_pen_manuscript';
  }
  return cleaned;
}

function encodeRelativeHref(path: string): string {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function exportDocumentAsMarkdown(doc: VaultDocument) {
  const lines: string[] = [];
  lines.push(`# ${doc.title || 'Untitled'}`);
  if (doc.subtitle) lines.push(`*${doc.subtitle}*`);
  lines.push('');
  if (doc.tags.length > 0) {
    lines.push(`Tags: ${doc.tags.map((t) => `#${t}`).join(' ')}`);
    lines.push('');
  }
  lines.push(htmlToPlainText(doc.content));

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${safeFileName(doc.title)}.md`);
}

interface StandaloneHtmlOptions {
  /** Relative URL back to index.html inside archive exports */
  indexHref?: string;
  /** Breadcrumb label shown at top of archived webpage (e.g., "Journal / Pratik") */
  folderBreadcrumb?: string;
  /** Relative URL path from note HTML file to archived media file inside _media/ */
  mediaRelativePathMap?: Map<string, string>;
  /** Shared per-export inline DataURL cache for small attachments */
  inlineUrlCache?: Map<string, string>;
}

const ARCHIVE_INLINE_MEDIA_LIMIT_BYTES = 1_500_000; // <= 1.5 MB embedded inline, larger stored in _media/

export async function buildStandaloneDocumentHtml(
  doc: VaultDocument,
  attachments: VaultAttachment[] = [],
  options?: StandaloneHtmlOptions
): Promise<string> {
  const clean = sanitizeEditorHtml(doc.content);
  let hydrated = clean;
  if (typeof DOMParser !== 'undefined') {
    const map = new Map(attachments.map((a) => [a.id, a]));
    const parsed = new DOMParser().parseFromString(clean, 'text/html');
    const resolvedDataUrls = options?.inlineUrlCache || new Map<string, string>();
    const resolveInlineUrl = async (att: VaultAttachment): Promise<string> => {
      if (resolvedDataUrls.has(att.id)) {
        return resolvedDataUrls.get(att.id) || '';
      }
      const url = await getAttachmentDataUrlAsync(att);
      resolvedDataUrls.set(att.id, url);
      return url;
    };

    parsed.querySelectorAll<HTMLElement>('div.ink-image-row').forEach((row) => {
      const rowPct = Number(row.getAttribute('data-pct'));
      if (Number.isFinite(rowPct) && rowPct >= 25 && rowPct <= 100) {
        row.style.width = `${Math.round(rowPct)}%`;
        row.style.maxWidth = `${Math.round(rowPct)}%`;
      }
    });
    const imageFigs = Array.from(
      parsed.querySelectorAll<HTMLElement>('figure.ink-image-block')
    );
    for (const fig of imageFigs) {
      fig.removeAttribute('contenteditable');
      const size = fig.getAttribute('data-size');
      const customW = Number(fig.getAttribute('data-width'));
      const customPct = Number(fig.getAttribute('data-pct'));
      if (fig.closest('.ink-image-row')) {
        if (Number.isFinite(customPct) && customPct >= 10 && customPct <= 100) {
          fig.style.flex = `${Math.round(customPct)} 1 0`;
        } else if (size === 'custom' && Number.isFinite(customW) && customW >= 50) {
          fig.style.flex = `${Math.round(customW)} 1 0`;
        }
      } else if (Number.isFinite(customPct) && customPct >= 10 && customPct <= 100) {
        fig.style.width = `${Math.round(customPct)}%`;
        fig.style.maxWidth = `${Math.round(customPct)}%`;
      } else if (size === 'custom' && Number.isFinite(customW) && customW >= 50) {
        fig.style.width = `${Math.round(customW)}px`;
      }
      const img = fig.querySelector<HTMLImageElement>('img[data-att-id]');
      const aid = img?.getAttribute('data-att-id') || fig.getAttribute('data-att-id');
      const att = aid ? map.get(aid) : undefined;
      if (img && att) {
        const relMedia = options?.mediaRelativePathMap?.get(att.id);
        if (relMedia) {
          img.setAttribute('src', encodeRelativeHref(relMedia));
        } else {
          const srcUrl = await resolveInlineUrl(att);
          if (srcUrl) img.setAttribute('src', srcUrl);
        }
      }
    }
    const mediaFigs = Array.from(
      parsed.querySelectorAll<HTMLElement>('figure.ink-media-block')
    );
    for (const fig of mediaFigs) {
      fig.removeAttribute('contenteditable');
      const pct = Number(fig.getAttribute('data-pct'));
      if (Number.isFinite(pct) && pct >= 25 && pct < 100) {
        fig.style.width = `${Math.round(pct)}%`;
        fig.style.maxWidth = `${Math.round(pct)}%`;
      } else {
        fig.style.removeProperty('width');
        fig.style.removeProperty('max-width');
      }
      const media = fig.querySelector<HTMLMediaElement>('audio[data-att-id], video[data-att-id]');
      const aid = media?.getAttribute('data-att-id') || fig.getAttribute('data-att-id');
      const att = aid ? map.get(aid) : undefined;
      if (media && att) {
        const relMedia = options?.mediaRelativePathMap?.get(att.id);
        if (relMedia) {
          const encodedHref = encodeRelativeHref(relMedia);
          media.setAttribute('src', encodedHref);
          const linkRow = parsed.createElement('div');
          linkRow.className = 'ink-media-file-bar';
          const anchor = parsed.createElement('a');
          anchor.setAttribute('href', encodedHref);
          anchor.setAttribute('download', att.name || 'recording');
          anchor.textContent = `Open / Download Media (${formatFileSizeShort(att.sizeBytes)})`;
          linkRow.appendChild(anchor);
          const cap = fig.querySelector('figcaption.ink-image-caption');
          if (cap) {
            cap.before(linkRow);
          } else {
            fig.appendChild(linkRow);
          }
        } else {
          const srcUrl = await resolveInlineUrl(att);
          if (srcUrl) media.setAttribute('src', srcUrl);
        }
      }
    }
    hydrated = parsed.body.innerHTML;
  }

  const archiveNavBar =
    options?.indexHref || options?.folderBreadcrumb
      ? `<nav class="archive-nav">
  <div class="archive-nav-left">
    ${
      options.indexHref
        ? `<a class="archive-back-link" href="${escapeXml(options.indexHref)}">&larr; All Notes Library</a>`
        : ''
    }
    ${
      options.folderBreadcrumb
        ? `<span class="archive-crumb">${escapeXml(options.folderBreadcrumb)}</span>`
        : ''
    }
  </div>
  <button type="button" class="archive-print-btn" onclick="window.print()">Print / Save PDF</button>
</nav>`
      : '';

  const tagPills =
    doc.tags && doc.tags.length > 0
      ? `<div class="doc-meta-tags">${doc.tags
          .map((t) => `<span class="doc-tag">#${escapeXml(t)}</span>`)
          .join('')}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeXml(doc.title || 'Untitled Manuscript')}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    font-family: 'Plus Jakarta Sans', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: linear-gradient(180deg, #EEF3EF 0%, #F6F8F6 100%);
    color: #18241E;
    margin: 0;
    padding: 3.25rem 1.75rem 4.5rem;
    line-height: 1.82;
    font-size: 17px;
    -webkit-font-smoothing: antialiased;
  }
  .archive-nav {
    max-width: 820px;
    margin: 0 auto 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 0.82rem;
  }
  .archive-nav-left {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .archive-back-link {
    display: inline-flex;
    align-items: center;
    padding: 0.42rem 0.85rem;
    border-radius: 10px;
    background: #FFFFFF;
    border: 1px solid rgba(24, 36, 30, 0.14);
    color: #1E563E;
    text-decoration: none;
    font-weight: 600;
  }
  .archive-back-link:hover { background: #F0F6F2; }
  .archive-crumb {
    color: #4A5D53;
    font-weight: 500;
  }
  .archive-print-btn {
    padding: 0.45rem 0.9rem;
    border-radius: 10px;
    border: 1px solid #2D6A4F;
    background: #2D6A4F;
    color: #FFFFFF;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
  }
  .archive-print-btn:hover { background: #23533D; }
  main {
    max-width: 820px;
    margin: 0 auto;
    background: #FFFFFF;
    padding: 3.5rem 4rem 4rem;
    border-radius: 18px;
    border: 1px solid rgba(24, 36, 30, 0.09);
    box-shadow: 0 20px 50px -24px rgba(17, 29, 23, 0.16), 0 4px 14px -4px rgba(17, 29, 23, 0.05);
  }
  header.doc-header {
    padding-bottom: 1.5rem;
    margin-bottom: 2rem;
    border-bottom: 1px solid rgba(24, 36, 30, 0.1);
  }
  h1.doc-title {
    font-family: Georgia, 'Noto Sans Bengali', serif;
    font-size: 2.35rem;
    line-height: 1.22;
    letter-spacing: -0.01em;
    margin: 0 0 0.5rem;
    color: #111D17;
  }
  p.doc-sub {
    color: #4A5D53;
    margin: 0;
    font-size: 1rem;
    line-height: 1.55;
  }
  .doc-meta-tags {
    margin-top: 0.75rem;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .doc-tag {
    font-size: 0.74rem;
    color: #235C42;
    background: rgba(45, 106, 79, 0.1);
    padding: 2px 8px;
    border-radius: 6px;
    font-weight: 500;
  }
  .ink-editor-content { display: flow-root; overflow-wrap: break-word; }
  .ink-editor-content::after { content: ''; display: table; clear: both; }
  .ink-editor-content p { margin: 0.85rem 0; }
  .ink-editor-content h1, .ink-editor-content h2, .ink-editor-content h3 {
    font-family: Georgia, 'Noto Sans Bengali', serif;
    color: #111D17;
    line-height: 1.3;
    margin: 1.75rem 0 0.65rem;
  }
  .ink-editor-content h1 { font-size: 1.7rem; }
  .ink-editor-content h2 { font-size: 1.4rem; }
  .ink-editor-content h3 { font-size: 1.18rem; }
  .ink-editor-content blockquote {
    margin: 1.35rem 0;
    padding: 0.65rem 1.25rem;
    border-left: 3px solid #2D6A4F;
    background: #F4F7F4;
    border-radius: 0 10px 10px 0;
    color: #2E3F36;
    font-style: italic;
  }
  .ink-editor-content ul, .ink-editor-content ol {
    margin: 0.9rem 0;
    padding-left: 1.6rem;
  }
  .ink-editor-content li { margin: 0.35rem 0; }
  .ink-editor-content .wiki-link-token {
    color: #235C42;
    background: rgba(45, 106, 79, 0.1);
    padding: 0.08em 0.35em;
    border-radius: 5px;
    font-weight: 500;
  }
  .ink-editor-content mark.ink-highlight {
    color: inherit;
    background-color: transparent;
    background-image: linear-gradient(180deg, var(--hl-l-top, #fff15c) 0%, var(--hl-l-bot, #ffe629) 100%);
    box-shadow: inset 0 -1px 0 var(--hl-l-edge, rgba(217, 178, 0, 0.42));
    border-radius: 0.3em;
    padding: 0.04em 0.2em;
    margin: 0 0.02em;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
  figure.ink-image-block {
    display: block;
    border-radius: 12px;
    border: 1px solid rgba(24, 36, 30, 0.1);
    box-shadow: 0 8px 24px -14px rgba(17, 29, 23, 0.2);
    overflow: hidden;
    margin: 1.5rem auto;
    max-width: 100%;
    background: #ffffff;
  }
  figure.ink-image-block[data-align='left'] { float: left; margin: 0.4rem 24px 16px 0; max-width: 85%; }
  figure.ink-image-block[data-align='right'] { float: right; margin: 0.4rem 0 16px 24px; max-width: 85%; }
  figure.ink-image-block[data-align='center'] { float: none; clear: both; margin: 1.5rem auto; }
  figure.ink-image-block[data-size='25'], figure.ink-image-block[data-size='small'] { width: 25%; }
  figure.ink-image-block[data-size='33'] { width: 33.333%; }
  figure.ink-image-block[data-size='medium'] { width: 42%; }
  figure.ink-image-block[data-size='50'] { width: 50%; max-width: 50%; }
  figure.ink-image-block[data-size='66'] { width: 66.666%; max-width: 66.666%; }
  figure.ink-image-block[data-size='75'], figure.ink-image-block[data-size='large'] { width: 75%; max-width: 75%; }
  figure.ink-image-block[data-size='100'] { float: none !important; clear: both !important; width: 100%; max-width: 100%; margin: 1.5rem auto; }
  figure.ink-image-block[data-size='custom'] { max-width: 100%; }
  div.ink-image-row { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: flex-start; gap: 14px; margin: 1.5rem 0; clear: both; width: 100%; max-width: 100%; }
  div.ink-image-row[data-gap='compact'] { gap: 8px; }
  div.ink-image-row[data-gap='wide'] { gap: 22px; }
  div.ink-image-row[data-align='left'] { float: left; clear: none; width: 55%; max-width: 85%; margin: 0.4rem 24px 16px 0; }
  div.ink-image-row[data-align='right'] { float: right; clear: none; width: 55%; max-width: 85%; margin: 0.4rem 0 16px 24px; }
  div.ink-image-row[data-align='center'] { float: none; clear: both; margin: 1.5rem auto; }
  div.ink-image-row[data-size='25'] { width: 25%; max-width: 25%; }
  div.ink-image-row[data-size='33'] { width: 33.333%; max-width: 33.333%; }
  div.ink-image-row[data-size='50'] { width: 50%; max-width: 50%; }
  div.ink-image-row[data-size='66'] { width: 66.666%; max-width: 66.666%; }
  div.ink-image-row[data-size='75'] { width: 75%; max-width: 75%; }
  div.ink-image-row[data-size='100'] { float: none !important; clear: both !important; width: 100%; max-width: 100%; margin: 1.5rem 0; }
  div.ink-image-row > figure.ink-image-block { float: none !important; clear: none !important; flex: 1 1 0; min-width: 0; width: auto !important; max-width: none !important; margin: 0 !important; }
  div.ink-image-row > figure.ink-image-block[data-size='25'], div.ink-image-row > figure.ink-image-block[data-size='small'] { flex: 0.55 1 0; }
  div.ink-image-row > figure.ink-image-block[data-size='33'] { flex: 0.75 1 0; }
  div.ink-image-row > figure.ink-image-block[data-size='66'] { flex: 1.35 1 0; }
  div.ink-image-row > figure.ink-image-block[data-size='75'], div.ink-image-row > figure.ink-image-block[data-size='large'] { flex: 1.55 1 0; }
  figure.ink-image-block img { display: block; width: 100%; height: auto; }
  figure.ink-image-block[data-fit='crop'] img { aspect-ratio: 16 / 10; object-fit: cover; }
  figcaption.ink-image-caption { padding: 0.6rem 0.95rem; font-size: 0.82rem; line-height: 1.45; color: #4A5D53; text-align: center; background: #FAFBF9; border-top: 1px solid rgba(24,36,30,0.08); }
  figure.ink-media-block {
    display: block;
    border-radius: 14px;
    border: 1px solid rgba(24, 36, 30, 0.12);
    box-shadow: 0 8px 22px -14px rgba(17, 29, 23, 0.16);
    overflow: hidden;
    margin: 1.5rem auto;
    width: auto;
    max-width: 100%;
    min-width: min(260px, 100%);
    background: #ffffff;
  }
  figure.ink-media-block[data-align='left'] { margin-left: 0; margin-right: auto; }
  figure.ink-media-block[data-align='right'] { margin-left: auto; margin-right: 0; }
  figure.ink-media-block[data-align='center'] { margin-left: auto; margin-right: auto; }
  figure.ink-media-block .ink-media-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0.65rem 1rem; background: #EEF4F0; border-bottom: 1px solid rgba(24,36,30,0.08); font-size: 0.84rem; }
  figure.ink-media-block .ink-media-title { font-weight: 600; color: #111D17; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  figure.ink-media-block .ink-media-duration { font-size: 0.75rem; color: #235C42; background: rgba(45,106,79,0.12); padding: 2px 8px; border-radius: 6px; font-variant-numeric: tabular-nums; flex-shrink: 0; white-space: nowrap; }
  figure.ink-media-block audio { display: block; width: 100%; padding: 10px 14px; background: #ffffff; }
  figure.ink-media-block video { display: block; width: 100%; max-height: 480px; background: #0b100e; }
  figure.ink-media-block .ink-media-file-bar {
    padding: 0.45rem 1rem 0.65rem;
    background: #FAFBF9;
    border-top: 1px solid rgba(24,36,30,0.06);
    font-size: 0.76rem;
    text-align: right;
  }
  figure.ink-media-block .ink-media-file-bar a {
    color: #235C42;
    font-weight: 600;
    text-decoration: none;
  }
  figure.ink-media-block .ink-media-file-bar a:hover { text-decoration: underline; }
  footer.doc-footer {
    margin-top: 3rem;
    padding-top: 1.25rem;
    border-top: 1px solid rgba(24, 36, 30, 0.08);
    font-size: 0.75rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #6B7E74;
    text-align: right;
  }
  @media screen and (max-width: 680px) {
    body { padding: 1.25rem 0.85rem 2.5rem; font-size: 16px; }
    main { padding: 2rem 1.4rem 2.25rem; border-radius: 14px; }
    h1.doc-title { font-size: 1.85rem; }
    figure.ink-image-block[data-align='left'], figure.ink-image-block[data-align='right'], figure.ink-image-block[data-align='center'],
    div.ink-image-row[data-align='left'], div.ink-image-row[data-align='right'], div.ink-image-row[data-align='center'] {
      float: none !important; clear: both !important; width: 100% !important; max-width: 100% !important; margin: 1.15rem auto !important;
    }
    div.ink-image-row { flex-wrap: nowrap; gap: 8px; }
    div.ink-image-row > figure.ink-image-block { min-width: 0; }
  }
  @media screen and (max-width: 390px) {
    div.ink-image-row[data-count='4'], div.ink-image-row[data-count='5'], div.ink-image-row[data-count='6'] { flex-wrap: wrap; gap: 8px; }
    div.ink-image-row[data-count='4'] > figure.ink-image-block, div.ink-image-row[data-count='5'] > figure.ink-image-block, div.ink-image-row[data-count='6'] > figure.ink-image-block { flex: 1 1 calc(50% - 4px) !important; }
  }
  @media print {
    body { background: #ffffff; padding: 0; }
    .archive-nav, .ink-media-file-bar, footer.doc-footer { display: none !important; }
    main { max-width: none; border: none; box-shadow: none; padding: 0; }
  }
</style>
</head>
<body>
  ${archiveNavBar}
  <main>
    <header class="doc-header">
      <h1 class="doc-title">${escapeXml(doc.title || 'Untitled Manuscript')}</h1>
      ${doc.subtitle ? `<p class="doc-sub">${escapeXml(doc.subtitle)}</p>` : ''}
      ${tagPills}
    </header>
    <div class="ink-editor-content">${hydrated}</div>
    <footer class="doc-footer">PRATIK&apos;S PEN</footer>
  </main>
</body>
</html>`;
}

export async function exportDocumentAsHtml(
  doc: VaultDocument,
  attachments: VaultAttachment[] = []
) {
  const html = await buildStandaloneDocumentHtml(doc, attachments);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(blob, `${safeFileName(doc.title)}.html`);
}

/**
 * Generates a valid OOXML (.docx) file supporting full UTF-8 Bengali & English typography.
 */
export async function exportDocumentAsDocx(doc: VaultDocument) {
  const zip = new JSZip();

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const plainLines = htmlToPlainText(doc.content).split('\n');
  const paragraphsXml: string[] = [];

  // Title paragraph
  paragraphsXml.push(`
    <w:p>
      <w:pPr><w:spacing w:after="120"/></w:pPr>
      <w:r>
        <w:rPr><w:b/><w:sz w:val="40"/><w:rFonts w:ascii="Noto Sans Bengali" w:hAnsi="Noto Sans Bengali" w:cs="Noto Sans Bengali"/></w:rPr>
        <w:t xml:space="preserve">${escapeXml(doc.title || 'Untitled')}</w:t>
      </w:r>
    </w:p>
  `);

  if (doc.subtitle) {
    paragraphsXml.push(`
      <w:p>
        <w:pPr><w:spacing w:after="240"/></w:pPr>
        <w:r>
          <w:rPr><w:i/><w:sz w:val="24"/><w:color w:val="666666"/><w:rFonts w:ascii="Noto Sans Bengali" w:hAnsi="Noto Sans Bengali" w:cs="Noto Sans Bengali"/></w:rPr>
          <w:t xml:space="preserve">${escapeXml(doc.subtitle)}</w:t>
        </w:r>
      </w:p>
    `);
  }

  for (const line of plainLines) {
    paragraphsXml.push(`
      <w:p>
        <w:pPr><w:spacing w:after="140" w:line="320" w:lineRule="auto"/></w:pPr>
        <w:r>
          <w:rPr><w:sz w:val="24"/><w:rFonts w:ascii="Noto Sans Bengali" w:hAnsi="Noto Sans Bengali" w:cs="Noto Sans Bengali"/></w:rPr>
          <w:t xml:space="preserve">${escapeXml(line)}</w:t>
        </w:r>
      </w:p>
    `);
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml.join('\n')}
    <w:sectPr/>
  </w:body>
</w:document>`;

  zip.file('[Content_Types].xml', contentTypes);
  zip.folder('_rels')?.file('.rels', rels);
  zip.folder('word')?.file('document.xml', documentXml);

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, `${safeFileName(doc.title)}.docx`);
}

/**
 * Exports the entire PRATIK'S PEN vault and all image attachments as a password-encrypted .zip archive.
 */
export interface EncryptedBackupExportResult {
  includedMediaCount: number;
  missingMediaNames: string[];
}

export async function exportEncryptedZipBackup(
  data: VaultData,
  backupPassphrase: string,
  attachments: VaultAttachment[] = []
): Promise<EncryptedBackupExportResult> {
  const { salt, blob } = await encryptWithStandalonePassphrase(backupPassphrase, data);
  const resolvedBlobMap = new Map<string, Blob>();
  const missingMediaNames: string[] = [];
  for (const att of attachments) {
    if (att.mediaBlob instanceof Blob) {
      resolvedBlobMap.set(att.id, att.mediaBlob);
    } else if (
      att.hasLocalMediaChunks ||
      !att.dataUrl ||
      att.dataUrl.startsWith('drive:') ||
      Boolean(att.driveFileId)
    ) {
      const assembled = await getAttachmentBlobAsync(att);
      if (assembled instanceof Blob) {
        resolvedBlobMap.set(att.id, assembled);
      } else {
        missingMediaNames.push(att.name || att.id);
      }
    }
  }

  const serializableAttachments = attachments.map((att) => {
    if (att.mediaBlob instanceof Blob || resolvedBlobMap.has(att.id) || att.hasLocalMediaChunks) {
      const {
        mediaBlob: _blob,
        hasLocalMediaChunks: _chunks,
        mediaChunkCount: _count,
        ...metaOnly
      } = att;
      return { ...metaOnly, dataUrl: '' };
    }
    return att;
  });
  const blobAttachments = attachments.filter((att) => resolvedBlobMap.has(att.id));
  const mediaSalt = blobAttachments.length > 0 ? generateRandomSalt() : undefined;

  const attEncrypted =
    serializableAttachments.length > 0
      ? await encryptJsonWithStandalonePassphrase(backupPassphrase, serializableAttachments)
      : null;
  const zip = new JSZip();

  const manifest = {
    app: "PRATIK'S PEN",
    formatVersion: blobAttachments.length > 0 ? 3 : 2,
    algorithm: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    exportedAt: new Date().toISOString(),
    documentCount: data.documents.length,
    storyCount: data.stories.length,
    attachmentCount: attachments.length,
    includedMediaCount: blobAttachments.length,
    missingMediaCount: missingMediaNames.length,
    ...(mediaSalt ? { mediaSalt } : {}),
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('vault.enc.json', JSON.stringify({ salt, blob }, null, 2));
  if (attEncrypted) {
    zip.file(
      'attachments.enc.json',
      JSON.stringify(
        {
          salt: attEncrypted.salt,
          blob: attEncrypted.blob,
          ...(mediaSalt ? { mediaSalt } : {}),
        },
        null,
        2
      )
    );
  }

  if (blobAttachments.length > 0 && mediaSalt) {
    const mediaKey = await deriveStandaloneKey(backupPassphrase, mediaSalt);
    const mediaFolder = zip.folder('media');
    for (const att of blobAttachments) {
      const mediaBlob = resolvedBlobMap.get(att.id);
      if (!mediaBlob || !mediaFolder) continue;
      const rawBuf = await mediaBlob.arrayBuffer();
      const packed = await encryptBinaryWithKey(mediaKey, rawBuf);
      mediaFolder.file(`${att.id}.bin`, packed, { compression: 'STORE' });
    }
  }

  const archive = await zip.generateAsync({ type: 'blob' });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(archive, `pratiks-pen-backup-${dateTag}.zip`);
  return {
    includedMediaCount: blobAttachments.length,
    missingMediaNames,
  };
}

/**
 * Restores an encrypted PRATIK'S PEN .zip backup archive (including image, sound & video attachments if present).
 */
export async function importEncryptedZipBackup(
  file: File,
  backupPassphrase: string
): Promise<{ vault: VaultData; attachments: VaultAttachment[] }> {
  const zip = await JSZip.loadAsync(file);
  const encFile = zip.file('vault.enc.json');
  if (!encFile) {
    throw new Error("Invalid PRATIK'S PEN backup archive: missing encrypted payload.");
  }
  const raw = await encFile.async('string');
  const parsed = JSON.parse(raw) as {
    salt: string;
    blob: { iv: string; ciphertext: string };
  };
  const vault = await decryptWithStandalonePassphrase(
    backupPassphrase,
    parsed.salt,
    parsed.blob
  );

  let attachments: VaultAttachment[] = [];
  const attFile = zip.file('attachments.enc.json');
  if (attFile) {
    const attRaw = await attFile.async('string');
    const attParsed = JSON.parse(attRaw) as {
      salt: string;
      blob: { iv: string; ciphertext: string };
      mediaSalt?: string;
    };
    const decoded = await decryptJsonWithStandalonePassphrase<VaultAttachment[]>(
      backupPassphrase,
      attParsed.salt,
      attParsed.blob
    );
    if (Array.isArray(decoded)) {
      let mediaSalt = attParsed.mediaSalt;
      if (!mediaSalt) {
        const manifestFile = zip.file('manifest.json');
        if (manifestFile) {
          try {
            const manifestParsed = JSON.parse(await manifestFile.async('string')) as {
              mediaSalt?: string;
            };
            mediaSalt = manifestParsed.mediaSalt;
          } catch {
            // ignore
          }
        }
      }
      const mediaKey = mediaSalt
        ? await deriveStandaloneKey(backupPassphrase, mediaSalt)
        : null;

      attachments = await Promise.all(
        decoded.map(async (att) => {
          if (mediaKey) {
            const binFile = zip.file(`media/${att.id}.bin`);
            if (binFile) {
              const packed = await binFile.async('uint8array');
              const plainBuf = await decryptBinaryWithKey(mediaKey, packed);
              return {
                ...att,
                dataUrl: '',
                mediaBlob: new Blob([plainBuf], { type: att.mimeType }),
              };
            }
          }
          return att;
        })
      );
    }
  }

  return { vault, attachments };
}

const COLLECTION_FOLDER_NAMES: Record<CollectionType, string> = {
  stories: 'Stories',
  poetry: 'Poetry',
  ideas: 'Ideas',
  journal: 'Journal',
};

const ATTACHMENT_EXT_MAP: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

function buildFolderPathSegments(
  collection: CollectionType,
  folderId: string | null,
  folderMap: Map<string, Folder>
): string[] {
  const rootLabel = COLLECTION_FOLDER_NAMES[collection] || 'Journal';
  if (!folderId) return [rootLabel];
  const chain: string[] = [];
  const visited = new Set<string>();
  let current: Folder | undefined = folderMap.get(folderId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.unshift(safeFileName(current.name || 'Folder'));
    current = current.parentId ? folderMap.get(current.parentId) : undefined;
  }
  return [rootLabel, ...chain];
}

function deduplicateZipPath(
  dirSegments: string[],
  baseName: string,
  extWithDot: string,
  usedPathsLower: Set<string>
): string {
  const cleanBase = safeFileName(baseName);
  const prefix = dirSegments.length > 0 ? `${dirSegments.join('/')}/` : '';
  let candidate = `${prefix}${cleanBase}${extWithDot}`;
  let counter = 2;
  while (usedPathsLower.has(candidate.toLowerCase())) {
    candidate = `${prefix}${cleanBase} (${counter})${extWithDot}`;
    counter += 1;
  }
  usedPathsLower.add(candidate.toLowerCase());
  return candidate;
}

function buildStoryStudioHtml(
  story: StoryProject,
  linkedChapters: { doc: VaultDocument; zipPath: string }[]
): string {
  const chapterLinksHtml =
    linkedChapters.length > 0
      ? `<ul>${linkedChapters
          .map(
            (c) =>
              `<li><a href="${escapeXml(encodeRelativeHref(`../${c.zipPath}`))}">${escapeXml(
                c.doc.title || 'Untitled Chapter'
              )}</a></li>`
          )
          .join('')}</ul>`
      : '<p class="muted">No chapters linked yet.</p>';

  const charactersHtml =
    story.characters.length > 0
      ? `<div class="grid">${story.characters
          .map(
            (ch) => `<div class="card">
        <h3>${escapeXml(ch.name)}</h3>
        ${ch.role ? `<div class="meta">${escapeXml(ch.role)}</div>` : ''}
        ${ch.traits ? `<div class="meta">Traits: ${escapeXml(ch.traits)}</div>` : ''}
        ${ch.bio ? `<p>${escapeXml(ch.bio)}</p>` : ''}
      </div>`
          )
          .join('')}</div>`
      : '<p class="muted">No characters added.</p>';

  const locationsHtml =
    story.locations.length > 0
      ? `<div class="grid">${story.locations
          .map(
            (loc) => `<div class="card">
        <h3>${escapeXml(loc.name)}</h3>
        ${loc.region ? `<div class="meta">${escapeXml(loc.region)}${loc.atmosphere ? ` · ${escapeXml(loc.atmosphere)}` : ''}</div>` : ''}
        ${loc.description ? `<p>${escapeXml(loc.description)}</p>` : ''}
      </div>`
          )
          .join('')}</div>`
      : '<p class="muted">No locations added.</p>';

  const beatsHtml =
    story.plotBeats.length > 0
      ? `<ul>${story.plotBeats
          .map(
            (b) =>
              `<li><strong>${escapeXml(b.act)} — ${escapeXml(b.title)}</strong> (${escapeXml(
                b.status
              )})${b.summary ? `<br/><span>${escapeXml(b.summary)}</span>` : ''}</li>`
          )
          .join('')}</ul>`
      : '<p class="muted">No plot beats added.</p>';

  const rulesHtml =
    story.worldRules.length > 0
      ? `<ul>${story.worldRules
          .map(
            (r) =>
              `<li><strong>${escapeXml(r.category)}: ${escapeXml(r.title)}</strong>${
                r.description ? `<br/><span>${escapeXml(r.description)}</span>` : ''
              }</li>`
          )
          .join('')}</ul>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeXml(story.title || 'Story Studio Project')}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    font-family: 'Plus Jakarta Sans', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: #F2F6F3;
    color: #18241E;
    margin: 0;
    padding: 2.5rem 1.5rem 4rem;
    line-height: 1.7;
  }
  .archive-nav { max-width: 860px; margin: 0 auto 1rem; display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 0.84rem; }
  .archive-nav a { padding: 0.42rem 0.85rem; border-radius: 10px; background: #fff; border: 1px solid rgba(24,36,30,0.14); color: #1E563E; text-decoration: none; font-weight: 600; }
  .archive-print-btn { padding: 0.45rem 0.9rem; border-radius: 10px; border: 1px solid #2D6A4F; background: #2D6A4F; color: #fff; font-weight: 600; cursor: pointer; }
  main { max-width: 860px; margin: 0 auto; background: #FFFFFF; padding: 3rem; border-radius: 18px; border: 1px solid rgba(24,36,30,0.09); box-shadow: 0 20px 50px -24px rgba(17,29,23,0.14); }
  h1 { font-family: Georgia, 'Noto Sans Bengali', serif; font-size: 2.2rem; margin: 0 0 0.4rem; color: #111D17; }
  h2 { font-family: Georgia, 'Noto Sans Bengali', serif; font-size: 1.35rem; margin: 2rem 0 0.75rem; padding-bottom: 0.35rem; border-bottom: 1px solid rgba(24,36,30,0.08); }
  .sub { color: #4A5D53; margin: 0 0 0.5rem; }
  .meta { color: #4A5D53; font-size: 0.85rem; margin-bottom: 0.4rem; }
  .muted { color: #6B7E74; font-size: 0.9rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
  .card { padding: 1rem; border-radius: 12px; background: #F7FAF8; border: 1px solid rgba(24,36,30,0.08); }
  .card h3 { margin: 0 0 0.35rem; font-size: 1.05rem; }
  .card p { margin: 0.4rem 0 0; font-size: 0.9rem; }
  ul { padding-left: 1.4rem; }
  li { margin: 0.45rem 0; }
  a { color: #1E563E; font-weight: 600; }
  @media print {
    body { background: #fff; padding: 0; }
    .archive-nav { display: none !important; }
    main { border: none; box-shadow: none; padding: 0; }
  }
</style>
</head>
<body>
  <nav class="archive-nav">
    <a href="../index.html">&larr; All Notes Library</a>
    <button type="button" class="archive-print-btn" onclick="window.print()">Print / Save PDF</button>
  </nav>
  <main>
    <h1>${escapeXml(story.title || 'Untitled Story')}</h1>
    ${story.subtitle ? `<p class="sub">${escapeXml(story.subtitle)}</p>` : ''}
    <div class="meta">${escapeXml(
      [story.seriesName, story.genre, story.author].filter(Boolean).join(' · ')
    )}</div>
    ${story.synopsis ? `<h2>Synopsis</h2><p>${escapeXml(story.synopsis)}</p>` : ''}
    <h2>Chapters (${linkedChapters.length})</h2>
    ${chapterLinksHtml}
    <h2>Plot Beats</h2>
    ${beatsHtml}
    <h2>Characters</h2>
    ${charactersHtml}
    <h2>Locations</h2>
    ${locationsHtml}
    ${rulesHtml ? `<h2>World Rules</h2>${rulesHtml}` : ''}
  </main>
</body>
</html>`;
}

interface ArchivedNoteEntry {
  doc: VaultDocument;
  zipPath: string;
  folderLabel: string;
}

interface ArchivedStoryEntry {
  story: StoryProject;
  zipPath: string;
  chapterCount: number;
}

function buildArchiveIndexHtml(
  entries: ArchivedNoteEntry[],
  storyEntries: ArchivedStoryEntry[],
  mediaCount: number
): string {
  const byCollection = new Map<CollectionType, ArchivedNoteEntry[]>([
    ['stories', []],
    ['poetry', []],
    ['ideas', []],
    ['journal', []],
  ]);

  entries.forEach((entry) => {
    const bucket = byCollection.get(entry.doc.collection) || [];
    bucket.push(entry);
    byCollection.set(entry.doc.collection, bucket);
  });

  const sectionsHtml = Array.from(byCollection.entries())
    .filter(([, list]) => list.length > 0)
    .map(([col, list]) => {
      const cards = list
        .map((item) => {
          const updated = new Date(item.doc.updatedAt).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          });
          const tags = item.doc.tags.map((t) => `#${t}`).join(' ');
          return `<a class="note-card" href="${escapeXml(encodeRelativeHref(item.zipPath))}" data-search="${escapeXml(
            `${item.doc.title} ${item.doc.subtitle} ${item.folderLabel} ${tags}`.toLowerCase()
          )}">
  <div class="note-folder">${escapeXml(item.folderLabel)}</div>
  <div class="note-title">${escapeXml(item.doc.title || 'Untitled Manuscript')}</div>
  ${item.doc.subtitle ? `<div class="note-sub">${escapeXml(item.doc.subtitle)}</div>` : ''}
  <div class="note-meta">${escapeXml(updated)}${item.doc.wordCount ? ` · ${item.doc.wordCount} words` : ''}${tags ? ` · ${escapeXml(tags)}` : ''}</div>
</a>`;
        })
        .join('\n');

      return `<section class="col-section">
  <h2>${escapeXml(COLLECTION_FOLDER_NAMES[col])} <span class="count">(${list.length})</span></h2>
  <div class="cards-grid">${cards}</div>
</section>`;
    })
    .join('\n');

  const storiesSection =
    storyEntries.length > 0
      ? `<section class="col-section">
  <h2>Story Studio <span class="count">(${storyEntries.length})</span></h2>
  <div class="cards-grid">${storyEntries
    .map(
      (s) => `<a class="note-card" href="${escapeXml(encodeRelativeHref(s.zipPath))}" data-search="${escapeXml(
        `${s.story.title} ${s.story.genre} ${s.story.seriesName}`.toLowerCase()
      )}">
  <div class="note-folder">Story Studio</div>
  <div class="note-title">${escapeXml(s.story.title)}</div>
  ${s.story.subtitle ? `<div class="note-sub">${escapeXml(s.story.subtitle)}</div>` : ''}
  <div class="note-meta">${escapeXml([s.story.genre, `${s.chapterCount} chapters`].filter(Boolean).join(' · '))}</div>
</a>`
    )
    .join('\n')}</div>
</section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PRATIK'S PEN — Offline Vault Archive</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    font-family: 'Plus Jakarta Sans', 'Noto Sans Bengali', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    background: #EFF4F0;
    color: #18241E;
    margin: 0;
    padding: 2.5rem 1.25rem 4rem;
    line-height: 1.6;
  }
  .container { max-width: 980px; margin: 0 auto; }
  header.hub-header {
    background: #FFFFFF;
    border-radius: 18px;
    padding: 2rem 2.25rem;
    border: 1px solid rgba(24,36,30,0.09);
    box-shadow: 0 18px 40px -24px rgba(17,29,23,0.14);
    margin-bottom: 1.75rem;
  }
  h1 { font-family: Georgia, 'Noto Sans Bengali', serif; font-size: 2rem; margin: 0 0 0.35rem; color: #111D17; }
  .subtitle { color: #4A5D53; font-size: 0.92rem; margin: 0 0 1rem; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.8rem; color: #235C42; margin-bottom: 1.15rem; }
  .stat-chip { background: rgba(45,106,79,0.1); padding: 4px 10px; border-radius: 8px; font-weight: 600; }
  .search-input {
    width: 100%;
    padding: 0.75rem 1rem;
    border-radius: 12px;
    border: 1px solid rgba(24,36,30,0.16);
    background: #F7FAF8;
    font-size: 0.95rem;
    color: #111D17;
    outline: none;
  }
  .search-input:focus { border-color: #2D6A4F; background: #FFFFFF; }
  .col-section { margin-top: 2rem; }
  .col-section h2 { font-family: Georgia, 'Noto Sans Bengali', serif; font-size: 1.35rem; margin: 0 0 0.9rem; color: #111D17; }
  .count { font-size: 0.9rem; color: #5C7166; font-weight: 500; }
  .cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .note-card {
    display: block;
    text-decoration: none;
    background: #FFFFFF;
    border: 1px solid rgba(24,36,30,0.1);
    border-radius: 14px;
    padding: 1.15rem 1.25rem;
    color: inherit;
    transition: border-color 0.15s, transform 0.15s;
  }
  .note-card:hover { border-color: #2D6A4F; transform: translateY(-1px); }
  .note-folder { font-size: 0.74rem; color: #235C42; font-weight: 600; margin-bottom: 0.35rem; }
  .note-title { font-size: 1.05rem; font-weight: 700; color: #111D17; margin-bottom: 0.25rem; }
  .note-sub { font-size: 0.84rem; color: #4A5D53; margin-bottom: 0.45rem; }
  .note-meta { font-size: 0.76rem; color: #6B7E74; }
</style>
</head>
<body>
  <div class="container">
    <header class="hub-header">
      <h1>PRATIK&apos;S PEN &mdash; Offline Vault Library</h1>
      <p class="subtitle">Browse your folders and notes directly offline. Open any note to read, play recordings, or tap &ldquo;Print / Save PDF&rdquo; to save as PDF.</p>
      <div class="stats">
        <span class="stat-chip">${entries.length} Notes</span>
        <span class="stat-chip">${storyEntries.length} Stories</span>
        <span class="stat-chip">${mediaCount} External Media Files</span>
        <span class="stat-chip">Exported ${escapeXml(new Date().toLocaleDateString())}</span>
      </div>
      <input type="search" id="archive-search" class="search-input" placeholder="Search notes by title, folder, or #tag..." />
    </header>
    ${sectionsHtml}
    ${storiesSection}
  </div>
  <script>
    (function () {
      var input = document.getElementById('archive-search');
      if (!input) return;
      input.addEventListener('input', function () {
        var q = (input.value || '').trim().toLowerCase();
        var cards = document.querySelectorAll('.note-card');
        for (var i = 0; i < cards.length; i++) {
          var hay = cards[i].getAttribute('data-search') || '';
          cards[i].style.display = !q || hay.indexOf(q) !== -1 ? 'block' : 'none';
        }
      });
    })();
  </script>
</body>
</html>`;
}

export interface ReadableArchiveOptions {
  includePrivate?: boolean;
  onProgress?: (pct: number, label: string) => void;
}

export interface ReadableArchiveSummary {
  documentCount: number;
  storyCount: number;
  mediaFileCount: number;
}

/**
 * Exports the entire PRATIK'S PEN vault as an unencrypted, folder-organized offline HTML webpage archive (.zip).
 * Extract anywhere on Android, iOS, Windows, or macOS to open folders, read notes, play media, or Print/Save as PDF without needing this app.
 */
export async function exportReadableHtmlZipArchive(
  data: VaultData,
  attachments: VaultAttachment[] = [],
  options?: ReadableArchiveOptions
): Promise<ReadableArchiveSummary> {
  const includePrivate = options?.includePrivate ?? true;
  const onProgress = options?.onProgress;
  const zip = new JSZip();
  const usedPathsLower = new Set<string>(['index.html', 'readme.txt']);

  const folderMap = new Map(data.folders.map((f) => [f.id, f]));
  const visibleFolders = data.folders.filter((f) => includePrivate || !f.isPrivate);
  visibleFolders.forEach((f) => {
    const segs = buildFolderPathSegments(f.collection, f.id, folderMap);
    zip.folder(segs.join('/'));
  });

  const visibleDocs = data.documents.filter((d) => includePrivate || !d.isPrivate);
  const inlineUrlCache = new Map<string, string>();
  const mediaArchivePaths = new Map<string, string>();
  let mediaFileCount = 0;

  // Store attachments > 1.5 MB inside _media/ with uncompressed STORE so audio/video playback is snappy
  const totalAtts = attachments.length;
  for (let i = 0; i < totalAtts; i++) {
    const att = attachments[i];
    const shouldExternalize =
      att.sizeBytes > ARCHIVE_INLINE_MEDIA_LIMIT_BYTES ||
      att.mediaBlob instanceof Blob ||
      att.hasLocalMediaChunks ||
      !att.dataUrl ||
      att.dataUrl.startsWith('drive:') ||
      Boolean(att.driveFileId);

    if (!shouldExternalize) continue;

    onProgress?.(
      Math.round(((i + 1) / Math.max(1, totalAtts)) * 35),
      `Packaging media (${i + 1}/${totalAtts})...`
    );

    const blob = await getAttachmentBlobAsync(att);
    if (!blob) continue;

    const ext = ATTACHMENT_EXT_MAP[att.mimeType] || 'bin';
    const baseName = safeFileName(att.name).replace(
      new RegExp(`\\.${ext}$`, 'i'),
      ''
    );
    const mediaZipPath = deduplicateZipPath(
      ['_media'],
      baseName,
      `.${ext}`,
      usedPathsLower
    );
    const rawBuf = await blob.arrayBuffer();
    zip.file(mediaZipPath, new Uint8Array(rawBuf), { compression: 'STORE' });
    mediaArchivePaths.set(att.id, mediaZipPath);
    mediaFileCount += 1;
  }

  const archivedEntries: ArchivedNoteEntry[] = [];
  const docPathById = new Map<string, string>();

  for (let i = 0; i < visibleDocs.length; i++) {
    const doc = visibleDocs[i];
    onProgress?.(
      35 + Math.round(((i + 1) / Math.max(1, visibleDocs.length)) * 50),
      `Generating webpage ${i + 1} of ${visibleDocs.length}...`
    );

    const dirSegments = buildFolderPathSegments(doc.collection, doc.folderId, folderMap);
    const noteZipPath = deduplicateZipPath(
      dirSegments,
      doc.title || 'Untitled Manuscript',
      '.html',
      usedPathsLower
    );
    const depth = dirSegments.length;
    const relPrefix = '../'.repeat(depth);

    const perNoteMediaMap = new Map<string, string>();
    mediaArchivePaths.forEach((targetPath, attId) => {
      perNoteMediaMap.set(attId, `${relPrefix}${targetPath}`);
    });

    const html = await buildStandaloneDocumentHtml(doc, attachments, {
      indexHref: `${relPrefix}index.html`,
      folderBreadcrumb: dirSegments.join(' / '),
      mediaRelativePathMap: perNoteMediaMap,
      inlineUrlCache,
    });

    zip.file(noteZipPath, html);
    docPathById.set(doc.id, noteZipPath);
    archivedEntries.push({
      doc,
      zipPath: noteZipPath,
      folderLabel: dirSegments.join(' / '),
    });
  }

  const archivedStories: ArchivedStoryEntry[] = [];
  if (data.stories.length > 0) {
    for (const story of data.stories) {
      const storyZipPath = deduplicateZipPath(
        ['Story Studio'],
        story.title || 'Untitled Story',
        '.html',
        usedPathsLower
      );
      const linkedChapters = visibleDocs
        .filter((d) => d.storyProjectId === story.id)
        .sort((a, b) => (a.chapterNumber || 0) - (b.chapterNumber || 0))
        .map((d) => ({
          doc: d,
          zipPath: docPathById.get(d.id) || '',
        }))
        .filter((item) => Boolean(item.zipPath));

      zip.file(storyZipPath, buildStoryStudioHtml(story, linkedChapters));
      archivedStories.push({
        story,
        zipPath: storyZipPath,
        chapterCount: linkedChapters.length,
      });
    }
  }

  zip.file('index.html', buildArchiveIndexHtml(archivedEntries, archivedStories, mediaFileCount));
  zip.file(
    'README.txt',
    [
      "PRATIK'S PEN — Portable Offline Vault Archive",
      '==============================================',
      `Exported: ${new Date().toISOString()}`,
      `Notes: ${archivedEntries.length}`,
      `Stories: ${archivedStories.length}`,
      `External Media Files: ${mediaFileCount}`,
      '',
      'How to use:',
      '1. Extract / Unzip this entire folder on your phone, tablet, or computer.',
      '2. Open index.html in Chrome, Safari, Edge, or any browser to browse all notes and folders.',
      '3. Or browse inside Collections (Stories, Poetry, Ideas, Journal) and open any .html file.',
      '4. Inside any opened note, click "Print / Save PDF" to save a clean PDF copy.',
    ].join('\n')
  );

  onProgress?.(92, 'Compressing readable .zip archive...');
  const archiveBlob = await zip.generateAsync({ type: 'blob' });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(archiveBlob, `pratiks-pen-readable-${dateTag}.zip`);
  onProgress?.(100, 'Done');

  return {
    documentCount: archivedEntries.length,
    storyCount: archivedStories.length,
    mediaFileCount,
  };
}

/**
 * Decrypts an existing encrypted PRATIK'S PEN backup .zip and immediately converts it into a
 * folder-structured readable HTML + media .zip archive without overwriting the current vault.
 */
export async function convertEncryptedZipToReadableArchive(
  file: File,
  backupPassphrase: string,
  options?: ReadableArchiveOptions
): Promise<ReadableArchiveSummary> {
  options?.onProgress?.(10, 'Decrypting backup archive...');
  const { vault, attachments } = await importEncryptedZipBackup(file, backupPassphrase);
  return exportReadableHtmlZipArchive(vault, attachments, options);
}
