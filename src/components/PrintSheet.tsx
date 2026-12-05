import React, { useMemo } from 'react';
import type { VaultAttachment, VaultDocument } from '../types/vault';
import { getCachedAttachmentUrls } from '../utils/attachmentStore';
import { sanitizeEditorHtml } from '../utils/textMetrics';

interface PrintSheetProps {
  doc: VaultDocument | null;
  attachments?: VaultAttachment[];
}

export const PrintSheet: React.FC<PrintSheetProps> = ({ doc, attachments = [] }) => {
  const hydratedHtml = useMemo(() => {
    if (!doc) return '';
    const clean = sanitizeEditorHtml(doc.content);
    if (typeof DOMParser === 'undefined') return clean;

    const map = new Map(attachments.map((a) => [a.id, a]));
    const parsed = new DOMParser().parseFromString(clean, 'text/html');
    parsed.querySelectorAll<HTMLElement>('div.ink-image-row').forEach((row) => {
      const rowPct = Number(row.getAttribute('data-pct'));
      if (Number.isFinite(rowPct) && rowPct >= 25 && rowPct <= 100) {
        row.style.width = `${Math.round(rowPct)}%`;
        row.style.maxWidth = `${Math.round(rowPct)}%`;
      }
    });
    parsed.querySelectorAll<HTMLElement>('figure.ink-image-block').forEach((fig) => {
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
      const attId = img?.getAttribute('data-att-id') || fig.getAttribute('data-att-id');
      const att = attId ? map.get(attId) : undefined;
      if (img) {
        img.setAttribute('loading', 'eager');
        img.setAttribute('decoding', 'sync');
        if (att) {
          const { fullUrl } = getCachedAttachmentUrls(att);
          img.setAttribute('src', fullUrl || att.dataUrl);
        }
      }
    });
    parsed.querySelectorAll<HTMLElement>('figure.ink-media-block').forEach((fig) => {
      const mediaType = fig.getAttribute('data-media-type') === 'video' ? 'Video Recording' : 'Sound Recording';
      const titleEl = fig.querySelector('.ink-media-title');
      if (titleEl && titleEl.textContent) {
        titleEl.textContent = `${mediaType}: ${titleEl.textContent}`;
      }
    });
    return parsed.body.innerHTML;
  }, [doc, attachments]);

  if (!doc) return null;

  return (
    <div
      id="ink-print-sheet"
      aria-hidden="true"
      className="print-only p-10 max-w-3xl mx-auto text-gray-900 bg-white"
    >
      <div className="border-b border-gray-300 pb-4 mb-6">
        <div className="text-xs uppercase tracking-widest text-gray-500 mb-2">
          PRATIK&apos;S PEN Manuscript · {doc.collection}
        </div>
        <h1 className="font-editorial text-4xl font-bold text-gray-900">
          {doc.title || 'Untitled Manuscript'}
        </h1>
        {doc.subtitle && <p className="text-base text-gray-600 mt-1">{doc.subtitle}</p>}
      </div>
      <div
        className="ink-editor-content prose max-w-none leading-relaxed text-[15px]"
        style={{ fontFamily: "'Plus Jakarta Sans', 'Noto Sans Bengali', serif" }}
        dangerouslySetInnerHTML={{ __html: hydratedHtml }}
      />
    </div>
  );
};
