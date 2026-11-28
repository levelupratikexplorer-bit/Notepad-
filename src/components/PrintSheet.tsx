import React, { useMemo } from 'react';
import type { VaultAttachment, VaultDocument } from '../types/vault';
import { sanitizeEditorHtml } from '../utils/textMetrics';

interface PrintSheetProps {
  doc: VaultDocument | null;
  attachments?: VaultAttachment[];
}

export const PrintSheet: React.FC<PrintSheetProps> = ({ doc, attachments = [] }) => {
  const hydratedHtml = useMemo(() => {
    if (!doc) return '';
    const clean = sanitizeEditorHtml(doc.content);
    if (!attachments.length || typeof DOMParser === 'undefined') return clean;

    const map = new Map(attachments.map((a) => [a.id, a]));
    const parsed = new DOMParser().parseFromString(clean, 'text/html');
    parsed.querySelectorAll<HTMLElement>('figure.ink-image-block').forEach((fig) => {
      const size = fig.getAttribute('data-size');
      const customW = Number(fig.getAttribute('data-width'));
      if (size === 'custom' && Number.isFinite(customW) && customW >= 100) {
        if (fig.closest('.ink-image-row')) {
          fig.style.flex = `${Math.round(customW)} 1 0`;
        } else {
          fig.style.width = `${Math.round(customW)}px`;
        }
      }
      const img = fig.querySelector<HTMLImageElement>('img[data-att-id]');
      const attId = img?.getAttribute('data-att-id') || fig.getAttribute('data-att-id');
      const att = attId ? map.get(attId) : undefined;
      if (img && att) {
        img.setAttribute('src', att.dataUrl);
      }
    });
    return parsed.body.innerHTML;
  }, [doc, attachments]);

  if (!doc) return null;

  return (
    <div className="hidden print-only p-10 max-w-3xl mx-auto text-gray-900 bg-white">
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
