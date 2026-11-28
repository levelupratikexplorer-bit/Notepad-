import JSZip from 'jszip';
import type { VaultAttachment, VaultData, VaultDocument } from '../types/vault';
import {
  decryptJsonWithStandalonePassphrase,
  decryptWithStandalonePassphrase,
  encryptJsonWithStandalonePassphrase,
  encryptWithStandalonePassphrase,
} from './cryptoVault';
import { htmlToPlainText } from './textMetrics';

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
  const attEncrypted =
    attachments.length > 0
      ? await encryptJsonWithStandalonePassphrase(backupPassphrase, attachments)
      : null;
  const zip = new JSZip();

  const manifest = {
    app: "PRATIK'S PEN",
    formatVersion: 2,
    algorithm: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    exportedAt: new Date().toISOString(),
    documentCount: data.documents.length,
    storyCount: data.stories.length,
    attachmentCount: attachments.length,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('vault.enc.json', JSON.stringify({ salt, blob }, null, 2));
  if (attEncrypted) {
    zip.file(
      'attachments.enc.json',
      JSON.stringify({ salt: attEncrypted.salt, blob: attEncrypted.blob }, null, 2)
    );
  }

  const archive = await zip.generateAsync({ type: 'blob' });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(archive, `pratiks-pen-backup-${dateTag}.zip`);
}

/**
 * Restores an encrypted PRATIK'S PEN .zip backup archive (including image attachments if present).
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
    };
    const decoded = await decryptJsonWithStandalonePassphrase<VaultAttachment[]>(
      backupPassphrase,
      attParsed.salt,
      attParsed.blob
    );
    if (Array.isArray(decoded)) {
      attachments = decoded;
    }
  }

  return { vault, attachments };
}
