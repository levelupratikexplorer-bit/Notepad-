import JSZip from 'jszip';
import type { VaultAttachment, VaultData, VaultDocument } from '../types/vault';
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
  const cleaned = title.trim().replace(/[\\/:*?"<>|]+/g, '_');
  return cleaned || 'pratiks_pen_manuscript';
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

export async function exportDocumentAsHtml(
  doc: VaultDocument,
  attachments: VaultAttachment[] = []
) {
  const clean = sanitizeEditorHtml(doc.content);
  let hydrated = clean;
  if (typeof DOMParser !== 'undefined') {
    const map = new Map(attachments.map((a) => [a.id, a]));
    const parsed = new DOMParser().parseFromString(clean, 'text/html');
    const resolvedDataUrls = new Map<string, string>();
    const resolveAttUrl = async (att: VaultAttachment): Promise<string> => {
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
        const srcUrl = await resolveAttUrl(att);
        if (srcUrl) img.setAttribute('src', srcUrl);
      }
    }
    const mediaFigs = Array.from(
      parsed.querySelectorAll<HTMLElement>('figure.ink-media-block')
    );
    for (const fig of mediaFigs) {
      const pct = Number(fig.getAttribute('data-pct'));
      if (Number.isFinite(pct) && pct >= 25 && pct <= 100) {
        fig.style.width = `${Math.round(pct)}%`;
        fig.style.maxWidth = `${Math.round(pct)}%`;
      }
      const media = fig.querySelector<HTMLMediaElement>('audio[data-att-id], video[data-att-id]');
      const aid = media?.getAttribute('data-att-id') || fig.getAttribute('data-att-id');
      const att = aid ? map.get(aid) : undefined;
      if (media && att) {
        const srcUrl = await resolveAttUrl(att);
        if (srcUrl) media.setAttribute('src', srcUrl);
      }
    }
    hydrated = parsed.body.innerHTML;
  }

  const html = `<!DOCTYPE html>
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
    width: 100%;
    max-width: 100%;
    background: #ffffff;
  }
  figure.ink-media-block[data-align='left'] { margin-left: 0; margin-right: auto; }
  figure.ink-media-block[data-align='right'] { margin-left: auto; margin-right: 0; }
  figure.ink-media-block[data-align='center'] { margin-left: auto; margin-right: auto; }
  figure.ink-media-block .ink-media-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0.65rem 1rem; background: #EEF4F0; border-bottom: 1px solid rgba(24,36,30,0.08); font-size: 0.84rem; }
  figure.ink-media-block .ink-media-title { font-weight: 600; color: #111D17; }
  figure.ink-media-block .ink-media-duration { font-size: 0.75rem; color: #235C42; background: rgba(45,106,79,0.12); padding: 2px 8px; border-radius: 6px; font-variant-numeric: tabular-nums; }
  figure.ink-media-block audio { display: block; width: 100%; padding: 10px 14px; background: #ffffff; }
  figure.ink-media-block video { display: block; width: 100%; max-height: 480px; background: #0b100e; }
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
    main { max-width: none; border: none; box-shadow: none; padding: 0; }
    footer.doc-footer { display: none; }
  }
</style>
</head>
<body>
  <main>
    <header class="doc-header">
      <h1 class="doc-title">${escapeXml(doc.title || 'Untitled Manuscript')}</h1>
      ${doc.subtitle ? `<p class="doc-sub">${escapeXml(doc.subtitle)}</p>` : ''}
    </header>
    <div class="ink-editor-content">${hydrated}</div>
    <footer class="doc-footer">PRATIK&apos;S PEN</footer>
  </main>
</body>
</html>`;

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
export async function exportEncryptedZipBackup(
  data: VaultData,
  backupPassphrase: string,
  attachments: VaultAttachment[] = []
) {
  const { salt, blob } = await encryptWithStandalonePassphrase(backupPassphrase, data);
  const resolvedBlobMap = new Map<string, Blob>();
  for (const att of attachments) {
    if (att.mediaBlob instanceof Blob) {
      resolvedBlobMap.set(att.id, att.mediaBlob);
    } else if (att.hasLocalMediaChunks || !att.dataUrl) {
      const assembled = await getAttachmentBlobAsync(att);
      if (assembled instanceof Blob) {
        resolvedBlobMap.set(att.id, assembled);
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
