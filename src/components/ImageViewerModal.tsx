import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { VaultAttachment } from '../types/vault';
import { getCachedAttachmentUrls } from '../utils/attachmentStore';

export interface ViewerImageItem {
  attachment: VaultAttachment;
  caption?: string;
}

interface ImageViewerModalProps {
  isOpen: boolean;
  images: ViewerImageItem[];
  initialIndex: number;
  onClose: () => void;
}

export const ImageViewerModal: React.FC<ImageViewerModalProps> = ({
  isOpen,
  images,
  initialIndex,
  onClose,
}) => {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [zoomMode, setZoomMode] = useState<'fit' | 'actual' | 'custom'>('fit');
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const clamped = Math.max(0, Math.min(images.length - 1, initialIndex));
    setCurrentIndex(clamped);
    setZoomMode('fit');
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, [isOpen, initialIndex, images.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        e.preventDefault();
        setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
        setZoomMode('fit');
        setScale(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        e.preventDefault();
        setCurrentIndex((prev) => (prev + 1) % images.length);
        setZoomMode('fit');
        setScale(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoomMode('custom');
        setScale((s) => Math.min(4, Number((s + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoomMode('custom');
        setScale((s) => Math.max(0.25, Number((s - 0.25).toFixed(2))));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoomMode('fit');
        setScale(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, images.length, onClose]);

  if (!isOpen || images.length === 0) return null;

  const current = images[currentIndex] || images[0];
  if (!current) return null;

  const { fullUrl } = getCachedAttachmentUrls(current.attachment);

  const computeActualScale = (): number => {
    const vp = viewportRef.current;
    if (!vp) return 1;
    const maxW = Math.max(200, vp.clientWidth - 64);
    const maxH = Math.max(200, vp.clientHeight - 64);
    const fitScale = Math.min(
      1,
      maxW / Math.max(1, current.attachment.width),
      maxH / Math.max(1, current.attachment.height)
    );
    // Relative CSS transform to show natural 1:1 pixels inside the fit container
    return fitScale > 0 ? Math.min(4, Math.max(1, Number((1 / fitScale).toFixed(2)))) : 1;
  };

  const handleZoomIn = () => {
    setZoomMode('custom');
    setScale((s) => Math.min(4, Number((s + 0.25).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoomMode('custom');
    setScale((s) => {
      const next = Math.max(0.25, Number((s - 0.25).toFixed(2)));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleFit = () => {
    setZoomMode('fit');
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const handleActualSize = () => {
    const actualRelScale = computeActualScale();
    setZoomMode('actual');
    setScale(actualRelScale);
    setPan({ x: 0, y: 0 });
  };

  const goPrev = () => {
    if (images.length <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
    handleFit();
  };

  const goNext = () => {
    if (images.length <= 1) return;
    setCurrentIndex((prev) => (prev + 1) % images.length);
    handleFit();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scale <= 1 && zoomMode === 'fit') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragOriginRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragOriginRef.current) return;
    setPan({
      x: dragOriginRef.current.panX + (e.clientX - dragOriginRef.current.x),
      y: dragOriginRef.current.panY + (e.clientY - dragOriginRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragOriginRef.current = null;
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen Image Viewer"
    >
      {/* Top Bar */}
      <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-white/10 bg-black/40 text-white shrink-0">
        <div className="min-w-0 flex items-center gap-3">
          <span className="text-xs font-medium text-emerald-300 font-mono-tabular shrink-0">
            {currentIndex + 1} / {images.length}
          </span>
          <span className="text-xs sm:text-sm text-white/90 truncate">
            {current.attachment.name}
          </span>
          <span className="hidden md:inline text-[11px] text-white/55 font-mono-tabular shrink-0">
            {current.attachment.width}×{current.attachment.height} ·{' '}
            {formatBytes(current.attachment.sizeBytes)}
          </span>
        </div>

        {/* Zoom & Close Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom Out (-)"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-2 text-xs font-mono-tabular text-white/85 min-w-[46px] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom In (+)"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleFit}
            title="Fit to Screen (0)"
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              zoomMode === 'fit'
                ? 'bg-emerald-600 text-white'
                : 'bg-white/10 hover:bg-white/20 text-white/90'
            }`}
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Fit</span>
          </button>

          <button
            type="button"
            onClick={handleActualSize}
            title="Actual Size (1:1)"
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              zoomMode === 'actual'
                ? 'bg-emerald-600 text-white'
                : 'bg-white/10 hover:bg-white/20 text-white/90'
            }`}
          >
            <Maximize className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">1:1</span>
          </button>

          <div className="w-px h-5 bg-white/15 mx-1" />

          <button
            type="button"
            onClick={onClose}
            title="Close Viewer (Esc)"
            className="p-2 rounded-lg bg-white/10 hover:bg-red-500/80 text-white transition-colors cursor-pointer"
            aria-label="Close viewer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div
        ref={viewportRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative flex-1 overflow-hidden flex items-center justify-center p-4 sm:p-8 ${
          scale > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
        }`}
      >
        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            title="Previous Image (Left Arrow)"
            className="absolute left-3 sm:left-6 z-20 p-2.5 rounded-full bg-black/60 hover:bg-black/85 border border-white/15 text-white transition-all cursor-pointer"
            aria-label="Previous image"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={fullUrl}
          alt={current.caption || current.attachment.name}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={() => (zoomMode === 'fit' ? handleActualSize() : handleFit())}
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 160ms ease',
            maxWidth: zoomMode === 'actual' ? 'none' : '100%',
            maxHeight: zoomMode === 'actual' ? 'none' : '100%',
          }}
          className="object-contain rounded-lg shadow-2xl select-none"
        />

        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            title="Next Image (Right Arrow)"
            className="absolute right-3 sm:right-6 z-20 p-2.5 rounded-full bg-black/60 hover:bg-black/85 border border-white/15 text-white transition-all cursor-pointer"
            aria-label="Next image"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Caption Footer */}
      {current.caption && (
        <div className="px-6 py-3 bg-black/55 border-t border-white/10 text-center shrink-0">
          <p className="text-sm text-white/90 max-w-2xl mx-auto">{current.caption}</p>
        </div>
      )}
    </div>
  );
};
