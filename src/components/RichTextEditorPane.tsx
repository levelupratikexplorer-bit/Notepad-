import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudUpload,
  Columns2,
  Columns3,
  Copy,
  Crop,
  Download,
  Eraser,
  Expand,
  FileText,
  Film,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize,
  Maximize2,
  MessageSquareText,
  Mic,
  Minimize2,
  Music,
  Pencil,
  Pin,
  Plus,
  Printer,
  Quote,
  Redo2,
  RefreshCw,
  Replace,
  Search,
  Star,
  Trash2,
  Underline,
  Undo2,
  Unlink,
  Upload,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import type {
  CollectionType,
  DocumentProperty,
  EditorPreferences,
  Folder,
  ImageAlignMode,
  ImageDisplaySize,
  ImageFitMode,
  StoryProject,
  VaultAttachment,
  VaultDocument,
} from '../types/vault';
import {
  getCachedAttachmentUrls,
  resolveAttachmentMediaResultAsync,
  resolveAttachmentMediaUrlAsync,
  type MediaLoadStatus,
} from '../utils/attachmentStore';
import {
  exportDocumentAsDocx,
  exportDocumentAsHtml,
  exportDocumentAsMarkdown,
} from '../utils/exportDocuments';
import {
  copyAttachmentImageToClipboard,
  isSupportedImageFile,
  processImageFile,
} from '../utils/imageProcessor';
import {
  formatFileSizeShort,
  formatMediaDuration,
  getAttachmentMediaKind,
  isCloudSyncableAttachment,
  isDriveBackedAttachment,
  isSupportedAudioVideoFile,
  processAudioVideoFile,
} from '../utils/mediaProcessor';
import {
  computeTextMetrics,
  extractWikiLinks,
  formatRelativeDate,
  sanitizeEditorHtml,
} from '../utils/textMetrics';
import {
  type CaretInsertionAnchor,
  captureCaretAnchor,
  insertBlocksAtCaret,
} from '../utils/editorBlockInsertion';
import {
  HIGHLIGHT_PRESETS,
  type HighlightChoice,
  applyHighlightToSelection,
  getSelectionHighlightContext,
  loadLastHighlightChoice,
  loadRecentHighlightChoices,
  normalizeHexColor,
  recordRecentHighlightChoice,
  removeHighlightFromSelection,
} from '../utils/textHighlight';
import { HighlightPalettePopover } from './HighlightPalettePopover';
import { ImageViewerModal, type ViewerImageItem } from './ImageViewerModal';
import { MediaRecorderModal } from './MediaRecorderModal';

interface RichTextEditorPaneProps {
  doc: VaultDocument;
  allDocuments: VaultDocument[];
  folders: Folder[];
  stories: StoryProject[];
  attachments: VaultAttachment[];
  showPrivateFolders?: boolean;
  preferences: EditorPreferences;
  isFocusMode?: boolean;
  isSplitMode?: boolean;
  paneLabel?: string;
  isDriveConnected?: boolean;
  driveUploadProgress?: Record<string, number>;
  onConnectDrive?: () => Promise<void> | void;
  onUploadAttachmentToDrive?: (attId: string) => Promise<void> | void;
  onUpdateDocument: (docId: string, patch: Partial<VaultDocument>) => void;
  onAddAttachments: (newAttachments: VaultAttachment[]) => Promise<void> | void;
  onUpdateAttachment: (attId: string, patch: Partial<VaultAttachment>) => Promise<void> | void;
  onUpdatePreferences: (patch: Partial<EditorPreferences>) => void;
  onSelectDocument: (docId: string) => void;
  onOpenInOtherPane?: (docId: string) => void;
  onToggleSplit?: () => void;
  onToggleFocusMode?: () => void;
  onClosePane?: () => void;
  onPrintDocument: (doc: VaultDocument) => void;
}

interface ImageBlockMeta {
  attId: string;
  size: ImageDisplaySize;
  fit: ImageFitMode;
  align: ImageAlignMode;
  width?: number;
  photoPct: number;
  caption: string;
  inRow: boolean;
  rowIndex: number;
  rowCount: number;
  rowAlign: ImageAlignMode;
  rowSize: ImageDisplaySize;
  rowPct: number;
  rowGap: 'compact' | 'normal' | 'wide';
  canJoinAdjacent: boolean;
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
  };
  rowRect?: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
  };
}

interface MediaBlockMeta {
  attId: string;
  mediaType: 'audio' | 'video';
  title: string;
  durationText: string;
  align: 'left' | 'center' | 'right';
  pct: number;
  caption: string;
  isBroken: boolean;
  mediaStatus: MediaLoadStatus;
  statusNote: string;
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
  };
}

interface MissingMediaOverlayItem {
  attId: string;
  title: string;
  status: MediaLoadStatus;
  message: string;
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
  };
}

export const RichTextEditorPane: React.FC<RichTextEditorPaneProps> = ({
  doc,
  allDocuments,
  folders,
  stories,
  attachments,
  showPrivateFolders = false,
  preferences,
  isFocusMode = false,
  isSplitMode = false,
  paneLabel,
  isDriveConnected = false,
  driveUploadProgress = {},
  onConnectDrive,
  onUploadAttachmentToDrive,
  onUpdateDocument,
  onAddAttachments,
  onUpdateAttachment,
  onUpdatePreferences,
  onSelectDocument,
  onOpenInOtherPane,
  onToggleSplit,
  onToggleFocusMode,
  onClosePane,
  onPrintDocument,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaFileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceMediaInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const savedAnchorRef = useRef<CaretInsertionAnchor | null>(null);
  const pendingMediaAnchorRef = useRef<CaretInsertionAnchor | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastDocIdRef = useRef<string>(doc.id);
  const pendingPatchRef = useRef<{ docId: string; patch: Partial<VaultDocument> } | null>(null);
  const onUpdateDocRef = useRef(onUpdateDocument);
  onUpdateDocRef.current = onUpdateDocument;

  const selectedFigureRef = useRef<HTMLElement | null>(null);
  const selectedMediaRef = useRef<HTMLElement | null>(null);
  const hoveredFigureRef = useRef<HTMLElement | null>(null);
  const replaceTargetFigureRef = useRef<HTMLElement | null>(null);
  const replaceTargetMediaRef = useRef<HTMLElement | null>(null);
  const besideTargetFigureRef = useRef<HTMLElement | null>(null);

  const [title, setTitle] = useState(doc.title);
  const [subtitle, setSubtitle] = useState(doc.subtitle);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [showProperties, setShowProperties] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showWikiPicker, setShowWikiPicker] = useState(false);
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [recorderModalMode, setRecorderModalMode] = useState<'audio' | 'video' | null>(null);
  const [isAddingBesideMode, setIsAddingBesideMode] = useState(false);
  const [isVaultMultiSelect, setIsVaultMultiSelect] = useState(false);
  const [selectedVaultAttIds, setSelectedVaultAttIds] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');

  // Image & media upload, drag-drop, error & contextual toolbar states
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    label: string;
    progress: number;
  } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [copiedAttId, setCopiedAttId] = useState<string | null>(null);

  const [selectedMeta, setSelectedMeta] = useState<ImageBlockMeta | null>(null);
  const [selectedMediaMeta, setSelectedMediaMeta] = useState<MediaBlockMeta | null>(null);
  const [missingMediaOverlays, setMissingMediaOverlays] = useState<MissingMediaOverlayItem[]>([]);
  const [hoveredMeta, setHoveredMeta] = useState<ImageBlockMeta | null>(null);
  const [isEditingCaption, setIsEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState('');
  const isComposingCaptionRef = useRef(false);
  const [isRenamingMedia, setIsRenamingMedia] = useState(false);
  const [mediaNameDraft, setMediaNameDraft] = useState('');
  const isComposingMediaNameRef = useRef(false);
  const skipRenameBlurRef = useRef(false);
  const [renamingVaultMediaId, setRenamingVaultMediaId] = useState<string | null>(null);
  const [vaultMediaNameDraft, setVaultMediaNameDraft] = useState('');
  const [resizingLabel, setResizingLabel] = useState<string | null>(null);

  // Fullscreen image viewer state
  const [viewerImages, setViewerImages] = useState<ViewerImageItem[]>([]);
  const [viewerInitialIndex, setViewerInitialIndex] = useState(0);
  const [isViewerOpen, setIsViewerOpen] = useState(false);

  // Smart Text Highlighter state & unified Undo/Redo history
  const [lastHighlightChoice, setLastHighlightChoice] = useState<HighlightChoice>(() =>
    loadLastHighlightChoice()
  );
  const [recentHighlightChoices, setRecentHighlightChoices] = useState<HighlightChoice[]>(() =>
    loadRecentHighlightChoices()
  );
  const [showToolbarHighlightPicker, setShowToolbarHighlightPicker] = useState(false);
  const [showFloatingPalette, setShowFloatingPalette] = useState(false);
  const [floatingHighlightPos, setFloatingHighlightPos] = useState<{
    top: number;
    left: number;
    bottom: number;
    placeBelow: boolean;
  } | null>(null);
  const [floatingHighlightCtx, setFloatingHighlightCtx] = useState<{
    hasSelection: boolean;
    insideHighlight: boolean;
    activeColor: string | null;
    fullyHighlightedWithActive: boolean;
  } | null>(null);
  const isPointerSelectingRef = useRef(false);
  const typingCheckpointTimerRef = useRef<number | null>(null);
  const historyRef = useRef<{
    docId: string;
    stack: { html: string; caretOffset: number | null }[];
    index: number;
  }>({
    docId: doc.id,
    stack: [],
    index: -1,
  });

  const attachmentMap = useMemo(
    () => new Map(attachments.map((a) => [a.id, a])),
    [attachments]
  );

  const docPrivacyMap = useMemo(
    () => new Map(allDocuments.map((d) => [d.id, Boolean(d.isPrivate)])),
    [allDocuments]
  );

  // Filter Vault Gallery to hide attachments exclusively belonging to hidden private notes
  const reusableVaultImages = useMemo(() => {
    return attachments.filter((att) => {
      if (getAttachmentMediaKind(att) !== 'image') return false;
      if (showPrivateFolders) return true;
      if (!att.noteIds.length) return true;
      return att.noteIds.some((nid) => docPrivacyMap.get(nid) !== true);
    });
  }, [attachments, showPrivateFolders, docPrivacyMap]);

  const reusableVaultMedia = useMemo(() => {
    return attachments.filter((att) => {
      if (getAttachmentMediaKind(att) === 'image') return false;
      if (showPrivateFolders) return true;
      if (!att.noteIds.length) return true;
      return att.noteIds.some((nid) => docPrivacyMap.get(nid) !== true);
    });
  }, [attachments, showPrivateFolders, docPrivacyMap]);

  const flushPendingSave = () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pendingPatchRef.current) {
      const { docId, patch } = pendingPatchRef.current;
      pendingPatchRef.current = null;
      onUpdateDocRef.current(docId, patch);
      setSaveState('saved');
    }
  };

  const isImageBlockOrRow = (el: Element | null): boolean =>
    Boolean(
      el instanceof HTMLElement &&
        (el.classList.contains('ink-image-block') || el.classList.contains('ink-image-row'))
    );

  const isMediaOrImageBlock = (el: Element | null): boolean =>
    isImageBlockOrRow(el) ||
    Boolean(el instanceof HTMLElement && el.classList.contains('ink-media-block'));

  const readFigureMeta = useCallback((figureEl: HTMLElement | null): ImageBlockMeta | null => {
    if (!figureEl || !canvasContainerRef.current || !figureEl.isConnected) return null;
    const attId = figureEl.getAttribute('data-att-id') || '';
    if (!attId) return null;

    const containerRect = canvasContainerRef.current.getBoundingClientRect();
    const figRect = figureEl.getBoundingClientRect();
    const editorWidth = Math.max(240, editorRef.current?.clientWidth || containerRect.width || 720);
    const sizeAttr = (figureEl.getAttribute('data-size') || 'medium') as ImageDisplaySize;
    const fitAttr = (figureEl.getAttribute('data-fit') || 'fit') as ImageFitMode;
    const alignAttr = (figureEl.getAttribute('data-align') || 'center') as ImageAlignMode;
    const widthNum = Number(figureEl.getAttribute('data-width'));
    const rawFigPct = Number(figureEl.getAttribute('data-pct'));
    const captionEl = figureEl.querySelector('figcaption.ink-image-caption');

    const rowEl = figureEl.parentElement?.classList.contains('ink-image-row')
      ? figureEl.parentElement
      : null;
    const rowFigures = rowEl
      ? Array.from(rowEl.children).filter(
          (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
        )
      : [];
    const inRow = Boolean(rowEl && rowFigures.length >= 2);
    const rowIndex = inRow ? rowFigures.indexOf(figureEl) : 0;
    const rowAlign = (rowEl?.getAttribute('data-align') || 'center') as ImageAlignMode;
    const rowSize = (rowEl?.getAttribute('data-size') || '100') as ImageDisplaySize;
    const rawRowPct = Number(rowEl?.getAttribute('data-pct'));
    const rawGap = rowEl?.getAttribute('data-gap');
    const rowGap: 'compact' | 'normal' | 'wide' =
      rawGap === 'compact' || rawGap === 'wide' ? rawGap : 'normal';

    const rowRectRaw = rowEl?.getBoundingClientRect();
    const rowPct = inRow
      ? Number.isFinite(rawRowPct) && rawRowPct >= 25 && rawRowPct <= 100
        ? Math.round(rawRowPct)
        : rowRectRaw && editorWidth > 0
          ? Math.max(25, Math.min(100, Math.round((rowRectRaw.width / editorWidth) * 100)))
          : 100
      : 100;

    let photoPct = 45;
    if (inRow) {
      const totalFigWidths = rowFigures.reduce((sum, f) => sum + f.getBoundingClientRect().width, 0);
      if (Number.isFinite(rawFigPct) && rawFigPct >= 10 && rawFigPct <= 100) {
        photoPct = Math.round(rawFigPct);
      } else if (totalFigWidths > 0) {
        photoPct = Math.max(10, Math.min(90, Math.round((figRect.width / totalFigWidths) * 100)));
      } else {
        photoPct = Math.round(100 / Math.max(1, rowFigures.length));
      }
    } else if (Number.isFinite(rawFigPct) && rawFigPct >= 10 && rawFigPct <= 100) {
      photoPct = Math.round(rawFigPct);
    } else if (editorWidth > 0) {
      photoPct = Math.max(15, Math.min(100, Math.round((figRect.width / editorWidth) * 100)));
    }

    const canJoinAdjacent = inRow && rowEl
      ? isImageBlockOrRow(rowEl.previousElementSibling) || isImageBlockOrRow(rowEl.nextElementSibling)
      : isImageBlockOrRow(figureEl.previousElementSibling) ||
        isImageBlockOrRow(figureEl.nextElementSibling);

    return {
      attId,
      size: sizeAttr,
      fit: fitAttr,
      align: alignAttr,
      width: Number.isFinite(widthNum) && widthNum >= 50 ? widthNum : undefined,
      photoPct,
      caption: captionEl?.textContent || '',
      inRow,
      rowIndex,
      rowCount: rowFigures.length,
      rowAlign,
      rowSize,
      rowPct,
      rowGap,
      canJoinAdjacent,
      rect: {
        top: figRect.top - containerRect.top,
        left: figRect.left - containerRect.left,
        width: figRect.width,
        height: figRect.height,
        bottom: figRect.bottom - containerRect.top,
      },
      rowRect: rowRectRaw
        ? {
            top: rowRectRaw.top - containerRect.top,
            left: rowRectRaw.left - containerRect.left,
            width: rowRectRaw.width,
            height: rowRectRaw.height,
            bottom: rowRectRaw.bottom - containerRect.top,
          }
        : undefined,
    };
  }, []);

  const readMediaMeta = useCallback((mediaEl: HTMLElement | null): MediaBlockMeta | null => {
    if (!mediaEl || !canvasContainerRef.current || !mediaEl.isConnected) return null;
    const attId = mediaEl.getAttribute('data-att-id') || '';
    if (!attId) return null;

    const containerRect = canvasContainerRef.current.getBoundingClientRect();
    const figRect = mediaEl.getBoundingClientRect();
    const editorWidth = Math.max(240, editorRef.current?.clientWidth || containerRect.width || 720);
    const mediaType = mediaEl.getAttribute('data-media-type') === 'video' ? 'video' : 'audio';
    const rawAlign = mediaEl.getAttribute('data-align');
    const align: 'left' | 'center' | 'right' =
      rawAlign === 'left' || rawAlign === 'right' ? rawAlign : 'center';
    const rawPct = Number(mediaEl.getAttribute('data-pct'));
    const pct =
      Number.isFinite(rawPct) && rawPct >= 35 && rawPct <= 100
        ? Math.round(rawPct)
        : Math.max(35, Math.min(100, Math.round((figRect.width / editorWidth) * 100))) || 100;
    const titleText =
      mediaEl.getAttribute('data-title') ||
      mediaEl.querySelector('.ink-media-title')?.textContent ||
      (mediaType === 'video' ? 'Video Recording' : 'Sound Recording');
    const durationText =
      mediaEl.getAttribute('data-duration') ||
      mediaEl.querySelector('.ink-media-duration')?.textContent ||
      '0:00';
    const captionEl = mediaEl.querySelector('figcaption.ink-image-caption');

    const isBroken = mediaEl.classList.contains('is-missing');
    const mediaStatus = (mediaEl.getAttribute('data-media-status') ||
      (isBroken ? 'missing' : 'ok')) as MediaLoadStatus;
    const statusNote =
      mediaEl.getAttribute('data-media-note') ||
      (isBroken
        ? 'Not saved in cloud (large file) or cleared on this device.'
        : '');

    return {
      attId,
      mediaType,
      title: titleText,
      durationText,
      align,
      pct,
      caption: captionEl?.textContent || '',
      isBroken,
      mediaStatus,
      statusNote,
      rect: {
        top: figRect.top - containerRect.top,
        left: figRect.left - containerRect.left,
        width: figRect.width,
        height: figRect.height,
        bottom: figRect.bottom - containerRect.top,
      },
    };
  }, []);

  const refreshOverlayMetrics = useCallback(() => {
    if (selectedFigureRef.current && !selectedFigureRef.current.isConnected) {
      selectedFigureRef.current = null;
      setIsEditingCaption(false);
    }
    if (selectedMediaRef.current && !selectedMediaRef.current.isConnected) {
      selectedMediaRef.current = null;
      setIsEditingCaption(false);
      setIsRenamingMedia(false);
    }
    if (hoveredFigureRef.current && !hoveredFigureRef.current.isConnected) {
      hoveredFigureRef.current = null;
    }
    setSelectedMeta(readFigureMeta(selectedFigureRef.current));
    setSelectedMediaMeta(readMediaMeta(selectedMediaRef.current));
    setHoveredMeta(readFigureMeta(hoveredFigureRef.current));

    const root = editorRef.current;
    const container = canvasContainerRef.current;
    if (root && container) {
      const containerRect = container.getBoundingClientRect();
      const missingItems: MissingMediaOverlayItem[] = [];
      root
        .querySelectorAll<HTMLElement>('figure.ink-media-block.is-missing')
        .forEach((fig) => {
          const aid = fig.getAttribute('data-att-id') || '';
          if (!aid) return;
          const figRect = fig.getBoundingClientRect();
          if (figRect.width < 40 || figRect.height < 20) return;
          const status = (fig.getAttribute('data-media-status') || 'missing') as MediaLoadStatus;
          const message =
            fig.getAttribute('data-media-note') ||
            'Local-only recording not found on this device.';
          missingItems.push({
            attId: aid,
            title:
              fig.getAttribute('data-title') ||
              fig.querySelector('.ink-media-title')?.textContent ||
              'Recording',
            status,
            message,
            rect: {
              top: figRect.top - containerRect.top,
              left: figRect.left - containerRect.left,
              width: figRect.width,
              height: figRect.height,
              bottom: figRect.bottom - containerRect.top,
            },
          });
        });
      setMissingMediaOverlays(missingItems);
    } else {
      setMissingMediaOverlays([]);
    }
  }, [readFigureMeta, readMediaMeta]);

  const hydrateEditorImages = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;

    const rows = root.querySelectorAll<HTMLElement>('div.ink-image-row');
    rows.forEach((row) => {
      const childFigs = Array.from(row.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
      );
      row.setAttribute('data-count', String(childFigs.length));
      const rowPct = Number(row.getAttribute('data-pct'));
      if (Number.isFinite(rowPct) && rowPct >= 25 && rowPct <= 100) {
        row.style.width = `${Math.round(rowPct)}%`;
        row.style.maxWidth = `${Math.round(rowPct)}%`;
      } else {
        row.style.removeProperty('width');
        row.style.removeProperty('max-width');
      }
    });

    const figures = root.querySelectorAll<HTMLElement>('figure.ink-image-block');
    figures.forEach((fig) => {
      const attId = fig.getAttribute('data-att-id');
      if (!attId) return;
      const inRow = Boolean(fig.closest('.ink-image-row'));
      const sizeAttr = fig.getAttribute('data-size');
      const customWidth = Number(fig.getAttribute('data-width'));
      const customPct = Number(fig.getAttribute('data-pct'));
      if (inRow) {
        fig.style.removeProperty('width');
        fig.style.removeProperty('max-width');
        if (Number.isFinite(customPct) && customPct >= 10 && customPct <= 100) {
          fig.style.flex = `${Math.round(customPct)} 1 0`;
        } else if (sizeAttr === 'custom' && Number.isFinite(customWidth) && customWidth >= 50) {
          fig.style.flex = `${Math.round(customWidth)} 1 0`;
        } else {
          fig.style.removeProperty('flex');
        }
      } else {
        fig.style.removeProperty('flex');
        if (Number.isFinite(customPct) && customPct >= 15 && customPct <= 100) {
          fig.style.width = `${Math.round(customPct)}%`;
          fig.style.maxWidth = `${Math.round(customPct)}%`;
        } else if (sizeAttr === 'custom' && Number.isFinite(customWidth) && customWidth >= 50) {
          fig.style.width = `${Math.round(customWidth)}px`;
          fig.style.maxWidth = '100%';
        } else {
          fig.style.removeProperty('width');
          fig.style.removeProperty('max-width');
        }
      }

      const att = attachmentMap.get(attId);
      const img = fig.querySelector<HTMLImageElement>('img[data-att-id]');
      if (!img) return;
      if (att) {
        fig.classList.remove('is-missing');
        const { fullUrl } = getCachedAttachmentUrls(att);
        if (fullUrl) {
          if (img.getAttribute('src') !== fullUrl) {
            img.src = fullUrl;
          }
        } else if (att.hasLocalMediaChunks) {
          void resolveAttachmentMediaUrlAsync(att).then((resolvedUrl) => {
            if (
              !resolvedUrl ||
              !fig.isConnected ||
              !img.isConnected ||
              fig.getAttribute('data-att-id') !== att.id
            ) {
              return;
            }
            if (img.getAttribute('src') !== resolvedUrl) {
              img.src = resolvedUrl;
            }
          });
        }
        if (!img.getAttribute('alt')) {
          img.alt = att.name;
        }
      } else {
        fig.classList.add('is-missing');
      }
    });

    const mediaBlocks = root.querySelectorAll<HTMLElement>('figure.ink-media-block');
    mediaBlocks.forEach((fig) => {
      const attId = fig.getAttribute('data-att-id');
      if (!attId) return;
      const customPct = Number(fig.getAttribute('data-pct'));
      if (Number.isFinite(customPct) && customPct >= 35 && customPct < 100) {
        fig.style.width = `${Math.round(customPct)}%`;
        fig.style.maxWidth = `${Math.round(customPct)}%`;
      } else {
        fig.style.removeProperty('width');
        fig.style.removeProperty('max-width');
      }

      const att = attachmentMap.get(attId);
      const mediaEl = fig.querySelector<HTMLMediaElement>('audio[data-att-id], video[data-att-id]');
      if (!mediaEl) return;
      if (!mediaEl.dataset.errBound) {
        mediaEl.dataset.errBound = 'true';
        mediaEl.addEventListener('error', () => {
          if (!mediaEl.getAttribute('src')) return;
          fig.removeAttribute('data-loading');
          fig.classList.add('is-missing');
          fig.setAttribute('data-media-status', 'storage_error');
          fig.setAttribute(
            'data-media-note',
            'Unable to decode this audio/video format in this browser. Try Re-upload.'
          );
          window.requestAnimationFrame(() => refreshOverlayMetrics());
        });
      }
      if (att) {
        const titleEl = fig.querySelector('.ink-media-title');
        if (titleEl && !titleEl.textContent?.trim()) {
          titleEl.textContent = att.name;
        }
        const durEl = fig.querySelector('.ink-media-duration');
        if (durEl && !durEl.textContent?.trim() && att.durationSeconds !== undefined) {
          durEl.textContent = formatMediaDuration(att.durationSeconds);
        }

        const headerEl = fig.querySelector<HTMLElement>('.ink-media-header');
        const uploadPct = driveUploadProgress[att.id];
        let badgeStatus = '';
        let badgeLabel = '';
        if (typeof uploadPct === 'number') {
          badgeStatus = 'uploading';
          badgeLabel = `Uploading ${uploadPct}%`;
        } else if (isDriveBackedAttachment(att)) {
          badgeStatus = 'drive';
          badgeLabel = 'Cloud Safe · Drive';
        } else if (isCloudSyncableAttachment(att)) {
          badgeStatus = 'cloud';
          badgeLabel = 'Cloud Safe';
        } else if (att.driveStatus === 'quota_full') {
          badgeStatus = 'drive_full';
          badgeLabel = 'Device Only · Drive Full';
        } else {
          badgeStatus = 'device';
          badgeLabel = 'Device Only';
        }
        if (fig.getAttribute('data-cloud-status') !== badgeStatus) {
          fig.setAttribute('data-cloud-status', badgeStatus);
        }
        if (headerEl && headerEl.getAttribute('data-cloud-label') !== badgeLabel) {
          headerEl.setAttribute('data-cloud-label', badgeLabel);
        }

        const { fullUrl } = getCachedAttachmentUrls(att);
        if (fullUrl) {
          fig.classList.remove('is-missing');
          fig.removeAttribute('data-loading');
          fig.removeAttribute('data-media-status');
          fig.removeAttribute('data-media-note');
          if (mediaEl.getAttribute('src') !== fullUrl) {
            mediaEl.src = fullUrl;
          }
        } else if (att.hasLocalMediaChunks || isDriveBackedAttachment(att)) {
          fig.classList.remove('is-missing');
          fig.setAttribute('data-loading', 'true');
          fig.removeAttribute('data-media-status');
          fig.removeAttribute('data-media-note');
          void resolveAttachmentMediaResultAsync(att).then((res) => {
            if (
              !fig.isConnected ||
              !mediaEl.isConnected ||
              fig.getAttribute('data-att-id') !== att.id
            ) {
              return;
            }
            fig.removeAttribute('data-loading');
            if (!res.url) {
              fig.classList.add('is-missing');
              fig.setAttribute('data-media-status', res.status);
              fig.setAttribute(
                'data-media-note',
                res.message || 'Local recording data was not found on this device.'
              );
              mediaEl.removeAttribute('src');
              window.requestAnimationFrame(() => refreshOverlayMetrics());
              return;
            }
            fig.classList.remove('is-missing');
            fig.removeAttribute('data-media-status');
            fig.removeAttribute('data-media-note');
            if (mediaEl.getAttribute('src') !== res.url) {
              mediaEl.src = res.url;
            }
            window.requestAnimationFrame(() => refreshOverlayMetrics());
          });
        } else {
          fig.removeAttribute('data-loading');
          fig.classList.add('is-missing');
          fig.setAttribute('data-media-status', 'missing');
          fig.setAttribute(
            'data-media-note',
            'Large recording is stored locally only and is not on this device/browser link.'
          );
          mediaEl.removeAttribute('src');
        }
      } else {
        fig.setAttribute('data-cloud-status', 'device');
        const headerEl = fig.querySelector<HTMLElement>('.ink-media-header');
        if (headerEl) headerEl.setAttribute('data-cloud-label', 'Missing');
        fig.removeAttribute('data-loading');
        fig.classList.add('is-missing');
        fig.setAttribute('data-media-status', 'missing');
        fig.setAttribute(
          'data-media-note',
          'Large recording is not stored in cloud sync and was not found in this browser.'
        );
        mediaEl.removeAttribute('src');
      }
    });

    window.requestAnimationFrame(() => refreshOverlayMetrics());
  }, [attachmentMap, driveUploadProgress, isDriveConnected, refreshOverlayMetrics]);

  const getEditorCaretOffset = useCallback((root: HTMLElement): number | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.startContainer)) return null;
    try {
      const pre = document.createRange();
      pre.selectNodeContents(root);
      pre.setEnd(range.startContainer, range.startOffset);
      return pre.toString().length;
    } catch {
      return null;
    }
  }, []);

  const restoreEditorCaretOffset = useCallback((root: HTMLElement, offset: number | null) => {
    if (offset === null || offset < 0) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let acc = 0;
    let cur = walker.nextNode() as Text | null;
    while (cur) {
      const next = acc + cur.length;
      if (offset <= next) {
        const sel = window.getSelection();
        if (sel) {
          const r = document.createRange();
          r.setStart(cur, Math.max(0, Math.min(cur.length, offset - acc)));
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
          savedRangeRef.current = r.cloneRange();
          savedAnchorRef.current = captureCaretAnchor(root, doc.id, r);
        }
        return;
      }
      acc = next;
      cur = walker.nextNode() as Text | null;
    }
  }, []);

  const resetEditorHistory = useCallback((docId: string, initialHtml: string) => {
    if (typingCheckpointTimerRef.current) {
      window.clearTimeout(typingCheckpointTimerRef.current);
      typingCheckpointTimerRef.current = null;
    }
    historyRef.current = {
      docId,
      stack: [{ html: initialHtml, caretOffset: null }],
      index: 0,
    };
  }, []);

  const pushHistoryCheckpoint = useCallback(
    (explicitHtml?: string) => {
      const root = editorRef.current;
      if (!root) return;
      if (historyRef.current.docId !== doc.id) {
        resetEditorHistory(doc.id, sanitizeEditorHtml(doc.content));
      }
      const html = explicitHtml ?? sanitizeEditorHtml(root.innerHTML);
      const { stack, index } = historyRef.current;
      const current = index >= 0 ? stack[index] : null;
      if (current && current.html === html) return;

      const truncated = stack.slice(0, index + 1);
      truncated.push({
        html,
        caretOffset: getEditorCaretOffset(root),
      });
      if (truncated.length > 60) {
        truncated.shift();
      }
      historyRef.current = {
        docId: doc.id,
        stack: truncated,
        index: truncated.length - 1,
      };
    },
    [doc.id, doc.content, getEditorCaretOffset, resetEditorHistory]
  );

  // Sync doc.content into DOM only when switching docs or receiving external updates
  useEffect(() => {
    if (lastDocIdRef.current !== doc.id) {
      flushPendingSave();
      selectedFigureRef.current = null;
      selectedMediaRef.current = null;
      hoveredFigureRef.current = null;
      setSelectedMeta(null);
      setSelectedMediaMeta(null);
      setHoveredMeta(null);
      setIsEditingCaption(false);
      setIsRenamingMedia(false);
      setRenamingVaultMediaId(null);
      setImageError(null);
      savedRangeRef.current = null;
      savedAnchorRef.current = null;
      pendingMediaAnchorRef.current = null;
      setShowMediaPicker(false);
      setRecorderModalMode(null);
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      setShowFloatingPalette(false);
      setShowToolbarHighlightPicker(false);
      const cleanInitial = sanitizeEditorHtml(doc.content);
      if (editorRef.current) {
        editorRef.current
          .querySelectorAll<HTMLMediaElement>('audio, video')
          .forEach((m) => {
            try {
              m.pause();
              m.removeAttribute('src');
              m.load();
            } catch {
              // ignore
            }
          });
        editorRef.current.innerHTML = cleanInitial;
        hydrateEditorImages();
      }
      resetEditorHistory(doc.id, cleanInitial);
      lastDocIdRef.current = doc.id;
      setSaveState('saved');
    } else if (
      editorRef.current &&
      document.activeElement !== editorRef.current &&
      !canvasContainerRef.current?.contains(document.activeElement) &&
      !pendingPatchRef.current &&
      !pendingMediaAnchorRef.current &&
      recorderModalMode === null &&
      !uploadStatus
    ) {
      const cleanIncoming = sanitizeEditorHtml(doc.content);
      const cleanCurrent = sanitizeEditorHtml(editorRef.current.innerHTML);
      if (cleanCurrent !== cleanIncoming) {
        selectedFigureRef.current = null;
        selectedMediaRef.current = null;
        hoveredFigureRef.current = null;
        setSelectedMeta(null);
        setSelectedMediaMeta(null);
        setHoveredMeta(null);
        setIsEditingCaption(false);
        setIsRenamingMedia(false);
        setRenamingVaultMediaId(null);
        editorRef.current.innerHTML = cleanIncoming;
        hydrateEditorImages();
        resetEditorHistory(doc.id, cleanIncoming);
      }
    }
    setTitle(doc.title);
    setSubtitle(doc.subtitle);
  }, [doc.id, doc.title, doc.subtitle, doc.content, hydrateEditorImages, resetEditorHistory, recorderModalMode, uploadStatus]);

  useEffect(() => {
    if (editorRef.current) {
      const cleanInitial = sanitizeEditorHtml(doc.content);
      editorRef.current.innerHTML = cleanInitial;
      hydrateEditorImages();
      resetEditorHistory(doc.id, cleanInitial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-hydrate whenever attachment blobs sync or update without disturbing typing
  useEffect(() => {
    hydrateEditorImages();
  }, [hydrateEditorImages]);

  // Update contextual overlay geometry on resize/scroll
  useEffect(() => {
    const scrollEl = scrollAreaRef.current;
    const onScrollOrResize = () => refreshOverlayMetrics();
    scrollEl?.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      scrollEl?.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [refreshOverlayMetrics]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      flushPendingSave();
      editorRef.current
        ?.querySelectorAll<HTMLMediaElement>('audio, video')
        .forEach((m) => {
          try {
            m.pause();
            m.removeAttribute('src');
            m.load();
          } catch {
            // ignore
          }
        });
    };
  }, []);

  const saveSelectionRange = useCallback(() => {
    const sel = window.getSelection();
    const root = editorRef.current;
    if (!sel || sel.rangeCount === 0 || !root) return;
    const range = sel.getRangeAt(0);
    if (root.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
      savedAnchorRef.current = captureCaretAnchor(root, doc.id, range);
    }
  }, [doc.id]);

  // Continuously capture caret position on desktop, Android tablets, and S-Pen/touch devices
  useEffect(() => {
    const onSelectionChange = () => {
      const root = editorRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (root.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
        savedAnchorRef.current = captureCaretAnchor(root, doc.id, range);
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [doc.id]);

  const scheduleSave = (nextPatch: Partial<VaultDocument>) => {
    setSaveState('saving');
    const prevPending = pendingPatchRef.current;
    pendingPatchRef.current = {
      docId: doc.id,
      patch:
        prevPending && prevPending.docId === doc.id
          ? { ...prevPending.patch, ...nextPatch }
          : nextPatch,
    };
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      flushPendingSave();
    }, 300);
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    scheduleSave({ title: val });
  };

  const handleSubtitleChange = (val: string) => {
    setSubtitle(val);
    scheduleSave({ subtitle: val });
  };

  const handleEditorInput = useCallback(
    (skipHistorySchedule = false) => {
      if (!editorRef.current) return;
      saveSelectionRange();
      const rawHtml = editorRef.current.innerHTML;
      const clean = sanitizeEditorHtml(rawHtml);
      const metrics = computeTextMetrics(clean);
      scheduleSave({
        content: clean,
        wordCount: metrics.words,
        charCount: metrics.characters,
      });
      if (!skipHistorySchedule) {
        if (typingCheckpointTimerRef.current) {
          window.clearTimeout(typingCheckpointTimerRef.current);
        }
        typingCheckpointTimerRef.current = window.setTimeout(() => {
          pushHistoryCheckpoint();
        }, 450);
      }
      window.requestAnimationFrame(() => refreshOverlayMetrics());
    },
    [doc.id, pushHistoryCheckpoint, refreshOverlayMetrics, saveSelectionRange]
  );

  const selectMediaBlock = useCallback(
    (mediaEl: HTMLElement | null) => {
      const isSameMedia = selectedMediaRef.current === mediaEl;
      if (selectedMediaRef.current && !isSameMedia) {
        selectedMediaRef.current.classList.remove('is-selected');
      }
      if (mediaEl && selectedFigureRef.current) {
        selectedFigureRef.current.classList.remove('is-selected');
        selectedFigureRef.current = null;
        setSelectedMeta(null);
      }
      selectedMediaRef.current = mediaEl;
      if (mediaEl) {
        mediaEl.classList.add('is-selected');
        const meta = readMediaMeta(mediaEl);
        setSelectedMediaMeta(meta);
        if (!isSameMedia) {
          setCaptionDraft(meta?.caption || '');
          setMediaNameDraft(meta?.title || '');
          setIsRenamingMedia(false);
        }
      } else {
        setSelectedMediaMeta(null);
        setIsRenamingMedia(false);
        if (!selectedFigureRef.current) {
          setIsEditingCaption(false);
        }
      }
    },
    [readMediaMeta]
  );

  const selectFigure = useCallback(
    (figureEl: HTMLElement | null) => {
      const isSameFigure = selectedFigureRef.current === figureEl;
      if (selectedFigureRef.current && !isSameFigure) {
        selectedFigureRef.current.classList.remove('is-selected');
      }
      if (figureEl && selectedMediaRef.current) {
        selectedMediaRef.current.classList.remove('is-selected');
        selectedMediaRef.current = null;
        setSelectedMediaMeta(null);
        setIsRenamingMedia(false);
      }
      selectedFigureRef.current = figureEl;
      if (figureEl) {
        figureEl.classList.add('is-selected');
        const meta = readFigureMeta(figureEl);
        setSelectedMeta(meta);
        if (!isSameFigure) {
          setCaptionDraft(meta?.caption || '');
        }
      } else {
        setSelectedMeta(null);
        if (!selectedMediaRef.current) {
          setIsEditingCaption(false);
        }
      }
    },
    [readFigureMeta]
  );

  // Build <figure class="ink-image-block"> DOM element
  const createImageFigureElement = (att: VaultAttachment): HTMLElement => {
    const figure = document.createElement('figure');
    figure.className = 'ink-image-block';
    figure.setAttribute('data-att-id', att.id);
    figure.setAttribute('data-size', 'medium');
    figure.setAttribute('data-fit', 'fit');
    figure.setAttribute('data-align', 'right');
    figure.setAttribute('contenteditable', 'false');

    const img = document.createElement('img');
    img.setAttribute('data-att-id', att.id);
    img.setAttribute('alt', att.name || 'Reference image');
    img.setAttribute('loading', 'lazy');
    img.setAttribute('draggable', 'false');
    const { fullUrl } = getCachedAttachmentUrls(att);
    img.src = fullUrl;

    figure.appendChild(img);
    return figure;
  };

  // Build <figure class="ink-media-block"> DOM element for Audio / Video recordings
  const createMediaFigureElement = (att: VaultAttachment): HTMLElement => {
    const kind = getAttachmentMediaKind(att) === 'video' ? 'video' : 'audio';
    const durText = formatMediaDuration(att.durationSeconds);
    const titleText = (
      att.name || (kind === 'video' ? 'Video Recording' : 'Sound Recording')
    ).slice(0, 120);

    const figure = document.createElement('figure');
    figure.className = `ink-media-block ${kind === 'video' ? 'ink-video-block' : 'ink-audio-block'}`;
    figure.setAttribute('data-media-type', kind);
    figure.setAttribute('data-att-id', att.id);
    figure.setAttribute('data-align', 'center');
    figure.setAttribute('data-pct', kind === 'video' ? '85' : '100');
    figure.setAttribute('data-duration', durText);
    figure.setAttribute('data-title', titleText);
    figure.setAttribute('contenteditable', 'false');

    const header = document.createElement('div');
    header.className = 'ink-media-header';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'ink-media-title';
    titleSpan.textContent = titleText;
    const durSpan = document.createElement('span');
    durSpan.className = 'ink-media-duration';
    durSpan.textContent = durText;
    header.appendChild(titleSpan);
    header.appendChild(durSpan);

    const player = document.createElement(kind === 'video' ? 'video' : 'audio');
    player.setAttribute('data-att-id', att.id);
    player.controls = true;
    player.preload = 'metadata';
    if (kind === 'video' && player instanceof HTMLVideoElement) {
      player.playsInline = true;
    }
    const { fullUrl } = getCachedAttachmentUrls(att);
    if (fullUrl) {
      player.src = fullUrl;
    }

    figure.appendChild(header);
    figure.appendChild(player);
    return figure;
  };

  const createImageRowElement = (
    figures: HTMLElement[],
    align: ImageAlignMode = 'center',
    size: ImageDisplaySize = '100'
  ): HTMLElement => {
    const row = document.createElement('div');
    row.className = 'ink-image-row';
    row.setAttribute('data-layout', 'row');
    row.setAttribute('data-align', align);
    row.setAttribute('data-size', size);
    row.setAttribute('data-gap', 'normal');
    row.setAttribute('data-count', String(figures.length));
    row.setAttribute('contenteditable', 'false');
    figures.forEach((fig) => {
      fig.setAttribute('data-align', 'center');
      fig.setAttribute('data-size', 'medium');
      fig.removeAttribute('data-width');
      fig.removeAttribute('data-pct');
      fig.style.removeProperty('width');
      fig.style.removeProperty('max-width');
      fig.style.removeProperty('flex');
      row.appendChild(fig);
    });
    return row;
  };

  // Insert one or more image blocks cleanly between paragraphs at cursor/drop position
  const insertImageBlocksAtRange = (
    attsToInsert: VaultAttachment[],
    explicitRange?: Range | null
  ) => {
    const root = editorRef.current;
    if (!root || attsToInsert.length === 0) return;

    let range = explicitRange || savedRangeRef.current;
    if (!range || !root.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(root);
      range.collapse(false);
    }

    // Find top-level block directly under editorRef
    let topBlock: Node | null = range.startContainer;
    if (topBlock === root) {
      topBlock = root.childNodes[range.startOffset] || null;
    } else {
      while (topBlock && topBlock.parentNode !== root) {
        topBlock = topBlock.parentNode;
      }
    }

    const fragment = document.createDocumentFragment();
    const insertedFigures = attsToInsert.map((att) => createImageFigureElement(att));
    const lastInsertedFigure: HTMLElement | null =
      insertedFigures[insertedFigures.length - 1] || null;
    const insertedContainer: HTMLElement | null =
      insertedFigures.length >= 2
        ? createImageRowElement(insertedFigures, 'center', '100')
        : lastInsertedFigure;
    if (insertedContainer) {
      fragment.appendChild(insertedContainer);
    }

    if (!topBlock || !topBlock.parentNode) {
      root.appendChild(fragment);
      const trailingP = document.createElement('p');
      trailingP.appendChild(document.createElement('br'));
      root.appendChild(trailingP);
    } else if (
      topBlock instanceof HTMLElement &&
      (topBlock.classList.contains('ink-image-block') ||
        topBlock.classList.contains('ink-image-row'))
    ) {
      topBlock.after(fragment);
      if (insertedContainer && !insertedContainer.nextSibling) {
        const trailingP = document.createElement('p');
        trailingP.appendChild(document.createElement('br'));
        insertedContainer.after(trailingP);
      }
    } else if (topBlock.nodeType === Node.TEXT_NODE) {
      // Bare text node directly under root
      const p = document.createElement('p');
      topBlock.parentNode.insertBefore(p, topBlock);
      p.appendChild(topBlock);
      p.after(fragment);
    } else if (topBlock instanceof HTMLElement) {
      const blockText = (topBlock.textContent || '').trim();
      const hasImageInside = Boolean(topBlock.querySelector('img'));
      if (!blockText && !hasImageInside) {
        // Empty paragraph: replace it cleanly with the image block(s) + trailing paragraph if needed
        const hadNextSibling = Boolean(topBlock.nextSibling);
        topBlock.replaceWith(fragment);
        if (!hadNextSibling && insertedContainer) {
          const trailingP = document.createElement('p');
          trailingP.appendChild(document.createElement('br'));
          insertedContainer.after(trailingP);
        }
      } else {
        // Split non-empty paragraph at caret if in the middle, otherwise insert right after
        const tailRange = document.createRange();
        tailRange.setStart(range.startContainer, range.startOffset);
        tailRange.setEndAfter(topBlock.lastChild || topBlock);
        const tailText = tailRange.toString().trim();

        const headRange = document.createRange();
        headRange.setStartBefore(topBlock.firstChild || topBlock);
        headRange.setEnd(range.startContainer, range.startOffset);
        const headText = headRange.toString().trim();

        if (!headText) {
          topBlock.before(fragment);
        } else if (!tailText) {
          topBlock.after(fragment);
          if (!insertedContainer?.nextSibling && insertedContainer) {
            const trailingP = document.createElement('p');
            trailingP.appendChild(document.createElement('br'));
            insertedContainer.after(trailingP);
          }
        } else {
          // Split block cleanly into before-text and after-text around the image(s)
          const extracted = tailRange.extractContents();
          const afterBlock = document.createElement(
            topBlock.tagName === 'H1' ||
              topBlock.tagName === 'H2' ||
              topBlock.tagName === 'H3' ||
              topBlock.tagName === 'BLOCKQUOTE'
              ? 'p'
              : topBlock.tagName.toLowerCase()
          );
          afterBlock.appendChild(extracted);
          topBlock.after(fragment);
          if (insertedContainer) {
            insertedContainer.after(afterBlock);
          }
        }
      }
    } else {
      root.appendChild(fragment);
    }

    hydrateEditorImages();
    handleEditorInput();
    if (lastInsertedFigure) {
      selectFigure(lastInsertedFigure);
      lastInsertedFigure.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  };

  // Insert one or more images horizontally beside an existing image (creating or expanding a row)
  const insertImagesBesideFigure = (
    targetFig: HTMLElement,
    attsToInsert: VaultAttachment[],
    position: 'before' | 'after' = 'after'
  ) => {
    if (!targetFig.isConnected || attsToInsert.length === 0) {
      insertImageBlocksAtRange(attsToInsert);
      return;
    }

    const newFigures = attsToInsert.map((att) => {
      const f = createImageFigureElement(att);
      f.setAttribute('data-align', 'center');
      return f;
    });
    const lastInsertedFigure = newFigures[newFigures.length - 1] || null;
    const existingRow = targetFig.parentElement?.classList.contains('ink-image-row')
      ? targetFig.parentElement
      : null;

    if (existingRow) {
      const frag = document.createDocumentFragment();
      newFigures.forEach((f) => {
        f.setAttribute('data-size', 'medium');
        f.removeAttribute('data-width');
        f.removeAttribute('data-pct');
        f.style.removeProperty('width');
        f.style.removeProperty('max-width');
        f.style.removeProperty('flex');
        frag.appendChild(f);
      });
      if (position === 'before') {
        targetFig.before(frag);
      } else {
        targetFig.after(frag);
      }
      // Rebalance row shares cleanly when expanding to 3, 4, or more images
      const allRowFigs = Array.from(existingRow.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
      );
      existingRow.setAttribute('data-count', String(allRowFigs.length));
      allRowFigs.forEach((f) => {
        f.setAttribute('data-size', 'medium');
        f.removeAttribute('data-width');
        f.removeAttribute('data-pct');
        f.style.removeProperty('flex');
      });
    } else {
      const row = createImageRowElement([], 'center', '100');
      targetFig.replaceWith(row);
      targetFig.setAttribute('data-align', 'center');
      targetFig.setAttribute('data-size', 'medium');
      targetFig.removeAttribute('data-width');
      targetFig.removeAttribute('data-pct');
      targetFig.style.removeProperty('width');
      targetFig.style.removeProperty('max-width');
      targetFig.style.removeProperty('flex');

      if (position === 'before') {
        newFigures.forEach((f) => row.appendChild(f));
        row.appendChild(targetFig);
      } else {
        row.appendChild(targetFig);
        newFigures.forEach((f) => row.appendChild(f));
      }
      row.setAttribute('data-count', String(row.children.length));

      if (!row.nextSibling) {
        const trailingP = document.createElement('p');
        trailingP.appendChild(document.createElement('br'));
        row.after(trailingP);
      }
    }

    hydrateEditorImages();
    handleEditorInput();
    if (lastInsertedFigure) {
      selectFigure(lastInsertedFigure);
      lastInsertedFigure.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  };

  // Insert one or more audio/video recording blocks strictly at the cursor/saved anchor position
  const insertMediaBlocksAtRange = (
    attsToInsert: VaultAttachment[],
    explicitRange?: Range | null,
    explicitAnchor?: CaretInsertionAnchor | null
  ) => {
    const root = editorRef.current;
    if (!root || attsToInsert.length === 0) return;

    const insertedBlocks = attsToInsert.map((att) => createMediaFigureElement(att));
    const anchorToUse = explicitAnchor ?? pendingMediaAnchorRef.current ?? savedAnchorRef.current;
    const { lastInserted: lastInsertedMedia, nextEditableBlock } = insertBlocksAtCaret(
      root,
      doc.id,
      insertedBlocks,
      anchorToUse,
      explicitRange ?? null
    );
    pendingMediaAnchorRef.current = null;

    if (nextEditableBlock) {
      const nextRange = document.createRange();
      nextRange.setStart(nextEditableBlock, 0);
      nextRange.collapse(true);
      savedRangeRef.current = nextRange.cloneRange();
      savedAnchorRef.current = captureCaretAnchor(root, doc.id, nextRange);
    }

    hydrateEditorImages();
    handleEditorInput(true);
    pushHistoryCheckpoint();
    if (lastInsertedMedia) {
      selectMediaBlock(lastInsertedMedia);
      lastInsertedMedia.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  };

  // Process File[] -> optimized image/audio/video VaultAttachment[] with progress tracking
  const processAndInsertFiles = async (
    files: File[],
    options?: {
      dropRange?: Range | null;
      insertionAnchor?: CaretInsertionAnchor | null;
      replaceTarget?: HTMLElement | null;
      replaceMediaTarget?: HTMLElement | null;
      besideTarget?: HTMLElement | null;
      besidePosition?: 'before' | 'after';
    }
  ) => {
    // Snapshot the cursor anchor BEFORE any async file decoding or IndexedDB writes
    const capturedAnchor =
      options?.insertionAnchor ??
      pendingMediaAnchorRef.current ??
      captureCaretAnchor(editorRef.current, doc.id, options?.dropRange ?? savedRangeRef.current) ??
      savedAnchorRef.current;
    if (capturedAnchor) {
      pendingMediaAnchorRef.current = capturedAnchor;
    }
    setImageError(null);
    const validImageFiles: File[] = [];
    const validMediaFiles: File[] = [];
    const rejectedNames: string[] = [];

    for (const file of files) {
      if (!options?.replaceMediaTarget && isSupportedImageFile(file)) {
        validImageFiles.push(file);
      } else if (!options?.replaceTarget && isSupportedAudioVideoFile(file)) {
        validMediaFiles.push(file);
      } else {
        rejectedNames.push(file.name || 'file');
      }
    }

    const totalFiles = validImageFiles.length + validMediaFiles.length;
    if (rejectedNames.length > 0 && totalFiles === 0) {
      pendingMediaAnchorRef.current = null;
      setImageError(
        `Unsupported format (${rejectedNames.join(', ')}). Use JPG/PNG/WEBP images or MP3/WAV/M4A/OGG/MP4/MOV/WebM media.`
      );
      return;
    }

    if (totalFiles === 0) {
      pendingMediaAnchorRef.current = null;
      return;
    }

    const processedImages: VaultAttachment[] = [];
    const processedMedia: VaultAttachment[] = [];
    const errors: string[] = [];
    let completedCount = 0;

    for (let i = 0; i < validImageFiles.length; i++) {
      const file = validImageFiles[i];
      try {
        const att = await processImageFile(file, doc.id, (pct) => {
          const overall = Math.round(((completedCount + pct / 100) / totalFiles) * 100);
          setUploadStatus({
            label:
              totalFiles > 1
                ? `Optimizing image ${i + 1} of ${validImageFiles.length}...`
                : `Optimizing ${file.name || 'image'}...`,
            progress: overall,
          });
        });
        processedImages.push(att);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `Failed to process "${file.name}".`);
      }
      completedCount += 1;
    }

    for (let i = 0; i < validMediaFiles.length; i++) {
      const file = validMediaFiles[i];
      try {
        const att = await processAudioVideoFile(file, doc.id, (pct) => {
          const overall = Math.round(((completedCount + pct / 100) / totalFiles) * 100);
          setUploadStatus({
            label:
              totalFiles > 1
                ? `Preparing recording ${i + 1} of ${validMediaFiles.length}...`
                : `Preparing ${file.name || 'recording'}...`,
            progress: overall,
          });
        });
        processedMedia.push(att);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `Failed to process "${file.name}".`);
      }
      completedCount += 1;
    }

    setUploadStatus(null);

    const allProcessed = [...processedImages, ...processedMedia];
    if (errors.length > 0) {
      setImageError(errors[0]);
    } else if (rejectedNames.length > 0) {
      setImageError(
        `Skipped unsupported file(s): ${rejectedNames.join(', ')}. Inserted supported files.`
      );
    }

    if (allProcessed.length === 0) {
      pendingMediaAnchorRef.current = null;
      return;
    }

    try {
      await onAddAttachments(allProcessed);
    } catch (err) {
      pendingMediaAnchorRef.current = null;
      setImageError(
        err instanceof Error
          ? err.message
          : 'Unable to save media attachment to browser storage.'
      );
      return;
    }

    if (processedImages.length > 0) {
      if (options?.replaceTarget && options.replaceTarget.isConnected) {
        const nextAtt = processedImages[0];
        const fig = options.replaceTarget;
        fig.setAttribute('data-att-id', nextAtt.id);
        fig.classList.remove('is-missing');
        const img = fig.querySelector<HTMLImageElement>('img');
        if (img) {
          img.setAttribute('data-att-id', nextAtt.id);
          img.setAttribute('alt', nextAtt.name);
          img.src = getCachedAttachmentUrls(nextAtt).fullUrl;
        }
        hydrateEditorImages();
        handleEditorInput();
        pushHistoryCheckpoint();
        selectFigure(fig);
      } else if (options?.besideTarget && options.besideTarget.isConnected) {
        insertImagesBesideFigure(
          options.besideTarget,
          processedImages,
          options.besidePosition || 'after'
        );
      } else {
        insertImageBlocksAtRange(processedImages, options?.dropRange);
      }
    }

    if (processedMedia.length > 0) {
      if (options?.replaceMediaTarget && options.replaceMediaTarget.isConnected) {
        const nextAtt = processedMedia[0];
        const fig = options.replaceMediaTarget;
        const nextKind = getAttachmentMediaKind(nextAtt) === 'video' ? 'video' : 'audio';
        const durText = formatMediaDuration(nextAtt.durationSeconds);
        const existingTitle = fig.getAttribute('data-title')?.trim();
        const displayTitle = existingTitle || nextAtt.name;

        fig.className = `ink-media-block ${nextKind === 'video' ? 'ink-video-block' : 'ink-audio-block'}`;
        fig.setAttribute('data-media-type', nextKind);
        fig.setAttribute('data-att-id', nextAtt.id);
        fig.setAttribute('data-duration', durText);
        fig.setAttribute('data-title', displayTitle);
        fig.removeAttribute('data-loading');
        fig.removeAttribute('data-media-status');
        fig.removeAttribute('data-media-note');
        fig.classList.remove('is-missing');

        const titleEl = fig.querySelector('.ink-media-title');
        if (titleEl) titleEl.textContent = displayTitle;
        const durEl = fig.querySelector('.ink-media-duration');
        if (durEl) durEl.textContent = durText;

        const existingPlayer = fig.querySelector<HTMLMediaElement>('audio, video');
        const nextTag = nextKind === 'video' ? 'video' : 'audio';
        let player: HTMLMediaElement | null = existingPlayer;
        if (!player || player.tagName.toLowerCase() !== nextTag) {
          const freshPlayer = document.createElement(nextTag);
          freshPlayer.controls = true;
          freshPlayer.preload = 'metadata';
          if (nextKind === 'video' && freshPlayer instanceof HTMLVideoElement) {
            freshPlayer.playsInline = true;
          }
          if (player) {
            player.replaceWith(freshPlayer);
          } else {
            const cap = fig.querySelector('figcaption.ink-image-caption');
            if (cap) {
              cap.before(freshPlayer);
            } else {
              fig.appendChild(freshPlayer);
            }
          }
          player = freshPlayer;
        }
        player.setAttribute('data-att-id', nextAtt.id);
        const { fullUrl } = getCachedAttachmentUrls(nextAtt);
        if (fullUrl) {
          player.src = fullUrl;
        }

        if (existingTitle && existingTitle !== nextAtt.name) {
          void onUpdateAttachment(nextAtt.id, { name: existingTitle });
        }

        hydrateEditorImages();
        handleEditorInput(true);
        pushHistoryCheckpoint();
        selectMediaBlock(fig);
      } else {
        insertMediaBlocksAtRange(processedMedia, options?.dropRange, capturedAnchor);
      }
    } else {
      pendingMediaAnchorRef.current = null;
    }
  };

  const handleReuseVaultAttachment = async (att: VaultAttachment) => {
    const kind = getAttachmentMediaKind(att);
    if (kind !== 'image') {
      const capturedAnchor =
        pendingMediaAnchorRef.current ??
        captureCaretAnchor(editorRef.current, doc.id, savedRangeRef.current) ??
        savedAnchorRef.current;
      setShowMediaPicker(false);
      setImageError(null);
      if (!att.noteIds.includes(doc.id)) {
        await onUpdateAttachment(att.id, {
          noteIds: [...att.noteIds, doc.id],
        });
      }
      insertMediaBlocksAtRange([att], null, capturedAnchor);
      return;
    }

    if (isVaultMultiSelect) {
      setSelectedVaultAttIds((prev) =>
        prev.includes(att.id) ? prev.filter((id) => id !== att.id) : [...prev, att.id]
      );
      return;
    }
    const besideTarget = besideTargetFigureRef.current;
    besideTargetFigureRef.current = null;
    setIsAddingBesideMode(false);
    setShowImagePicker(false);
    setImageError(null);
    if (!att.noteIds.includes(doc.id)) {
      await onUpdateAttachment(att.id, {
        noteIds: [...att.noteIds, doc.id],
      });
    }
    if (besideTarget && besideTarget.isConnected) {
      insertImagesBesideFigure(besideTarget, [att], 'after');
    } else {
      insertImageBlocksAtRange([att]);
    }
  };

  const handleInsertSelectedVaultImages = async () => {
    const chosen = selectedVaultAttIds
      .map((id) => attachmentMap.get(id))
      .filter((a): a is VaultAttachment => Boolean(a));
    if (chosen.length === 0) return;

    const besideTarget = besideTargetFigureRef.current;
    besideTargetFigureRef.current = null;
    setIsAddingBesideMode(false);
    setIsVaultMultiSelect(false);
    setSelectedVaultAttIds([]);
    setShowImagePicker(false);
    setImageError(null);

    for (const att of chosen) {
      if (!att.noteIds.includes(doc.id)) {
        await onUpdateAttachment(att.id, {
          noteIds: [...att.noteIds, doc.id],
        });
      }
    }

    if (besideTarget && besideTarget.isConnected) {
      insertImagesBesideFigure(besideTarget, chosen, 'after');
    } else {
      insertImageBlocksAtRange(chosen);
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const pastedImages: File[] = [];
    if (dt.items) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) pastedImages.push(f);
        }
      }
    }
    if (pastedImages.length === 0 && dt.files && dt.files.length > 0) {
      for (let i = 0; i < dt.files.length; i++) {
        const f = dt.files[i];
        if (f.type.startsWith('image/')) pastedImages.push(f);
      }
    }

    if (pastedImages.length > 0) {
      e.preventDefault();
      saveSelectionRange();
      void processAndInsertFiles(pastedImages);
    }
  };

  const getRangeFromPoint = (x: number, y: number): Range | null => {
    const docWithCaret = document as Document & {
      caretRangeFromPoint?: (px: number, py: number) => Range | null;
      caretPositionFromPoint?: (
        px: number,
        py: number
      ) => { offsetNode: Node; offset: number } | null;
    };
    if (typeof docWithCaret.caretRangeFromPoint === 'function') {
      return docWithCaret.caretRangeFromPoint(x, y);
    }
    if (typeof docWithCaret.caretPositionFromPoint === 'function') {
      const pos = docWithCaret.caretPositionFromPoint(x, y);
      if (pos) {
        const range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
        return range;
      }
    }
    return null;
  };

  const handleEditorDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const hasFiles =
      e.dataTransfer?.types &&
      (Array.from(e.dataTransfer.types).includes('Files') ||
        e.dataTransfer.files?.length > 0);
    if (!hasFiles) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDraggingOver) setIsDraggingOver(true);
  };

  const handleEditorDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (
      canvasContainerRef.current &&
      e.relatedTarget instanceof Node &&
      canvasContainerRef.current.contains(e.relatedTarget)
    ) {
      return;
    }
    setIsDraggingOver(false);
  };

  const handleEditorDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    setIsDraggingOver(false);
    if (files.length === 0) return;
    e.preventDefault();
    const target = e.target as HTMLElement | null;
    const dropFig = target?.closest('figure.ink-image-block') as HTMLElement | null;
    const hasOnlyImages = files.every((f) => isSupportedImageFile(f));
    if (dropFig && hasOnlyImages && editorRef.current?.contains(dropFig)) {
      const rect = dropFig.getBoundingClientRect();
      const besidePosition = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
      void processAndInsertFiles(files, { besideTarget: dropFig, besidePosition });
      return;
    }
    const dropRange = getRangeFromPoint(e.clientX, e.clientY);
    void processAndInsertFiles(files, { dropRange });
  };

  const refreshHighlightContext = useCallback(() => {
    const root = editorRef.current;
    const container = canvasContainerRef.current;
    if (!root || !container || isPointerSelectingRef.current) {
      return;
    }
    if (
      (selectedFigureRef.current && selectedFigureRef.current.isConnected) ||
      (selectedMediaRef.current && selectedMediaRef.current.isConnected)
    ) {
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      setShowFloatingPalette(false);
      return;
    }

    const sel = window.getSelection();
    let range: Range | null = null;
    if (sel && sel.rangeCount > 0) {
      const live = sel.getRangeAt(0);
      if (root.contains(live.commonAncestorContainer)) {
        range = live;
        savedRangeRef.current = live.cloneRange();
      }
    }
    if (!range) {
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      return;
    }

    const ctx = getSelectionHighlightContext(root, range);
    if (!ctx.hasSelection && !(range.collapsed && ctx.insideHighlight)) {
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      setShowFloatingPalette(false);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    let targetRect = range.getBoundingClientRect();
    if ((targetRect.width === 0 && targetRect.height === 0) || range.collapsed) {
      if (ctx.activeMark && ctx.activeMark.isConnected) {
        targetRect = ctx.activeMark.getBoundingClientRect();
      } else {
        const clientRects = range.getClientRects();
        if (clientRects.length > 0) {
          targetRect = clientRects[0];
        }
      }
    }

    if (targetRect.width === 0 && targetRect.height === 0) {
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      return;
    }

    const relTop = targetRect.top - containerRect.top;
    const relBottom = targetRect.bottom - containerRect.top;
    const relCenterX = targetRect.left - containerRect.left + targetRect.width / 2;
    const containerWidth = container.clientWidth || 720;
    const approxBarWidth = 285;
    const clampedLeft = Math.max(
      0,
      Math.min(containerWidth - Math.min(containerWidth, approxBarWidth), relCenterX - approxBarWidth / 2)
    );

    setFloatingHighlightCtx({
      hasSelection: ctx.hasSelection,
      insideHighlight: ctx.insideHighlight,
      activeColor: ctx.activeColor,
      fullyHighlightedWithActive: ctx.fullyHighlightedWithActive,
    });
    setFloatingHighlightPos({
      top: relTop,
      bottom: relBottom,
      left: clampedLeft,
      placeBelow: relTop < 68,
    });
  }, []);

  useEffect(() => {
    const onGlobalPointerUp = () => {
      if (isPointerSelectingRef.current) {
        isPointerSelectingRef.current = false;
        window.requestAnimationFrame(() => refreshHighlightContext());
      }
    };
    const onGlobalPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !target?.closest('[data-highlight-popover="true"]') &&
        !target?.closest('[data-highlight-toolbar="true"]')
      ) {
        setShowToolbarHighlightPicker(false);
        setShowFloatingPalette(false);
      }
      if (!target?.closest('[data-media-picker="true"]')) {
        setShowMediaPicker(false);
      }
    };
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointerdown', onGlobalPointerDown);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointerdown', onGlobalPointerDown);
    };
  }, [refreshHighlightContext]);

  const getLiveOrSavedEditorRange = useCallback((): Range | null => {
    const root = editorRef.current;
    if (!root) return null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const live = sel.getRangeAt(0);
      if (root.contains(live.commonAncestorContainer)) {
        savedRangeRef.current = live.cloneRange();
        return live;
      }
    }
    if (savedRangeRef.current && root.contains(savedRangeRef.current.commonAncestorContainer)) {
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }
      return savedRangeRef.current;
    }
    return null;
  }, []);

  const handleApplyHighlight = useCallback(
    (choice: HighlightChoice, options?: { keepPopoverOpen?: boolean }) => {
      const root = editorRef.current;
      if (!root) return;
      const range = getLiveOrSavedEditorRange();
      if (!range) return;

      pushHistoryCheckpoint();
      const { changed, restoredRange } = applyHighlightToSelection(root, range, choice);
      if (restoredRange) {
        savedRangeRef.current = restoredRange.cloneRange();
      }

      const updatedRecent = recordRecentHighlightChoice(choice);
      setLastHighlightChoice(choice);
      setRecentHighlightChoices(updatedRecent);

      if (changed) {
        handleEditorInput(true);
        pushHistoryCheckpoint();
      }
      if (!options?.keepPopoverOpen) {
        setShowToolbarHighlightPicker(false);
        setShowFloatingPalette(false);
      }
      window.requestAnimationFrame(() => refreshHighlightContext());
    },
    [getLiveOrSavedEditorRange, handleEditorInput, pushHistoryCheckpoint, refreshHighlightContext]
  );

  const handleRemoveHighlight = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const range = getLiveOrSavedEditorRange();
    if (!range) return;

    pushHistoryCheckpoint();
    const { changed, restoredRange } = removeHighlightFromSelection(root, range);
    if (restoredRange) {
      savedRangeRef.current = restoredRange.cloneRange();
    }
    if (changed) {
      handleEditorInput(true);
      pushHistoryCheckpoint();
    }
    setShowToolbarHighlightPicker(false);
    setShowFloatingPalette(false);
    window.requestAnimationFrame(() => refreshHighlightContext());
  }, [getLiveOrSavedEditorRange, handleEditorInput, pushHistoryCheckpoint, refreshHighlightContext]);

  const handleQuickToggleHighlight = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const range = getLiveOrSavedEditorRange();
    if (!range) return;

    const ctx = getSelectionHighlightContext(root, range);
    const targetHex = normalizeHexColor(lastHighlightChoice.hex);
    if (
      ctx.insideHighlight &&
      ctx.fullyHighlightedWithActive &&
      normalizeHexColor(ctx.activeColor) === targetHex
    ) {
      handleRemoveHighlight();
    } else {
      handleApplyHighlight(lastHighlightChoice);
    }
  }, [getLiveOrSavedEditorRange, handleApplyHighlight, handleRemoveHighlight, lastHighlightChoice]);

  const performUndo = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    if (typingCheckpointTimerRef.current) {
      window.clearTimeout(typingCheckpointTimerRef.current);
      typingCheckpointTimerRef.current = null;
    }

    const currentHtml = sanitizeEditorHtml(root.innerHTML);
    const hist = historyRef.current;
    const activeEntry = hist.index >= 0 ? hist.stack[hist.index] : null;
    if (!activeEntry || activeEntry.html !== currentHtml) {
      pushHistoryCheckpoint(currentHtml);
    }

    if (historyRef.current.index > 0) {
      historyRef.current.index -= 1;
      const target = historyRef.current.stack[historyRef.current.index];
      root.innerHTML = target.html;
      hydrateEditorImages();
      root.focus();
      restoreEditorCaretOffset(root, target.caretOffset);
      handleEditorInput(true);
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      setShowFloatingPalette(false);
    }
  }, [handleEditorInput, hydrateEditorImages, pushHistoryCheckpoint, restoreEditorCaretOffset]);

  const performRedo = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    if (historyRef.current.index < historyRef.current.stack.length - 1) {
      historyRef.current.index += 1;
      const target = historyRef.current.stack[historyRef.current.index];
      root.innerHTML = target.html;
      hydrateEditorImages();
      root.focus();
      restoreEditorCaretOffset(root, target.caretOffset);
      handleEditorInput(true);
      setFloatingHighlightPos(null);
      setFloatingHighlightCtx(null);
      setShowFloatingPalette(false);
    }
  }, [handleEditorInput, hydrateEditorImages, restoreEditorCaretOffset]);

  const handleEditorKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    saveSelectionRange();
    if (
      e.shiftKey ||
      e.key.startsWith('Arrow') ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === 'a' ||
      e.key === 'A'
    ) {
      refreshHighlightContext();
    }
    if (e.key !== ' ') return;
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode) return;
    const text = sel.anchorNode.textContent || '';
    const trimmed = text.trim();

    const replaceBlockWith = (command: string, value?: string) => {
      pushHistoryCheckpoint();
      if (sel.anchorNode) {
        sel.anchorNode.textContent = '';
      }
      document.execCommand(command, false, value);
      handleEditorInput(true);
      pushHistoryCheckpoint();
    };

    if (trimmed === '#') replaceBlockWith('formatBlock', 'H1');
    else if (trimmed === '##') replaceBlockWith('formatBlock', 'H2');
    else if (trimmed === '###') replaceBlockWith('formatBlock', 'H3');
    else if (trimmed === '>') replaceBlockWith('formatBlock', 'BLOCKQUOTE');
    else if (trimmed === '-' || trimmed === '*') replaceBlockWith('insertUnorderedList');
    else if (trimmed === '1.') replaceBlockWith('insertOrderedList');
  };

  const execFormat = (command: string, value?: string) => {
    if (command === 'undo') {
      performUndo();
      return;
    }
    if (command === 'redo') {
      performRedo();
      return;
    }
    pushHistoryCheckpoint();
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    handleEditorInput(true);
    pushHistoryCheckpoint();
  };

  const insertWikiLink = (targetTitle: string) => {
    pushHistoryCheckpoint();
    editorRef.current?.focus();
    const token = `<span class="wiki-link-token">[[${targetTitle}]]</span>&nbsp;`;
    document.execCommand('insertHTML', false, token);
    handleEditorInput(true);
    pushHistoryCheckpoint();
    setShowWikiPicker(false);
  };

  const handleReplaceAll = () => {
    if (!editorRef.current || !findText) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'g');
    const updated = editorRef.current.innerHTML.replace(regex, replaceText);
    const clean = sanitizeEditorHtml(updated);
    editorRef.current.innerHTML = clean;
    hydrateEditorImages();
    const metrics = computeTextMetrics(clean);
    onUpdateDocument(doc.id, {
      content: clean,
      wordCount: metrics.words,
      charCount: metrics.characters,
    });
    setSaveState('saved');
  };

  const liveMetrics = useMemo(() => computeTextMetrics(doc.content), [doc.content]);

  const backlinks = useMemo(() => {
    const titleLower = (doc.title || '').trim().toLowerCase();
    if (!titleLower) return [];
    return allDocuments.filter((other) => {
      if (other.id === doc.id) return false;
      const links = extractWikiLinks(other.content).map((l) => l.toLowerCase());
      return links.some((l) => l === titleLower || titleLower.includes(l));
    });
  }, [allDocuments, doc.id, doc.title]);

  const outgoingLinks = useMemo(() => extractWikiLinks(doc.content), [doc.content]);

  const addTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTag.replace(/^#/, '').trim().toLowerCase();
    if (!clean || doc.tags.includes(clean)) {
      setNewTag('');
      return;
    }
    onUpdateDocument(doc.id, { tags: [...doc.tags, clean] });
    setNewTag('');
  };

  const removeTag = (tag: string) => {
    onUpdateDocument(doc.id, { tags: doc.tags.filter((t) => t !== tag) });
  };

  const addProperty = () => {
    const next: DocumentProperty[] = [...doc.properties, { key: 'Note', value: '' }];
    onUpdateDocument(doc.id, { properties: next });
  };

  const updateProperty = (index: number, field: 'key' | 'value', val: string) => {
    const next = doc.properties.map((p, i) => (i === index ? { ...p, [field]: val } : p));
    onUpdateDocument(doc.id, { properties: next });
  };

  const removeProperty = (index: number) => {
    onUpdateDocument(doc.id, { properties: doc.properties.filter((_, i) => i !== index) });
  };

  // Open Fullscreen ImageViewerModal starting at target <figure>
  const openViewerForFigure = (figureEl: HTMLElement | null) => {
    const root = editorRef.current;
    if (!root) return;
    const allFigs = Array.from(root.querySelectorAll<HTMLElement>('figure.ink-image-block'));
    const items: ViewerImageItem[] = [];
    let targetIdx = 0;

    allFigs.forEach((fig) => {
      const aid = fig.getAttribute('data-att-id');
      const att = aid ? attachmentMap.get(aid) : undefined;
      if (!att) return;
      if (fig === figureEl) {
        targetIdx = items.length;
      }
      const cap = fig.querySelector('figcaption.ink-image-caption')?.textContent || undefined;
      items.push({ attachment: att, caption: cap });
    });

    if (items.length === 0) return;
    setViewerImages(items);
    setViewerInitialIndex(targetIdx);
    setIsViewerOpen(true);
  };

  const placeCaretInBlock = useCallback((block: HTMLElement, atEnd = true) => {
    const root = editorRef.current;
    if (!root) return;
    root.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    if (atEnd) {
      range.selectNodeContents(block);
      range.collapse(false);
    } else {
      range.setStart(block, 0);
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    savedRangeRef.current = range.cloneRange();
  }, []);

  const ensureTextBlockAfterFigure = useCallback(
    (fig: HTMLElement, skipConsecutiveFloats = false): HTMLElement => {
      let anchor: HTMLElement = fig;
      if (skipConsecutiveFloats) {
        let probe = anchor.nextElementSibling as HTMLElement | null;
        while (
          probe &&
          isImageBlockOrRow(probe) &&
          (probe.getAttribute('data-align') === 'left' ||
            probe.getAttribute('data-align') === 'right')
        ) {
          anchor = probe;
          probe = anchor.nextElementSibling as HTMLElement | null;
        }
      }
      const nextEl = anchor.nextElementSibling as HTMLElement | null;
      if (nextEl && !isImageBlockOrRow(nextEl)) {
        return nextEl;
      }
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      anchor.after(p);
      return p;
    },
    []
  );

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    saveSelectionRange();
    const target = e.target as HTMLElement;
    const root = editorRef.current;

    const mediaFig = target.closest('figure.ink-media-block') as HTMLElement | null;
    if (mediaFig && root?.contains(mediaFig)) {
      if (target.closest('figcaption.ink-image-caption')) {
        e.preventDefault();
        selectMediaBlock(mediaFig);
        setIsRenamingMedia(false);
        setIsEditingCaption(true);
        return;
      }
      if (selectedMediaRef.current === mediaFig) {
        const aid = mediaFig.getAttribute('data-att-id');
        if (!aid || !attachmentMap.get(aid) || mediaFig.classList.contains('is-missing')) {
          e.preventDefault();
          replaceTargetMediaRef.current = mediaFig;
          replaceMediaInputRef.current?.click();
          return;
        }
      }
      // Do not preventDefault on native <audio>/<video> controls so play/pause/seek work smoothly
      selectMediaBlock(mediaFig);
      return;
    }

    const figureEl = target.closest('figure.ink-image-block') as HTMLElement | null;
    if (figureEl && root?.contains(figureEl)) {
      e.preventDefault();
      if (target.closest('figcaption.ink-image-caption')) {
        selectFigure(figureEl);
        setIsEditingCaption(true);
        return;
      }
      if (selectedFigureRef.current === figureEl) {
        const aid = figureEl.getAttribute('data-att-id');
        if (!aid || !attachmentMap.get(aid)) {
          replaceTargetFigureRef.current = figureEl;
          replaceInputRef.current?.click();
        } else {
          // Clicking an already-selected image opens fullscreen viewer
          openViewerForFigure(figureEl);
        }
      } else {
        selectFigure(figureEl);
      }
      return;
    }

    // Clicking outside image or media blocks deselects active block
    if (selectedFigureRef.current) {
      selectFigure(null);
    }
    if (selectedMediaRef.current) {
      selectMediaBlock(null);
    }

    if (target.classList.contains('wiki-link-token')) {
      const raw = target.textContent?.replace(/^\[\[|\]\]$/g, '').trim();
      if (!raw) return;
      const match = allDocuments.find(
        (d) =>
          d.title.toLowerCase() === raw.toLowerCase() ||
          d.title.toLowerCase().includes(raw.toLowerCase())
      );
      if (match) {
        if (isSplitMode && onOpenInOtherPane) {
          onOpenInOtherPane(match.id);
        } else {
          onSelectDocument(match.id);
        }
      }
      return;
    }

    // Side-space click handling: clicking the empty horizontal space beside a floated or shrunk image/row
    if (root && target === root) {
      const editorWidth = Math.max(240, root.clientWidth);
      const topBlocks = Array.from(root.children).filter(
        (el): el is HTMLElement => el instanceof HTMLElement && isImageBlockOrRow(el)
      );

      const adjacentBlock = topBlocks.find((blk) => {
        if (blk.getAttribute('data-size') === '100') return false;
        const rect = blk.getBoundingClientRect();
        const align = blk.getAttribute('data-align') || 'center';
        const withinY = e.clientY >= rect.top - 12 && e.clientY <= rect.bottom + 12;
        if (!withinY) return false;
        if (align === 'right') return e.clientX < rect.left;
        if (align === 'left') return e.clientX > rect.right;
        // Shrunk centered image/row (<= 82% width): clicking left or right side floats it so user can write beside it
        if (rect.width <= editorWidth * 0.82) {
          return e.clientX < rect.left || e.clientX > rect.right;
        }
        return false;
      });

      if (adjacentBlock) {
        if ((adjacentBlock.getAttribute('data-align') || 'center') === 'center') {
          const rect = adjacentBlock.getBoundingClientRect();
          const nextAlign: ImageAlignMode = e.clientX > rect.right ? 'left' : 'right';
          adjacentBlock.setAttribute('data-align', nextAlign);
          const curPct = Number(adjacentBlock.getAttribute('data-pct'));
          if (!Number.isFinite(curPct) || curPct < 15) {
            const pct = Math.max(
              25,
              Math.min(75, Math.round((rect.width / editorWidth) * 100))
            );
            adjacentBlock.setAttribute('data-size', 'custom');
            adjacentBlock.setAttribute('data-pct', String(pct));
          }
          hydrateEditorImages();
        }

        // Skip past consecutive floated siblings so text flows beside/between them cleanly
        let tailAnchor: HTMLElement = adjacentBlock;
        let nextCheck = tailAnchor.nextElementSibling as HTMLElement | null;
        while (
          nextCheck &&
          isImageBlockOrRow(nextCheck) &&
          (nextCheck.getAttribute('data-align') === 'left' ||
            nextCheck.getAttribute('data-align') === 'right')
        ) {
          tailAnchor = nextCheck;
          nextCheck = tailAnchor.nextElementSibling as HTMLElement | null;
        }

        let candidate: HTMLElement | null = null;
        let sibling = tailAnchor.nextElementSibling as HTMLElement | null;
        while (sibling && !isImageBlockOrRow(sibling)) {
          const sibRect = sibling.getBoundingClientRect();
          if (sibRect.top <= e.clientY + 10) {
            candidate = sibling;
          }
          if (sibRect.bottom >= e.clientY) {
            break;
          }
          sibling = sibling.nextElementSibling as HTMLElement | null;
        }

        if (!candidate) {
          const nextBlock = ensureTextBlockAfterFigure(tailAnchor, true);
          placeCaretInBlock(nextBlock, false);
          handleEditorInput();
        } else {
          placeCaretInBlock(candidate, Boolean((candidate.textContent || '').trim()));
        }
      }
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const root = editorRef.current;
    if (!root) return;

    const isMod = e.metaKey || e.ctrlKey;
    if (isMod && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        performRedo();
      } else {
        performUndo();
      }
      return;
    }
    if (isMod && !e.altKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      performRedo();
      return;
    }
    if (isMod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      handleQuickToggleHighlight();
      return;
    }

    if (!isMod && !e.altKey && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete')) {
      setFloatingHighlightPos(null);
      setShowFloatingPalette(false);
    }

    const selectedMedia =
      selectedMediaRef.current && selectedMediaRef.current.isConnected
        ? selectedMediaRef.current
        : null;

    if (selectedMedia) {
      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        selectMediaBlock(null);
        const nextBlock = ensureTextBlockAfterFigure(selectedMedia);
        placeCaretInBlock(nextBlock, !(nextBlock.textContent || '').trim());
        handleEditorInput();
        return;
      }
      if (e.key === 'Escape' || e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        selectMediaBlock(null);
        const nextBlock = ensureTextBlockAfterFigure(selectedMedia);
        placeCaretInBlock(nextBlock, false);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        selectMediaBlock(null);
        const prevEl = selectedMedia.previousElementSibling as HTMLElement | null;
        if (prevEl && !isMediaOrImageBlock(prevEl)) {
          placeCaretInBlock(prevEl, true);
        } else {
          const p = document.createElement('p');
          p.appendChild(document.createElement('br'));
          selectedMedia.before(p);
          placeCaretInBlock(p, false);
          handleEditorInput();
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        const fallbackNext = selectedMedia.nextElementSibling as HTMLElement | null;
        const fallbackPrev = selectedMedia.previousElementSibling as HTMLElement | null;
        handleRemoveActiveMedia();
        if (fallbackNext && fallbackNext.isConnected && !isMediaOrImageBlock(fallbackNext)) {
          placeCaretInBlock(fallbackNext, false);
        } else if (fallbackPrev && fallbackPrev.isConnected && !isMediaOrImageBlock(fallbackPrev)) {
          placeCaretInBlock(fallbackPrev, true);
        }
        return;
      }
    }

    const selectedFig =
      selectedFigureRef.current && selectedFigureRef.current.isConnected
        ? selectedFigureRef.current
        : null;

    if (selectedFig) {
      const selectedAnchorBlock = selectedFig.parentElement?.classList.contains('ink-image-row')
        ? selectedFig.parentElement
        : selectedFig;

      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        selectFigure(null);
        const nextBlock = ensureTextBlockAfterFigure(selectedAnchorBlock);
        placeCaretInBlock(nextBlock, !(nextBlock.textContent || '').trim());
        handleEditorInput();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        selectFigure(null);
        const nextBlock = ensureTextBlockAfterFigure(selectedAnchorBlock);
        placeCaretInBlock(nextBlock, false);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        selectFigure(null);
        const nextBlock = ensureTextBlockAfterFigure(selectedAnchorBlock);
        placeCaretInBlock(nextBlock, false);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        selectFigure(null);
        const prevEl = selectedAnchorBlock.previousElementSibling as HTMLElement | null;
        if (prevEl && !isMediaOrImageBlock(prevEl)) {
          placeCaretInBlock(prevEl, true);
        } else {
          const p = document.createElement('p');
          p.appendChild(document.createElement('br'));
          selectedAnchorBlock.before(p);
          placeCaretInBlock(p, false);
          handleEditorInput();
        }
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        const fallbackNext = selectedAnchorBlock.nextElementSibling as HTMLElement | null;
        const fallbackPrev = selectedAnchorBlock.previousElementSibling as HTMLElement | null;
        handleRemoveActiveImage();
        if (fallbackNext && fallbackNext.isConnected && !isMediaOrImageBlock(fallbackNext)) {
          placeCaretInBlock(fallbackNext, false);
        } else if (fallbackPrev && fallbackPrev.isConnected && !isMediaOrImageBlock(fallbackPrev)) {
          placeCaretInBlock(fallbackPrev, true);
        }
        return;
      }
    }

    // Prevent Backspace at the very start of a paragraph from silently destroying an image, row, or recording right before it
    if (e.key === 'Backspace') {
      const sel = window.getSelection();
      if (sel && sel.isCollapsed && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        let block: Node | null = range.startContainer;
        while (block && block.parentNode !== root) {
          block = block.parentNode;
        }
        if (block instanceof HTMLElement && range.startOffset === 0) {
          const caretCheck = document.createRange();
          caretCheck.setStart(block, 0);
          caretCheck.setEnd(range.startContainer, range.startOffset);
          if (caretCheck.toString().length === 0) {
            const prevSib = block.previousElementSibling as HTMLElement | null;
            if (prevSib && prevSib.classList.contains('ink-image-block')) {
              e.preventDefault();
              selectFigure(prevSib);
            } else if (prevSib && prevSib.classList.contains('ink-media-block')) {
              e.preventDefault();
              selectMediaBlock(prevSib);
            } else if (prevSib && prevSib.classList.contains('ink-image-row')) {
              const firstChildFig = prevSib.querySelector<HTMLElement>('figure.ink-image-block');
              if (firstChildFig) {
                e.preventDefault();
                selectFigure(firstChildFig);
              }
            }
          }
        }
      }
    }
  };

  const handleEditorDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const figureEl = target.closest('figure.ink-image-block') as HTMLElement | null;
    if (figureEl && !target.closest('figcaption.ink-image-caption')) {
      e.preventDefault();
      openViewerForFigure(figureEl);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-image-toolbar="true"]')) {
      return;
    }
    const fig = target.closest('figure.ink-image-block') as HTMLElement | null;
    if (fig && editorRef.current?.contains(fig)) {
      if (hoveredFigureRef.current !== fig) {
        hoveredFigureRef.current = fig;
        setHoveredMeta(readFigureMeta(fig));
      }
    } else if (hoveredFigureRef.current) {
      hoveredFigureRef.current = null;
      setHoveredMeta(null);
    }
  };

  const handleCanvasMouseLeave = () => {
    if (hoveredFigureRef.current) {
      hoveredFigureRef.current = null;
      setHoveredMeta(null);
    }
  };

  // Determine which figure receives contextual toolbar actions (selected takes priority, else hovered)
  const activeFigureEl =
    (selectedFigureRef.current?.isConnected ? selectedFigureRef.current : null) ||
    (hoveredFigureRef.current?.isConnected ? hoveredFigureRef.current : null);
  const activeMeta = selectedMeta || hoveredMeta;

  const mutateActiveFigure = (mutator: (fig: HTMLElement) => void) => {
    const fig = activeFigureEl;
    if (!fig) return;
    mutator(fig);
    hydrateEditorImages();
    handleEditorInput();
    if (selectedFigureRef.current === fig) {
      setSelectedMeta(readFigureMeta(fig));
    } else if (hoveredFigureRef.current === fig) {
      setHoveredMeta(readFigureMeta(fig));
    }
  };

  const handleSetImageSize = (size: ImageDisplaySize) => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (rowEl) {
        const numeric = Number(size);
        if (Number.isFinite(numeric) && numeric >= 25 && numeric <= 100) {
          rowEl.setAttribute('data-size', size === '33' || size === '66' ? 'custom' : size);
          rowEl.setAttribute('data-pct', String(numeric));
          if (numeric === 100) {
            rowEl.setAttribute('data-align', 'center');
          }
        }
        return;
      }
      fig.setAttribute('data-size', size);
      fig.removeAttribute('data-width');
      const numeric = Number(size);
      if (Number.isFinite(numeric) && numeric >= 15 && numeric <= 100) {
        fig.setAttribute('data-pct', String(numeric));
        if (numeric === 100) {
          fig.setAttribute('data-align', 'center');
        }
      } else {
        fig.removeAttribute('data-pct');
      }
      fig.style.removeProperty('width');
      fig.style.removeProperty('max-width');
      fig.style.removeProperty('flex');
    });
  };

  // Smoothly resize either standalone image width (15-100%) or individual photo share inside a 2/3/4-image row
  const handleSetPhotoPct = (nextPctRaw: number) => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (!rowEl) {
        const clamped = Math.max(15, Math.min(100, Math.round(nextPctRaw)));
        fig.setAttribute('data-size', 'custom');
        fig.setAttribute('data-pct', String(clamped));
        fig.removeAttribute('data-width');
        if (clamped === 100) {
          fig.setAttribute('data-align', 'center');
        }
        return;
      }

      const rowFigs = Array.from(rowEl.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
      );
      if (rowFigs.length < 2) return;
      const minShare = 12;
      const maxShare = Math.max(minShare, 100 - minShare * (rowFigs.length - 1));
      const targetPct = Math.max(minShare, Math.min(maxShare, Math.round(nextPctRaw)));

      const currentShares = rowFigs.map((f) => {
        const stored = Number(f.getAttribute('data-pct'));
        if (Number.isFinite(stored) && stored >= 10) return stored;
        const w = f.getBoundingClientRect().width;
        return w > 0 ? w : 100;
      });
      const activeIdx = rowFigs.indexOf(fig);
      const otherSum = currentShares.reduce((acc, v, idx) => (idx === activeIdx ? acc : acc + v), 0);
      const remainingPct = 100 - targetPct;

      const nextShares = rowFigs.map((_, idx) => {
        if (idx === activeIdx) return targetPct;
        const rawShare =
          otherSum > 0
            ? (currentShares[idx] / otherSum) * remainingPct
            : remainingPct / (rowFigs.length - 1);
        return Math.max(minShare, Math.round(rawShare));
      });

      // Keep total normalized cleanly around 100
      const actualSum = nextShares.reduce((a, b) => a + b, 0);
      const diff = 100 - actualSum;
      if (diff !== 0) {
        const adjustIdx = rowFigs.findIndex((_, idx) => idx !== activeIdx);
        if (adjustIdx >= 0) {
          nextShares[adjustIdx] = Math.max(minShare, nextShares[adjustIdx] + diff);
        }
      }

      rowFigs.forEach((f, idx) => {
        f.setAttribute('data-size', 'custom');
        f.setAttribute('data-pct', String(nextShares[idx]));
        f.removeAttribute('data-width');
      });
    });
  };

  // Smoothly resize the entire 2/3/4-image row width (25-100%)
  const handleSetRowPct = (nextPctRaw: number) => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (!rowEl) return;
      const clamped = Math.max(25, Math.min(100, Math.round(nextPctRaw)));
      rowEl.setAttribute('data-size', 'custom');
      rowEl.setAttribute('data-pct', String(clamped));
      if (clamped > 85 && rowEl.getAttribute('data-align') !== 'center') {
        rowEl.setAttribute('data-align', 'center');
      }
    });
  };

  const handleEqualizeRow = () => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (!rowEl) return;
      const rowFigs = Array.from(rowEl.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
      );
      rowFigs.forEach((f) => {
        f.setAttribute('data-size', 'medium');
        f.removeAttribute('data-pct');
        f.removeAttribute('data-width');
        f.style.removeProperty('flex');
      });
    });
  };

  const handleCycleRowGap = () => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (!rowEl) return;
      const cur = rowEl.getAttribute('data-gap') || 'normal';
      const next = cur === 'normal' ? 'compact' : cur === 'compact' ? 'wide' : 'normal';
      rowEl.setAttribute('data-gap', next);
    });
  };

  const handleSetRowFitAll = (fit: ImageFitMode) => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (!rowEl) {
        fig.setAttribute('data-fit', fit);
        return;
      }
      rowEl.querySelectorAll<HTMLElement>('figure.ink-image-block').forEach((f) => {
        f.setAttribute('data-fit', fit);
      });
    });
  };

  const handleSetImageFit = (fit: ImageFitMode) => {
    mutateActiveFigure((fig) => {
      fig.setAttribute('data-fit', fit);
    });
  };

  const handleSetImageAlign = (align: ImageAlignMode) => {
    mutateActiveFigure((fig) => {
      const rowEl = fig.parentElement?.classList.contains('ink-image-row')
        ? fig.parentElement
        : null;
      if (rowEl) {
        rowEl.setAttribute('data-align', align);
        const rawPctAttr = rowEl.getAttribute('data-pct');
        const curPct = rawPctAttr ? Number(rawPctAttr) : NaN;
        if (
          (align === 'left' || align === 'right') &&
          (rowEl.getAttribute('data-size') === '100' || !Number.isFinite(curPct) || curPct > 78)
        ) {
          rowEl.setAttribute('data-size', 'custom');
          rowEl.setAttribute('data-pct', '55');
        }
        if ((align === 'left' || align === 'right') && !rowEl.nextElementSibling) {
          const trailingP = document.createElement('p');
          trailingP.appendChild(document.createElement('br'));
          rowEl.after(trailingP);
        }
        return;
      }
      fig.setAttribute('data-align', align);
      const rawFigPct = fig.getAttribute('data-pct');
      const curFigPct = rawFigPct ? Number(rawFigPct) : NaN;
      if (
        (align === 'left' || align === 'right') &&
        (fig.getAttribute('data-size') === '100' || (Number.isFinite(curFigPct) && curFigPct > 85))
      ) {
        fig.setAttribute('data-size', 'medium');
        fig.removeAttribute('data-width');
        fig.removeAttribute('data-pct');
        fig.style.removeProperty('width');
        fig.style.removeProperty('max-width');
      }
      if ((align === 'left' || align === 'right') && !fig.nextElementSibling) {
        const trailingP = document.createElement('p');
        trailingP.appendChild(document.createElement('br'));
        fig.after(trailingP);
      }
    });
  };

  const handleTriggerAddBeside = () => {
    const fig = activeFigureEl;
    if (!fig) return;
    selectFigure(fig);
    besideTargetFigureRef.current = fig;
    setIsAddingBesideMode(true);
    setShowWikiPicker(false);
    setShowImagePicker(true);
  };

  const handleJoinWithAdjacentImage = () => {
    const fig = activeFigureEl;
    if (!fig) return;

    const currentRow = fig.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;

    const resetFigureForRow = (el: HTMLElement) => {
      el.setAttribute('data-align', 'center');
      el.setAttribute('data-size', 'medium');
      el.removeAttribute('data-width');
      el.removeAttribute('data-pct');
      el.style.removeProperty('width');
      el.style.removeProperty('max-width');
      el.style.removeProperty('flex');
    };

    if (currentRow) {
      const next = currentRow.nextElementSibling;
      const prev = currentRow.previousElementSibling;
      if (next instanceof HTMLElement && next.classList.contains('ink-image-block')) {
        resetFigureForRow(next);
        currentRow.appendChild(next);
      } else if (next instanceof HTMLElement && next.classList.contains('ink-image-row')) {
        Array.from(next.children).forEach((child) => {
          if (child instanceof HTMLElement && child.classList.contains('ink-image-block')) {
            resetFigureForRow(child);
            currentRow.appendChild(child);
          }
        });
        next.remove();
      } else if (prev instanceof HTMLElement && prev.classList.contains('ink-image-block')) {
        resetFigureForRow(prev);
        currentRow.prepend(prev);
      } else if (prev instanceof HTMLElement && prev.classList.contains('ink-image-row')) {
        const prevFigs = Array.from(prev.children).filter(
          (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
        );
        for (let i = prevFigs.length - 1; i >= 0; i--) {
          resetFigureForRow(prevFigs[i]);
          currentRow.prepend(prevFigs[i]);
        }
        prev.remove();
      } else {
        return;
      }
      Array.from(currentRow.children).forEach((child) => {
        if (child instanceof HTMLElement && child.classList.contains('ink-image-block')) {
          resetFigureForRow(child);
        }
      });
      currentRow.setAttribute('data-count', String(currentRow.children.length));
      hydrateEditorImages();
      handleEditorInput();
      selectFigure(fig);
      return;
    }

    const next = fig.nextElementSibling;
    const prev = fig.previousElementSibling;

    if (next instanceof HTMLElement && next.classList.contains('ink-image-row')) {
      resetFigureForRow(fig);
      next.prepend(fig);
      Array.from(next.children).forEach((c) => {
        if (c instanceof HTMLElement && c.classList.contains('ink-image-block')) {
          resetFigureForRow(c);
        }
      });
      next.setAttribute('data-count', String(next.children.length));
    } else if (next instanceof HTMLElement && next.classList.contains('ink-image-block')) {
      const row = createImageRowElement([], 'center', '100');
      fig.replaceWith(row);
      row.appendChild(fig);
      row.appendChild(next);
      resetFigureForRow(fig);
      resetFigureForRow(next);
      row.setAttribute('data-count', '2');
    } else if (prev instanceof HTMLElement && prev.classList.contains('ink-image-row')) {
      resetFigureForRow(fig);
      prev.appendChild(fig);
      Array.from(prev.children).forEach((c) => {
        if (c instanceof HTMLElement && c.classList.contains('ink-image-block')) {
          resetFigureForRow(c);
        }
      });
      prev.setAttribute('data-count', String(prev.children.length));
    } else if (prev instanceof HTMLElement && prev.classList.contains('ink-image-block')) {
      const row = createImageRowElement([], 'center', '100');
      prev.replaceWith(row);
      row.appendChild(prev);
      row.appendChild(fig);
      resetFigureForRow(prev);
      resetFigureForRow(fig);
      row.setAttribute('data-count', '2');
    } else {
      return;
    }

    hydrateEditorImages();
    handleEditorInput();
    selectFigure(fig);
  };

  const handleMoveFigureInRow = (direction: -1 | 1) => {
    const fig = activeFigureEl;
    const row = fig?.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;
    if (!fig || !row) return;
    if (direction === -1 && fig.previousElementSibling) {
      fig.previousElementSibling.before(fig);
    } else if (direction === 1 && fig.nextElementSibling) {
      fig.nextElementSibling.after(fig);
    } else {
      return;
    }
    hydrateEditorImages();
    handleEditorInput();
    selectFigure(fig);
  };

  const handleUngroupRow = () => {
    const fig = activeFigureEl;
    const row = fig?.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;
    if (!fig || !row) return;
    const figures = Array.from(row.children).filter(
      (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
    );
    if (figures.length === 0) return;

    const rowAlign = (row.getAttribute('data-align') || 'right') as ImageAlignMode;
    const targetAlign: ImageAlignMode =
      rowAlign === 'left' ? 'left' : rowAlign === 'right' ? 'right' : 'center';
    const frag = document.createDocumentFragment();
    figures.forEach((childFig) => {
      childFig.setAttribute('data-align', targetAlign);
      childFig.setAttribute('data-size', 'medium');
      childFig.removeAttribute('data-width');
      childFig.removeAttribute('data-pct');
      childFig.style.removeProperty('width');
      childFig.style.removeProperty('max-width');
      childFig.style.removeProperty('flex');
      frag.appendChild(childFig);
    });
    const hadNext = Boolean(row.nextSibling);
    row.replaceWith(frag);
    const lastFig = figures[figures.length - 1];
    if (!hadNext && lastFig) {
      const trailingP = document.createElement('p');
      trailingP.appendChild(document.createElement('br'));
      lastFig.after(trailingP);
    }
    hydrateEditorImages();
    handleEditorInput();
    selectFigure(fig);
  };

  // Split a 2+ image row into left & right floated images so text flows directly between them
  const handleSplitRowAroundText = () => {
    const fig = activeFigureEl;
    const row = fig?.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;
    if (!fig || !row) return;
    const figures = Array.from(row.children).filter(
      (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
    );
    if (figures.length < 2) return;

    const perPct = figures.length === 2 ? '28' : '24';
    const frag = document.createDocumentFragment();
    figures.forEach((childFig, idx) => {
      const isRightSide = idx === figures.length - 1;
      childFig.setAttribute('data-align', isRightSide ? 'right' : 'left');
      childFig.setAttribute('data-size', 'custom');
      childFig.setAttribute('data-pct', perPct);
      childFig.removeAttribute('data-width');
      childFig.style.removeProperty('flex');
      frag.appendChild(childFig);
    });

    const lastFig = figures[figures.length - 1];
    row.replaceWith(frag);
    const textBlock = ensureTextBlockAfterFigure(lastFig, true);
    hydrateEditorImages();
    handleEditorInput();
    selectFigure(null);
    placeCaretInBlock(textBlock, !(textBlock.textContent || '').trim());
  };

  // Move active image or side-by-side row up or down past adjacent paragraphs/blocks
  const handleMoveBlockUpDown = (direction: -1 | 1) => {
    const fig = activeFigureEl;
    if (!fig) return;
    const block = fig.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : fig;
    if (direction === -1) {
      const prev = block.previousElementSibling;
      if (!prev) return;
      prev.before(block);
    } else {
      const next = block.nextElementSibling;
      if (!next) return;
      next.after(block);
    }
    hydrateEditorImages();
    handleEditorInput();
    selectFigure(fig);
    block.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const handleSaveCaption = (value: string) => {
    const mediaFig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (mediaFig) {
      const trimmed = value.trim().slice(0, 500);
      let capEl = mediaFig.querySelector('figcaption.ink-image-caption');
      if (trimmed) {
        if (!capEl) {
          capEl = document.createElement('figcaption');
          capEl.className = 'ink-image-caption';
          mediaFig.appendChild(capEl);
        }
        capEl.textContent = trimmed;
      } else if (capEl) {
        capEl.remove();
      }
      handleEditorInput();
      setSelectedMediaMeta(readMediaMeta(mediaFig));
      return;
    }

    const fig = selectedFigureRef.current || activeFigureEl;
    if (!fig) return;
    if (selectedFigureRef.current !== fig) {
      if (selectedFigureRef.current) {
        selectedFigureRef.current.classList.remove('is-selected');
      }
      selectedFigureRef.current = fig;
      fig.classList.add('is-selected');
    }
    const trimmed = value.trim().slice(0, 500);
    let capEl = fig.querySelector('figcaption.ink-image-caption');
    if (trimmed) {
      if (!capEl) {
        capEl = document.createElement('figcaption');
        capEl.className = 'ink-image-caption';
        fig.appendChild(capEl);
      }
      capEl.textContent = trimmed;
    } else if (capEl) {
      capEl.remove();
    }
    handleEditorInput();
    setSelectedMeta(readFigureMeta(fig));
  };

  const handleSetMediaSize = (pct: number) => {
    const fig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (!fig) return;
    const clamped = Math.max(40, Math.min(100, Math.round(pct)));
    fig.setAttribute('data-pct', String(clamped));
    hydrateEditorImages();
    handleEditorInput();
    setSelectedMediaMeta(readMediaMeta(fig));
  };

  const handleSetMediaAlign = (align: 'left' | 'center' | 'right') => {
    const fig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (!fig) return;
    fig.setAttribute('data-align', align);
    hydrateEditorImages();
    handleEditorInput();
    setSelectedMediaMeta(readMediaMeta(fig));
  };

  const handleMoveMediaUpDown = (direction: -1 | 1) => {
    const fig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (!fig) return;
    if (direction === -1) {
      const prev = fig.previousElementSibling;
      if (!prev) return;
      prev.before(fig);
    } else {
      const next = fig.nextElementSibling;
      if (!next) return;
      next.after(fig);
    }
    hydrateEditorImages();
    handleEditorInput();
    selectMediaBlock(fig);
    fig.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const handleDownloadActiveMedia = async () => {
    if (!selectedMediaMeta) return;
    const att = attachmentMap.get(selectedMediaMeta.attId);
    if (!att) return;
    const extMap: Record<string, string> = {
      'audio/webm': 'webm',
      'audio/mp4': 'm4a',
      'audio/mpeg': 'mp3',
      'audio/ogg': 'ogg',
      'audio/wav': 'wav',
      'video/webm': 'webm',
      'video/mp4': 'mp4',
      'video/quicktime': 'mov',
    };
    const ext = extMap[att.mimeType] || 'webm';
    const baseName = (att.name || 'recording').replace(/[^a-z0-9\-_.\s]/gi, '_');
    const fileName = baseName.toLowerCase().endsWith(`.${ext}`) ? baseName : `${baseName}.${ext}`;
    const downloadUrl =
      getCachedAttachmentUrls(att).fullUrl ||
      (await resolveAttachmentMediaUrlAsync(att)) ||
      att.dataUrl;
    if (!downloadUrl) {
      setImageError('Recording file is unavailable locally on this device.');
      return;
    }
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleTriggerReplaceMedia = () => {
    const fig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (!fig) return;
    replaceTargetMediaRef.current = fig;
    replaceMediaInputRef.current?.click();
  };

  const applyMediaTitleUpdate = (
    attId: string | null,
    rawTitle: string,
    preferredFig?: HTMLElement | null
  ) => {
    const trimmed = rawTitle.trim().slice(0, 200);
    if (!trimmed) return;
    const root = editorRef.current;
    const targets: HTMLElement[] = [];
    if (root && attId) {
      root.querySelectorAll<HTMLElement>('figure.ink-media-block').forEach((el) => {
        if (el.getAttribute('data-att-id') === attId) {
          targets.push(el);
        }
      });
    }
    if (preferredFig && preferredFig.isConnected && !targets.includes(preferredFig)) {
      targets.push(preferredFig);
    }
    targets.forEach((target) => {
      target.setAttribute('data-title', trimmed);
      const titleEl = target.querySelector('.ink-media-title');
      if (titleEl) {
        titleEl.textContent = trimmed;
      }
    });
    if (targets.length > 0) {
      handleEditorInput();
    }
    if (selectedMediaRef.current?.isConnected) {
      setSelectedMediaMeta(readMediaMeta(selectedMediaRef.current));
    }
    if (attId) {
      void onUpdateAttachment(attId, { name: trimmed });
    }
  };

  const handleRenameActiveMedia = (rawTitle: string) => {
    const fig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (!fig) return;
    const attId = fig.getAttribute('data-att-id');
    applyMediaTitleUpdate(attId, rawTitle, fig);
  };

  const handleRemoveActiveMedia = () => {
    const fig = selectedMediaRef.current?.isConnected ? selectedMediaRef.current : null;
    if (!fig) return;
    pushHistoryCheckpoint();
    selectMediaBlock(null);
    fig.remove();
    hydrateEditorImages();
    handleEditorInput(true);
    pushHistoryCheckpoint();
  };

  const handleRemoveActiveImage = () => {
    const fig = activeFigureEl;
    if (!fig) return;
    const parentRow = fig.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;

    if (selectedFigureRef.current === fig) selectFigure(null);
    if (hoveredFigureRef.current === fig) {
      hoveredFigureRef.current = null;
      setHoveredMeta(null);
    }
    fig.remove();

    if (parentRow) {
      const remaining = Array.from(parentRow.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
      );
      if (remaining.length === 0) {
        parentRow.remove();
      } else if (remaining.length === 1) {
        const sole = remaining[0];
        const rowAlign = (parentRow.getAttribute('data-align') || 'right') as ImageAlignMode;
        sole.setAttribute('data-align', rowAlign === 'left' ? 'left' : 'right');
        sole.setAttribute('data-size', 'medium');
        sole.removeAttribute('data-width');
        sole.removeAttribute('data-pct');
        sole.style.removeProperty('width');
        sole.style.removeProperty('max-width');
        sole.style.removeProperty('flex');
        parentRow.replaceWith(sole);
      } else {
        parentRow.setAttribute('data-count', String(remaining.length));
        remaining.forEach((f) => {
          f.setAttribute('data-size', 'medium');
          f.removeAttribute('data-pct');
          f.removeAttribute('data-width');
          f.style.removeProperty('flex');
        });
      }
    }

    hydrateEditorImages();
    handleEditorInput();
  };

  const handleCopyActiveImage = async () => {
    if (!activeMeta) return;
    const att = attachmentMap.get(activeMeta.attId);
    if (!att) return;
    try {
      await copyAttachmentImageToClipboard(att);
      setCopiedAttId(att.id);
      window.setTimeout(() => setCopiedAttId(null), 1800);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Unable to copy image to clipboard.');
    }
  };

  const handleTriggerReplaceImage = () => {
    if (!activeFigureEl) return;
    replaceTargetFigureRef.current = activeFigureEl;
    replaceInputRef.current?.click();
  };

  // Interactive edge drag-to-resize handle (standalone % OR column-split inside 2/3/4-image row)
  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const fig = activeFigureEl;
    if (!fig || !editorRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    selectFigure(fig);

    const startX = e.clientX;
    const rowEl = fig.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;
    const editorWidth = Math.max(240, editorRef.current.clientWidth);

    if (rowEl) {
      const rowFigs = Array.from(rowEl.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ink-image-block')
      );
      if (rowFigs.length < 2) return;
      const figIdx = rowFigs.indexOf(fig);
      const isLast = figIdx === rowFigs.length - 1;
      const neighborIdx = isLast ? figIdx - 1 : figIdx + 1;
      const neighborFig = rowFigs[neighborIdx];
      if (!neighborFig) return;

      const startWidths = rowFigs.map((f) => f.getBoundingClientRect().width);
      const totalWidth = Math.max(100, startWidths.reduce((a, b) => a + b, 0));
      const startShares = startWidths.map((w) => (w / totalWidth) * 100);
      const pairShareSum = startShares[figIdx] + startShares[neighborIdx];
      const minShare = 12;

      setResizingLabel(`${Math.round(startShares[figIdx])}%`);

      const onMove = (moveEv: PointerEvent) => {
        const dx = moveEv.clientX - startX;
        const deltaPct = (dx / totalWidth) * 100;
        const nextSelfRaw = isLast ? startShares[figIdx] - deltaPct : startShares[figIdx] + deltaPct;
        const nextSelf = Math.round(
          Math.max(minShare, Math.min(pairShareSum - minShare, nextSelfRaw))
        );
        const nextNeighbor = Math.max(minShare, Math.round(pairShareSum - nextSelf));

        rowFigs.forEach((f, idx) => {
          const share =
            idx === figIdx
              ? nextSelf
              : idx === neighborIdx
                ? nextNeighbor
                : Math.max(minShare, Math.round(startShares[idx]));
          f.setAttribute('data-size', 'custom');
          f.setAttribute('data-pct', String(share));
          f.removeAttribute('data-width');
          f.style.flex = `${share} 1 0`;
        });
        setResizingLabel(`${nextSelf}%`);
        setSelectedMeta(readFigureMeta(fig));
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setResizingLabel(null);
        handleEditorInput();
        setSelectedMeta(readFigureMeta(fig));
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return;
    }

    const startWidth = fig.getBoundingClientRect().width;
    const align = (fig.getAttribute('data-align') || 'right') as ImageAlignMode;
    setResizingLabel(`${Math.round((startWidth / editorWidth) * 100)}%`);

    const onMove = (moveEv: PointerEvent) => {
      const rawDelta =
        align === 'right'
          ? startX - moveEv.clientX
          : align === 'center'
            ? (moveEv.clientX - startX) * 2
            : moveEv.clientX - startX;
      const maxAllowedPx = align === 'center' ? editorWidth : Math.round(editorWidth * 0.85);
      const nextWidth = Math.round(
        Math.min(maxAllowedPx, Math.max(Math.round(editorWidth * 0.15), startWidth + rawDelta))
      );
      const nextPct = Math.max(15, Math.min(100, Math.round((nextWidth / editorWidth) * 100)));
      fig.setAttribute('data-size', 'custom');
      fig.setAttribute('data-pct', String(nextPct));
      fig.removeAttribute('data-width');
      fig.style.width = `${nextPct}%`;
      fig.style.maxWidth = `${nextPct}%`;
      setResizingLabel(`${nextPct}%`);
      setSelectedMeta(readFigureMeta(fig));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setResizingLabel(null);
      handleEditorInput();
      setSelectedMeta(readFigureMeta(fig));
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Interactive outer-edge drag-to-resize handle for an entire 2/3/4-image row (25% - 100%)
  const handleRowResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const fig = activeFigureEl;
    const rowEl = fig?.parentElement?.classList.contains('ink-image-row')
      ? fig.parentElement
      : null;
    if (!fig || !rowEl || !editorRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    selectFigure(fig);

    const startX = e.clientX;
    const startWidth = rowEl.getBoundingClientRect().width;
    const editorWidth = Math.max(240, editorRef.current.clientWidth);
    const rowAlign = (rowEl.getAttribute('data-align') || 'center') as ImageAlignMode;
    const startPct = Math.max(25, Math.min(100, Math.round((startWidth / editorWidth) * 100)));
    setResizingLabel(`Row ${startPct}%`);

    const onMove = (moveEv: PointerEvent) => {
      const rawDelta =
        rowAlign === 'right'
          ? startX - moveEv.clientX
          : rowAlign === 'center'
            ? (moveEv.clientX - startX) * 2
            : moveEv.clientX - startX;
      const maxPct = rowAlign === 'center' ? 100 : 85;
      const nextWidthPx = startWidth + rawDelta;
      const nextPct = Math.max(25, Math.min(maxPct, Math.round((nextWidthPx / editorWidth) * 100)));
      rowEl.setAttribute('data-size', 'custom');
      rowEl.setAttribute('data-pct', String(nextPct));
      rowEl.style.width = `${nextPct}%`;
      rowEl.style.maxWidth = `${nextPct}%`;
      setResizingLabel(`Row ${nextPct}%`);
      setSelectedMeta(readFigureMeta(fig));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setResizingLabel(null);
      handleEditorInput();
      setSelectedMeta(readFigureMeta(fig));
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)] min-w-0">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          const besideTarget = besideTargetFigureRef.current;
          besideTargetFigureRef.current = null;
          setIsAddingBesideMode(false);
          setShowImagePicker(false);
          if (files.length > 0) {
            if (besideTarget && besideTarget.isConnected) {
              void processAndInsertFiles(files, { besideTarget, besidePosition: 'after' });
            } else {
              void processAndInsertFiles(files);
            }
          }
        }}
      />
      <input
        ref={mediaFileInputRef}
        type="file"
        accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.webm,.mp4,.mov,.m4v"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          const anchor = pendingMediaAnchorRef.current ?? savedAnchorRef.current;
          setShowMediaPicker(false);
          if (files.length > 0) {
            void processAndInsertFiles(files, { insertionAnchor: anchor });
          } else {
            pendingMediaAnchorRef.current = null;
          }
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          const targetFig = replaceTargetFigureRef.current;
          replaceTargetFigureRef.current = null;
          if (files.length > 0 && targetFig) {
            void processAndInsertFiles([files[0]], { replaceTarget: targetFig });
          }
        }}
      />
      <input
        ref={replaceMediaInputRef}
        type="file"
        accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.webm,.mp4,.mov,.m4v"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          const targetMedia = replaceTargetMediaRef.current;
          replaceTargetMediaRef.current = null;
          if (files.length > 0 && targetMedia) {
            void processAndInsertFiles([files[0]], { replaceMediaTarget: targetMedia });
          }
        }}
      />

      {/* Editor Top Utility Bar */}
      <div className="no-print px-4 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {paneLabel && (
            <span className="text-[11px] font-medium text-[var(--accent-text)] shrink-0">
              {paneLabel}
            </span>
          )}

          {isSplitMode && (
            <select
              value={doc.id}
              onChange={(e) => onSelectDocument(e.target.value)}
              className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-md px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none max-w-[200px] truncate"
            >
              {allDocuments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title || 'Untitled'}
                </option>
              ))}
            </select>
          )}

          <select
            value={doc.collection}
            onChange={(e) =>
              onUpdateDocument(doc.id, { collection: e.target.value as CollectionType })
            }
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] outline-none"
          >
            <option value="stories">Stories</option>
            <option value="poetry">Poetry</option>
            <option value="ideas">Ideas</option>
            <option value="journal">Journal</option>
          </select>

          <select
            value={doc.folderId || ''}
            onChange={(e) => onUpdateDocument(doc.id, { folderId: e.target.value || null })}
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] outline-none max-w-[150px]"
          >
            <option value="">No Folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          {stories.length > 0 && (
            <select
              value={doc.storyProjectId || ''}
              onChange={(e) =>
                onUpdateDocument(doc.id, { storyProjectId: e.target.value || undefined })
              }
              className="hidden xl:block bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] outline-none max-w-[160px]"
            >
              <option value="">Standalone Note</option>
              {stories.map((s) => (
                <option key={s.id} value={s.id}>
                  Story: {s.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-muted)] mr-1.5 font-mono-tabular">
            {saveState === 'saving' ? 'Saving...' : 'Saved'}
          </span>

          <button
            type="button"
            onClick={() => onUpdateDocument(doc.id, { isPinned: !doc.isPinned })}
            title="Pin to top"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              doc.isPinned
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onUpdateDocument(doc.id, { isFavorite: !doc.isFavorite })}
            title="Favorite"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              doc.isFavorite
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
          </button>

          {onToggleSplit && (
            <button
              type="button"
              onClick={onToggleSplit}
              title={isSplitMode ? 'Single Pane' : 'Split Pane Editor'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isSplitMode
                  ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleFocusMode && (
            <button
              type="button"
              onClick={onToggleFocusMode}
              title={isFocusMode ? 'Exit Focus Mode' : 'Focus Mode'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                isFocusMode
                  ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isFocusMode ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-xs text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Export</span>
            </button>
            {showExportMenu && (
              <div
                className="absolute right-0 mt-1.5 w-44 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl py-1 z-30"
                onMouseLeave={() => setShowExportMenu(false)}
              >
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsDocx(doc);
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Word (.docx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsMarkdown(doc);
                    setShowExportMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Markdown (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const latestDoc =
                      pendingPatchRef.current?.docId === doc.id
                        ? { ...doc, ...pendingPatchRef.current.patch }
                        : doc;
                    flushPendingSave();
                    setShowExportMenu(false);
                    void exportDocumentAsHtml(latestDoc, attachments).catch((err) => {
                      setImageError(
                        err instanceof Error
                          ? err.message
                          : 'Failed to export HTML document.'
                      );
                    });
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Web Page (.html)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const latestDoc =
                      pendingPatchRef.current?.docId === doc.id
                        ? { ...doc, ...pendingPatchRef.current.patch }
                        : doc;
                    flushPendingSave();
                    setShowExportMenu(false);
                    onPrintDocument(latestDoc);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Print / Save PDF</span>
                </button>
              </div>
            )}
          </div>

          {onClosePane && (
            <button
              type="button"
              onClick={onClosePane}
              title="Close Pane"
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Rich Formatting Ribbon */}
      <div className="no-print px-4 py-1.5 bg-[var(--bg-toolbar)] border-b border-[var(--border-hairline)] flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('undo')}
          title="Undo (Ctrl+Z)"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('redo')}
          title="Redo (Ctrl+Shift+Z)"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('bold')}
          title="Bold"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('italic')}
          title="Italic"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execFormat('underline')}
          title="Underline"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        {/* Smart Text Highlighter Split Button + Palette Popover */}
        <div className="relative inline-flex items-center" data-highlight-toolbar="true">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelectionRange();
            }}
            onClick={handleQuickToggleHighlight}
            title={`Highlight with ${lastHighlightChoice.name || lastHighlightChoice.hex} (Ctrl+Shift+H)`}
            className="p-1.5 rounded-l text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer flex flex-col items-center justify-center"
          >
            <Highlighter className="w-3.5 h-3.5" />
            <span
              className="w-3.5 h-[2.5px] rounded-full mt-[1px]"
              style={{ backgroundColor: lastHighlightChoice.hex }}
            />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelectionRange();
            }}
            onClick={() => {
              setShowImagePicker(false);
              setShowMediaPicker(false);
              setShowWikiPicker(false);
              setShowFloatingPalette(false);
              setShowToolbarHighlightPicker((prev) => !prev);
            }}
            title="Highlight Color Palette"
            aria-label="Open highlight color palette"
            className={`px-0.5 py-2 rounded-r transition-colors cursor-pointer ${
              showToolbarHighlightPicker
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)]'
            }`}
          >
            <ChevronDown className="w-2.5 h-2.5" />
          </button>

          {showToolbarHighlightPicker && (() => {
            const liveRange = getLiveOrSavedEditorRange();
            const ctx = getSelectionHighlightContext(editorRef.current, liveRange);
            return (
              <div className="absolute left-0 top-full mt-1.5 z-50">
                <HighlightPalettePopover
                  activeColor={ctx.activeColor}
                  lastUsedChoice={lastHighlightChoice}
                  recentChoices={recentHighlightChoices}
                  canRemove={ctx.insideHighlight}
                  onSelectColor={(choice) => handleApplyHighlight(choice)}
                  onRemoveHighlight={handleRemoveHighlight}
                  onClose={() => setShowToolbarHighlightPicker(false)}
                />
              </div>
            );
          })()}
        </div>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'H1')}
          title="Heading 1"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Heading1 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'H2')}
          title="Heading 2"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Heading2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'H3')}
          title="Heading 3"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Heading3 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('formatBlock', 'BLOCKQUOTE')}
          title="Blockquote"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <Quote className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('insertUnorderedList')}
          title="Bullet List"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('insertOrderedList')}
          title="Numbered List"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        <button
          type="button"
          onClick={() => execFormat('justifyLeft')}
          title="Align Left"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('justifyCenter')}
          title="Align Center"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => execFormat('justifyRight')}
          title="Align Right"
          className="p-1.5 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

        {/* Inline Image Insertion */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelectionRange();
            }}
            onClick={() => {
              setShowWikiPicker(false);
              setShowMediaPicker(false);
              besideTargetFigureRef.current = null;
              setIsAddingBesideMode(false);
              setShowImagePicker((prev) => !prev);
            }}
            title="Insert inline reference image (or drag & drop / paste)"
            className={`px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              showImagePicker
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)] font-medium'
                : 'text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)]'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Image</span>
          </button>

          {showImagePicker && (
            <div className="absolute left-0 mt-1.5 w-72 sm:w-80 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-2xl p-3 z-40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-heading)] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>
                    {isAddingBesideMode ? 'Add Photo Side-by-Side' : 'Insert Inline Image'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    besideTargetFigureRef.current = null;
                    setIsAddingBesideMode(false);
                    setShowImagePicker(false);
                  }}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Close image picker"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {isAddingBesideMode && (
                <div className="px-2.5 py-1.5 rounded-md bg-[var(--accent-soft)] text-[11px] text-[var(--accent-text)] flex items-center justify-between">
                  <span>Inserting horizontally beside selected photo</span>
                  <button
                    type="button"
                    onClick={() => {
                      besideTargetFigureRef.current = null;
                      setIsAddingBesideMode(false);
                    }}
                    className="underline ml-2 cursor-pointer"
                  >
                    Normal
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Choose 1–4+ Photos from Device</span>
              </button>

              <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Select or drop 2, 3, or 4 images together to arrange them side-by-side in a row.
              </div>

              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                  <span>Reuse from Vault ({reusableVaultImages.length})</span>
                  {reusableVaultImages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsVaultMultiSelect((prev) => !prev);
                        setSelectedVaultAttIds([]);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                        isVaultMultiSelect
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isVaultMultiSelect ? 'Multi-select On' : 'Select 2–4'}
                    </button>
                  )}
                </div>
                {reusableVaultImages.length === 0 ? (
                  <div className="py-4 px-3 rounded-lg bg-[var(--bg-inset)] border border-dashed border-[var(--border-subtle)] text-center text-[11px] text-[var(--text-muted)]">
                    No vault images yet — uploaded references appear here for instant reuse.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-4 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                      {reusableVaultImages.map((att) => {
                        const { thumbUrl } = getCachedAttachmentUrls(att);
                        const orderIdx = selectedVaultAttIds.indexOf(att.id);
                        const isPicked = orderIdx >= 0;
                        return (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() => void handleReuseVaultAttachment(att)}
                            title={isVaultMultiSelect ? `Toggle "${att.name}"` : `Insert "${att.name}"`}
                            className={`group relative aspect-square rounded-md overflow-hidden border bg-[var(--bg-inset)] cursor-pointer transition-all ${
                              isPicked
                                ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]'
                                : 'border-[var(--border-hairline)] hover:border-[var(--accent)]'
                            }`}
                          >
                            <img
                              src={thumbUrl}
                              alt={att.name}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                            {isVaultMultiSelect && isPicked && (
                              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-bold flex items-center justify-center shadow">
                                {orderIdx + 1}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {isVaultMultiSelect && selectedVaultAttIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleInsertSelectedVaultImages()}
                        className="w-full py-2 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer transition-colors"
                      >
                        {isAddingBesideMode
                          ? `Add ${selectedVaultAttIds.length} Beside`
                          : selectedVaultAttIds.length >= 2
                            ? `Insert ${selectedVaultAttIds.length} Side-by-Side`
                            : 'Insert Selected Image'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sound & Video Recording / Upload */}
        <div className="relative" data-media-picker="true">
          <button
            type="button"
            onPointerDown={() => {
              saveSelectionRange();
              pendingMediaAnchorRef.current =
                captureCaretAnchor(editorRef.current, doc.id, savedRangeRef.current) ??
                savedAnchorRef.current;
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelectionRange();
              pendingMediaAnchorRef.current =
                captureCaretAnchor(editorRef.current, doc.id, savedRangeRef.current) ??
                savedAnchorRef.current;
            }}
            onClick={() => {
              setShowImagePicker(false);
              setShowWikiPicker(false);
              setShowToolbarHighlightPicker(false);
              setRenamingVaultMediaId(null);
              setShowMediaPicker((prev) => !prev);
            }}
            title="Record sound/video or upload audio & video files"
            className={`px-2 py-1 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              showMediaPicker
                ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)] font-medium'
                : 'text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)]'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Media</span>
          </button>

          {showMediaPicker && (
            <div className="absolute left-0 mt-1.5 w-72 sm:w-80 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-2xl p-3 z-40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-heading)] flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Sound & Video Recording</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowMediaPicker(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Close media picker"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    pendingMediaAnchorRef.current =
                      pendingMediaAnchorRef.current ??
                      captureCaretAnchor(editorRef.current, doc.id, savedRangeRef.current) ??
                      savedAnchorRef.current;
                    setShowMediaPicker(false);
                    setRecorderModalMode('audio');
                  }}
                  className="py-2.5 px-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Record Sound</span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    pendingMediaAnchorRef.current =
                      pendingMediaAnchorRef.current ??
                      captureCaretAnchor(editorRef.current, doc.id, savedRangeRef.current) ??
                      savedAnchorRef.current;
                    setShowMediaPicker(false);
                    setRecorderModalMode('video');
                  }}
                  className="py-2.5 px-2.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] border border-[var(--border-strong)] text-[var(--text-heading)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <VideoIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Record Video</span>
                </button>
              </div>

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  pendingMediaAnchorRef.current =
                    pendingMediaAnchorRef.current ??
                    captureCaretAnchor(editorRef.current, doc.id, savedRangeRef.current) ??
                    savedAnchorRef.current;
                  mediaFileInputRef.current?.click();
                }}
                className="w-full py-2 px-3 rounded-lg bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Upload Audio or Video File</span>
              </button>

              <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Supports MP3, WAV, M4A, OGG, WebM, MP4, MOV (up to 200 MB), or drag & drop straight into your note.
              </div>

              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Reuse Recordings ({reusableVaultMedia.length})
                </div>
                {reusableVaultMedia.length === 0 ? (
                  <div className="py-3.5 px-3 rounded-lg bg-[var(--bg-inset)] border border-dashed border-[var(--border-subtle)] text-center text-[11px] text-[var(--text-muted)]">
                    No sound or video recordings yet.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                    {reusableVaultMedia.map((att) => {
                      const isVid = getAttachmentMediaKind(att) === 'video';
                      const { thumbUrl } = getCachedAttachmentUrls(att);
                      const isEditingRow = renamingVaultMediaId === att.id;
                      return (
                        <div
                          key={att.id}
                          className="w-full flex items-center gap-1.5 p-1.5 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--accent)] bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] transition-colors"
                        >
                          {isEditingRow ? (
                            <div className="flex-1 min-w-0 flex items-center gap-1.5">
                              <input
                                type="text"
                                autoFocus
                                value={vaultMediaNameDraft}
                                maxLength={200}
                                onChange={(e) => setVaultMediaNameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const next = vaultMediaNameDraft.trim();
                                    if (next) {
                                      applyMediaTitleUpdate(att.id, next);
                                    }
                                    setRenamingVaultMediaId(null);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setRenamingVaultMediaId(null);
                                  }
                                }}
                                placeholder="Recording name..."
                                className="flex-1 min-w-0 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const next = vaultMediaNameDraft.trim();
                                  if (next) {
                                    applyMediaTitleUpdate(att.id, next);
                                  }
                                  setRenamingVaultMediaId(null);
                                }}
                                title="Save Name"
                                className="p-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer shrink-0"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingVaultMediaId(null)}
                                title="Cancel"
                                className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleReuseVaultAttachment(att)}
                                title={`Insert "${att.name}"`}
                                className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                              >
                                {isVid && thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={att.name}
                                    className="w-10 h-8 rounded object-cover shrink-0 bg-black"
                                  />
                                ) : (
                                  <div className="w-10 h-8 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                                    <Music className="w-4 h-4" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                                    {att.name}
                                  </div>
                                  <div className="text-[10px] text-[var(--text-muted)] font-mono-tabular">
                                    {isVid ? 'Video' : 'Sound'}
                                    {att.durationSeconds !== undefined
                                      ? ` · ${formatMediaDuration(att.durationSeconds)}`
                                      : ''}
                                    {` · ${formatFileSizeShort(att.sizeBytes)}`}
                                    {typeof driveUploadProgress[att.id] === 'number' ? (
                                      <span className="text-[var(--accent-text)]">
                                        {` · Uploading ${driveUploadProgress[att.id]}%`}
                                      </span>
                                    ) : isDriveBackedAttachment(att) ? (
                                      <span className="text-[var(--accent-text)]">
                                        {' · Cloud Safe · Drive'}
                                      </span>
                                    ) : isCloudSyncableAttachment(att) ? (
                                      <span className="text-[var(--accent-text)]">
                                        {' · Cloud Safe'}
                                      </span>
                                    ) : att.driveStatus === 'quota_full' ? (
                                      <span className="text-amber-500">
                                        {' · Device Only · Drive Full'}
                                      </span>
                                    ) : (
                                      <span className="text-amber-500">{' · Device Only'}</span>
                                    )}
                                  </div>
                                </div>
                              </button>
                              {!isCloudSyncableAttachment(att) &&
                                !isDriveBackedAttachment(att) &&
                                typeof driveUploadProgress[att.id] !== 'number' &&
                                onUploadAttachmentToDrive && (
                                  <button
                                    type="button"
                                    onClick={() => void onUploadAttachmentToDrive(att.id)}
                                    title={
                                      att.driveStatus === 'quota_full'
                                        ? 'Retry Google Drive upload'
                                        : 'Upload to Google Drive'
                                    }
                                    className="p-1.5 rounded text-amber-500 hover:bg-[var(--bg-surface)] transition-colors cursor-pointer shrink-0"
                                  >
                                    <CloudUpload className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingVaultMediaId(att.id);
                                  setVaultMediaNameDraft(att.name);
                                }}
                                title="Rename Recording"
                                className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer shrink-0"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Wiki Link Insertion */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowImagePicker(false);
              setShowMediaPicker(false);
              setShowWikiPicker(!showWikiPicker);
            }}
            className="px-2 py-1 rounded text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover-subtle)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Link Note</span>
          </button>
          {showWikiPicker && (
            <div className="absolute left-0 mt-1 w-64 max-h-60 overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl py-1 z-30">
              <div className="px-3 py-1.5 text-[11px] text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
                Insert [[Wiki Link]]
              </div>
              {allDocuments.filter((d) => d.id !== doc.id).length === 0 ? (
                <div className="px-3 py-2 text-xs text-[var(--text-muted)]">No other notes yet.</div>
              ) : (
                allDocuments
                  .filter((d) => d.id !== doc.id)
                  .map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => insertWikiLink(d.title || 'Untitled')}
                      className="w-full px-3 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] truncate cursor-pointer"
                    >
                      {d.title || 'Untitled'}
                    </button>
                  ))
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowFindReplace(!showFindReplace)}
          title="Find & Replace"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            showFindReplace
              ? 'text-[var(--accent-text)] bg-[var(--bg-elevated)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
        </button>

        <div className="ml-auto flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({
                editorFont: preferences.editorFont === 'sans' ? 'serif' : 'sans',
              })
            }
            className="px-2 py-0.5 rounded border border-[var(--border-hairline)] hover:border-[var(--accent)] cursor-pointer"
          >
            {preferences.editorFont === 'serif' ? 'Serif' : 'Sans + বাংলা'}
          </button>
          <select
            value={preferences.fontSize}
            onChange={(e) => onUpdatePreferences({ fontSize: Number(e.target.value) })}
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] outline-none"
            title="Font size"
          >
            {[15, 16, 17, 18, 20, 22].map((sz) => (
              <option key={sz} value={sz}>
                {sz}px
              </option>
            ))}
          </select>
          <select
            value={preferences.lineHeight}
            onChange={(e) => onUpdatePreferences({ lineHeight: Number(e.target.value) })}
            className="bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] outline-none"
            title="Line spacing"
          >
            <option value={1.5}>1.5x</option>
            <option value={1.75}>1.75x</option>
            <option value={2.0}>2.0x</option>
          </select>
        </div>
      </div>

      {/* Find & Replace Bar */}
      {showFindReplace && (
        <div className="no-print px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            placeholder="Find text..."
            className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-3 py-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Replace className="w-3 h-3" />
            <span>Replace All</span>
          </button>
          <button
            type="button"
            onClick={() => setShowFindReplace(false)}
            className="ml-auto text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Upload Progress / Image Error Feedback Banner */}
      {(uploadStatus || imageError) && (
        <div className="no-print px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs">
          {uploadStatus ? (
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <span className="text-[var(--text-primary)] truncate">{uploadStatus.label}</span>
              <div className="w-36 h-1.5 rounded-full bg-[var(--bg-inset)] overflow-hidden shrink-0">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-150"
                  style={{ width: `${uploadStatus.progress}%` }}
                />
              </div>
              <span className="text-[11px] font-mono-tabular text-[var(--accent-text)]">
                {uploadStatus.progress}%
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 w-full text-red-400">
              <span>{imageError}</span>
              <button
                type="button"
                onClick={() => setImageError(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Dismiss image error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Manuscript Scroll Area */}
      <div
        ref={scrollAreaRef}
        onDragOver={handleEditorDragOver}
        onDragLeave={handleEditorDragLeave}
        onDrop={handleEditorDrop}
        className="relative flex-1 overflow-y-auto px-6 sm:px-10 lg:px-14 py-8"
      >
        <div
          ref={canvasContainerRef}
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={handleCanvasMouseLeave}
          className={`relative max-w-3xl mx-auto space-y-6 rounded-xl transition-all ${
            isDraggingOver
              ? 'ring-2 ring-dashed ring-[var(--accent)] bg-[var(--accent-soft)]/30 p-3 -m-3'
              : ''
          }`}
        >
          {isDraggingOver && (
            <div className="no-print sticky top-2 z-30 mx-auto w-fit px-4 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold shadow-lg pointer-events-none flex items-center gap-2">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Drop image, audio, or video file(s) to insert</span>
            </div>
          )}

          <div className="space-y-2">
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="Manuscript Title..."
              className="w-full bg-transparent font-editorial text-3xl sm:text-4xl font-semibold text-[var(--text-heading)] placeholder:text-[var(--text-placeholder)] outline-none"
            />
            <input
              type="text"
              value={subtitle}
              onChange={(e) => handleSubtitleChange(e.target.value)}
              placeholder="Subtitle, chapter note, or premise..."
              className="w-full bg-transparent text-sm text-[var(--text-secondary)] placeholder:text-[var(--text-placeholder)] outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              {doc.tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 text-[var(--accent-text)]">
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                    aria-label={`Remove tag ${tag}`}
                  >
                    ×
                  </button>
                </span>
              ))}
              <form onSubmit={addTag} className="inline-flex items-center">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="+ add tag"
                  className="bg-transparent text-xs text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] outline-none w-24 focus:w-32 transition-all"
                />
              </form>
            </div>

            <button
              type="button"
              onClick={() => setShowProperties(!showProperties)}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Properties ({doc.properties.length})</span>
              {showProperties ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {showProperties && (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Manuscript Properties
                </span>
                <button
                  type="button"
                  onClick={addProperty}
                  className="text-xs text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add property</span>
                </button>
              </div>
              {doc.properties.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)]">
                  No properties defined yet (e.g., Status, POV, Setting, Target).
                </div>
              ) : (
                <div className="space-y-2">
                  {doc.properties.map((prop, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={prop.key}
                        onChange={(e) => updateProperty(idx, 'key', e.target.value)}
                        className="col-span-4 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-2.5 py-1.5 text-xs text-[var(--text-secondary)] outline-none focus:border-[var(--accent)]"
                      />
                      <input
                        type="text"
                        value={prop.value}
                        onChange={(e) => updateProperty(idx, 'value', e.target.value)}
                        placeholder="Value..."
                        className="col-span-7 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => removeProperty(idx)}
                        className="col-span-1 p-1 text-[var(--text-muted)] hover:text-red-500 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Prose + Inline Image Editable Surface */}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={() => handleEditorInput()}
            onKeyDown={handleEditorKeyDown}
            onKeyUp={handleEditorKeyUp}
            onPointerDown={() => {
              isPointerSelectingRef.current = true;
              setFloatingHighlightPos(null);
              setShowFloatingPalette(false);
            }}
            onPointerUp={() => {
              saveSelectionRange();
            }}
            onTouchEnd={() => {
              window.requestAnimationFrame(() => saveSelectionRange());
            }}
            onMouseUp={() => {
              isPointerSelectingRef.current = false;
              saveSelectionRange();
              window.requestAnimationFrame(() => refreshHighlightContext());
            }}
            onFocus={saveSelectionRange}
            onBlur={saveSelectionRange}
            onPaste={handleEditorPaste}
            onClick={(e) => {
              handleEditorClick(e);
              window.requestAnimationFrame(() => refreshHighlightContext());
            }}
            onDoubleClick={handleEditorDoubleClick}
            data-placeholder="Type # for heading, > for quote, drop/paste images, or begin writing in English or বাংলা..."
            style={{
              fontSize: `${preferences.fontSize}px`,
              lineHeight: preferences.lineHeight,
              fontFamily:
                preferences.editorFont === 'serif'
                  ? "'Cormorant Garamond', 'Noto Sans Bengali', Georgia, serif"
                  : "'Plus Jakarta Sans', 'Noto Sans Bengali', sans-serif",
            }}
            className="ink-editor-content min-h-[420px] text-[var(--text-primary)] pb-12 empty:before:content-[attr(data-placeholder)] empty:before:text-[var(--text-placeholder)]"
          />

          {/* Compact Contextual Selection Highlighter Bar */}
          {!activeMeta && floatingHighlightPos && floatingHighlightCtx && (() => {
            const quickChoices: HighlightChoice[] = [];
            const seenHex = new Set<string>();
            for (const c of [lastHighlightChoice, ...recentHighlightChoices]) {
              const h = normalizeHexColor(c.hex);
              if (h && !seenHex.has(h)) {
                seenHex.add(h);
                quickChoices.push(c);
              }
              if (quickChoices.length >= 5) break;
            }
            for (const p of HIGHLIGHT_PRESETS) {
              if (quickChoices.length >= 5) break;
              if (!seenHex.has(p.hex.toUpperCase())) {
                seenHex.add(p.hex.toUpperCase());
                quickChoices.push({ hex: p.hex, presetId: p.id, name: p.name });
              }
            }

            return (
              <div
                data-highlight-toolbar="true"
                style={{
                  top: floatingHighlightPos.placeBelow
                    ? `${floatingHighlightPos.bottom + 8}px`
                    : `${floatingHighlightPos.top - 8}px`,
                  left: `${floatingHighlightPos.left}px`,
                  transform: floatingHighlightPos.placeBelow ? 'none' : 'translateY(-100%)',
                }}
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).tagName !== 'INPUT') {
                    e.preventDefault();
                  }
                }}
                className="no-print absolute z-40 flex flex-col gap-1.5"
              >
                <div className="flex items-center gap-1 px-1.5 py-1 rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl">
                  <button
                    type="button"
                    onClick={handleQuickToggleHighlight}
                    title={`Highlight (${lastHighlightChoice.name || lastHighlightChoice.hex})`}
                    className="p-1.5 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer flex flex-col items-center justify-center"
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                    <span
                      className="w-3.5 h-[2.5px] rounded-full mt-[1px]"
                      style={{ backgroundColor: lastHighlightChoice.hex }}
                    />
                  </button>

                  <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                  <div className="flex items-center gap-1 px-0.5">
                    {quickChoices.map((choice) => {
                      const isCurrent =
                        normalizeHexColor(floatingHighlightCtx.activeColor) ===
                        normalizeHexColor(choice.hex);
                      return (
                        <button
                          key={`quick-${choice.hex}`}
                          type="button"
                          onClick={() => handleApplyHighlight(choice)}
                          title={choice.name || choice.hex}
                          aria-label={`Highlight ${choice.name || choice.hex}`}
                          style={{ backgroundColor: choice.hex }}
                          className={`w-5 h-5 rounded-md border transition-transform hover:scale-110 cursor-pointer ${
                            isCurrent
                              ? 'border-[var(--text-heading)] ring-2 ring-[var(--accent)]'
                              : 'border-black/15 dark:border-white/20'
                          }`}
                        />
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowToolbarHighlightPicker(false);
                      setShowFloatingPalette((prev) => !prev);
                    }}
                    title="All highlight colors & custom picker"
                    aria-label="More highlight colors"
                    className={`p-1 rounded-lg transition-colors cursor-pointer ${
                      showFloatingPalette
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>

                  {floatingHighlightCtx.insideHighlight && (
                    <>
                      <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />
                      <button
                        type="button"
                        onClick={handleRemoveHighlight}
                        title="Remove highlight (keeps text)"
                        aria-label="Remove highlight"
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {showFloatingPalette && (
                  <HighlightPalettePopover
                    activeColor={floatingHighlightCtx.activeColor}
                    lastUsedChoice={lastHighlightChoice}
                    recentChoices={recentHighlightChoices}
                    canRemove={floatingHighlightCtx.insideHighlight}
                    onSelectColor={(choice) => handleApplyHighlight(choice)}
                    onRemoveHighlight={handleRemoveHighlight}
                  />
                )}
              </div>
            );
          })()}

          {/* Contextual Image Toolbar & Interactive Resize Handles (Rendered ONLY on Hover/Select) */}
          {activeMeta && activeFigureEl && (() => {
            const containerWidth = canvasContainerRef.current?.clientWidth || 720;
            const toolbarLeft = Math.max(
              0,
              Math.min(containerWidth - Math.min(containerWidth, 540), activeMeta.rect.left)
            );
            const placeBelow = activeMeta.rect.top < 110;
            const isSelected = selectedFigureRef.current === activeFigureEl;
            const hideToolbarForTopCaption = isSelected && isEditingCaption && placeBelow;

            return (
              <>
                {!hideToolbarForTopCaption && (
                <div
                  data-image-toolbar="true"
                  style={{
                    top: placeBelow
                      ? `${activeMeta.rect.bottom + 8}px`
                      : `${activeMeta.rect.top - 8}px`,
                    left: `${toolbarLeft}px`,
                    transform: placeBelow ? 'none' : 'translateY(-100%)',
                    maxWidth: `${containerWidth}px`,
                  }}
                  onMouseDown={(e) => {
                    if ((e.target as HTMLElement).tagName !== 'INPUT') {
                      e.preventDefault();
                    }
                  }}
                  className="no-print absolute z-30 flex flex-col gap-1.5 px-2 py-1.5 rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl text-[11px]"
                >
                  {/* Primary Action Row */}
                  <div className="flex items-center gap-0.5 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono-tabular font-semibold mr-0.5">
                      {activeMeta.inRow
                        ? `${activeMeta.photoPct}% · Row ${activeMeta.rowPct}%`
                        : `${activeMeta.photoPct}%`}
                    </span>

                    <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                    {/* Fit / Crop */}
                    <button
                      type="button"
                      onClick={() => handleSetImageFit('fit')}
                      title="Fit (Preserve Full Aspect)"
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        activeMeta.fit === 'fit'
                          ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Maximize className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetImageFit('crop')}
                      title="Crop (Uniform 16:10 Frame)"
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        activeMeta.fit === 'crop'
                          ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Crop className="w-3.5 h-3.5" />
                    </button>
                    {activeMeta.inRow && (
                      <button
                        type="button"
                        onClick={() => handleSetRowFitAll(activeMeta.fit === 'crop' ? 'fit' : 'crop')}
                        title="Match Crop / Fit across all photos in row"
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                      >
                        Match All
                      </button>
                    )}

                    <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                    {/* Alignment & Float Wrap */}
                    {(() => {
                      const effectiveAlign = activeMeta.inRow ? activeMeta.rowAlign : activeMeta.align;
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSetImageAlign('left')}
                            title={
                              activeMeta.inRow
                                ? 'Float Row Left (Text wraps right)'
                                : 'Float Left (Text wraps right)'
                            }
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              effectiveAlign === 'left'
                                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <AlignLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetImageAlign('center')}
                            title={
                              activeMeta.inRow
                                ? 'Center Row (No wrap)'
                                : 'Center (No wrap)'
                            }
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              effectiveAlign === 'center'
                                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <AlignCenter className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetImageAlign('right')}
                            title={
                              activeMeta.inRow
                                ? 'Float Row Right (Text wraps left)'
                                : 'Float Right (Text wraps left)'
                            }
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              effectiveAlign === 'right'
                                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <AlignRight className="w-3.5 h-3.5" />
                          </button>
                        </>
                      );
                    })()}

                    <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                    {/* Side-by-Side Row Controls */}
                    <button
                      type="button"
                      onClick={handleTriggerAddBeside}
                      title="Add 2nd, 3rd, or 4th photo side-by-side"
                      className="px-1.5 py-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] transition-colors inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <Columns2 className="w-3.5 h-3.5" />
                    </button>

                    {activeMeta.canJoinAdjacent && (
                      <button
                        type="button"
                        onClick={handleJoinWithAdjacentImage}
                        title="Join adjacent image into this side-by-side row"
                        className="px-1.5 py-1 rounded text-[var(--accent-text)] bg-[var(--bg-elevated)] hover:brightness-110 transition-colors inline-flex items-center gap-1 font-medium cursor-pointer"
                      >
                        <Columns2 className="w-3 h-3" />
                        <span>Join</span>
                      </button>
                    )}

                    {activeMeta.inRow && (
                      <>
                        <button
                          type="button"
                          disabled={activeMeta.rowIndex <= 0}
                          onClick={() => handleMoveFigureInRow(-1)}
                          title="Move photo left in row"
                          className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={activeMeta.rowIndex >= activeMeta.rowCount - 1}
                          onClick={() => handleMoveFigureInRow(1)}
                          title="Move photo right in row"
                          className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={handleUngroupRow}
                          title="Ungroup row into vertical images"
                          className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                    {/* Add / Edit Caption */}
                    <button
                      type="button"
                      onClick={() => {
                        selectFigure(activeFigureEl);
                        setIsEditingCaption((prev) => !prev);
                      }}
                      title="Add / Edit Caption"
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        isEditingCaption || activeMeta.caption
                          ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <MessageSquareText className="w-3.5 h-3.5" />
                    </button>

                    {/* Copy Image */}
                    <button
                      type="button"
                      onClick={() => void handleCopyActiveImage()}
                      title="Copy Image to Clipboard"
                      className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                    >
                      {copiedAttId === activeMeta.attId ? (
                        <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {/* Fullscreen Viewer */}
                    <button
                      type="button"
                      onClick={() => openViewerForFigure(activeFigureEl)}
                      title="Open Fullscreen Viewer"
                      className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                    >
                      <Expand className="w-3.5 h-3.5" />
                    </button>

                    {/* Replace / Re-upload Image */}
                    <button
                      type="button"
                      onClick={handleTriggerReplaceImage}
                      title={
                        attachmentMap.get(activeMeta.attId)
                          ? 'Replace Image'
                          : 'Re-upload Missing Image'
                      }
                      className={
                        attachmentMap.get(activeMeta.attId)
                          ? 'p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer'
                          : 'px-2 py-1 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer'
                      }
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {!attachmentMap.get(activeMeta.attId) && <span>Re-upload</span>}
                    </button>

                    {/* Remove Image */}
                    <button
                      type="button"
                      onClick={handleRemoveActiveImage}
                      title="Remove Image"
                      className="p-1 rounded text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Flexible Size & Row Adjustment Strip (Smooth sliders + fine steppers when selected) */}
                  {isSelected && (
                    <div className="pt-1 border-t border-[var(--border-hairline)] flex items-center gap-2 flex-wrap">
                      {activeMeta.inRow ? (
                        <>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-medium text-[var(--text-muted)]">
                              Row
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSetRowPct(activeMeta.rowPct - 5)}
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] font-bold cursor-pointer"
                              title="Decrease entire row width"
                            >
                              -
                            </button>
                            <input
                              type="range"
                              min={25}
                              max={100}
                              value={activeMeta.rowPct}
                              onChange={(e) => handleSetRowPct(Number(e.target.value))}
                              className="w-20 sm:w-24 accent-[var(--accent)] cursor-pointer"
                              aria-label="Adjust entire row width"
                            />
                            <button
                              type="button"
                              onClick={() => handleSetRowPct(activeMeta.rowPct + 5)}
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] font-bold cursor-pointer"
                              title="Increase entire row width"
                            >
                              +
                            </button>
                            <span className="w-8 text-right font-mono-tabular text-[10px] text-[var(--text-primary)]">
                              {activeMeta.rowPct}%
                            </span>
                          </div>

                          <div className="w-px h-4 bg-[var(--border-strong)]" />

                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-medium text-[var(--text-muted)]">
                              Split
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSetPhotoPct(activeMeta.photoPct - 5)}
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] font-bold cursor-pointer"
                              title="Decrease this photo's share in row"
                            >
                              -
                            </button>
                            <input
                              type="range"
                              min={12}
                              max={Math.max(20, 100 - 12 * (activeMeta.rowCount - 1))}
                              value={activeMeta.photoPct}
                              onChange={(e) => handleSetPhotoPct(Number(e.target.value))}
                              className="w-20 sm:w-24 accent-[var(--accent)] cursor-pointer"
                              aria-label="Adjust this photo share in row"
                            />
                            <button
                              type="button"
                              onClick={() => handleSetPhotoPct(activeMeta.photoPct + 5)}
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] font-bold cursor-pointer"
                              title="Increase this photo's share in row"
                            >
                              +
                            </button>
                            <span className="w-8 text-right font-mono-tabular text-[10px] text-[var(--text-primary)]">
                              {activeMeta.photoPct}%
                            </span>
                            <button
                              type="button"
                              onClick={handleEqualizeRow}
                              title="Reset all photos in row to equal width"
                              className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] hover:text-[var(--accent-text)] text-[10px] font-medium text-[var(--text-secondary)] cursor-pointer"
                            >
                              Equal
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={handleCycleRowGap}
                            title="Cycle spacing between side-by-side photos"
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] cursor-pointer"
                          >
                            Gap: {activeMeta.rowGap === 'compact' ? 'Tight' : activeMeta.rowGap === 'wide' ? 'Wide' : 'Normal'}
                          </button>

                          <button
                            type="button"
                            onClick={handleSplitRowAroundText}
                            title="Place left & right images with text flowing between them"
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Columns3 className="w-3 h-3" />
                            <span>Between</span>
                          </button>

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleMoveBlockUpDown(-1)}
                              title="Move row up above previous paragraph"
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:text-[var(--accent-text)] text-[var(--text-secondary)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveBlockUpDown(1)}
                              title="Move row down below next paragraph"
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:text-[var(--accent-text)] text-[var(--text-secondary)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-medium text-[var(--text-muted)]">
                              Size
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSetPhotoPct(activeMeta.photoPct - 5)}
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] font-bold cursor-pointer"
                              title="Decrease width"
                            >
                              -
                            </button>
                            <input
                              type="range"
                              min={15}
                              max={100}
                              value={activeMeta.photoPct}
                              onChange={(e) => handleSetPhotoPct(Number(e.target.value))}
                              className="w-24 sm:w-32 accent-[var(--accent)] cursor-pointer"
                              aria-label="Adjust image width"
                            />
                            <button
                              type="button"
                              onClick={() => handleSetPhotoPct(activeMeta.photoPct + 5)}
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] font-bold cursor-pointer"
                              title="Increase width"
                            >
                              +
                            </button>
                            <span className="w-8 text-right font-mono-tabular text-[10px] text-[var(--text-primary)]">
                              {activeMeta.photoPct}%
                            </span>
                          </div>
                          <div className="flex items-center gap-0.5">
                            {(['25', '33', '50', '75', '100'] as const).map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => handleSetImageSize(sz)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                                  activeMeta.photoPct === Number(sz) || activeMeta.size === sz
                                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                                }`}
                              >
                                {sz}%
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-0.5 ml-0.5">
                            <button
                              type="button"
                              onClick={() => handleMoveBlockUpDown(-1)}
                              title="Move image up above previous paragraph"
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:text-[var(--accent-text)] text-[var(--text-secondary)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveBlockUpDown(1)}
                              title="Move image down below next paragraph"
                              className="w-5 h-5 rounded bg-[var(--bg-elevated)] hover:text-[var(--accent-text)] text-[var(--text-secondary)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                )}

                {/* Interactive Photo-Edge / Column-Divider Resize Handle */}
                <div
                  data-image-toolbar="true"
                  onPointerDown={handleResizePointerDown}
                  title={
                    activeMeta.inRow
                      ? 'Drag divider to adjust column ratio'
                      : 'Drag to resize image'
                  }
                  style={{
                    top: `${activeMeta.rect.top + Math.max(12, activeMeta.rect.height / 2 - 22)}px`,
                    left: `${
                      activeMeta.inRow
                        ? activeMeta.rowIndex === activeMeta.rowCount - 1
                          ? activeMeta.rect.left - 7
                          : activeMeta.rect.left + activeMeta.rect.width - 7
                        : activeMeta.align === 'right'
                          ? activeMeta.rect.left - 7
                          : activeMeta.rect.left + activeMeta.rect.width - 7
                    }px`,
                  }}
                  className="no-print touch-none absolute z-30 w-3.5 h-11 rounded-full bg-[var(--accent)] border-2 border-[var(--bg-surface)] shadow-md cursor-ew-resize flex items-center justify-center hover:scale-110 transition-transform"
                />

                {/* Interactive Row Outer-Edge Resize Handle (when inside 2/3/4-image row) */}
                {activeMeta.inRow && activeMeta.rowRect && (
                  <div
                    data-image-toolbar="true"
                    onPointerDown={handleRowResizePointerDown}
                    title="Drag outer edge to resize whole row width"
                    style={{
                      top: `${
                        activeMeta.rowRect.top +
                        Math.max(12, activeMeta.rowRect.height / 2 - 24)
                      }px`,
                      left: `${
                        activeMeta.rowAlign === 'right'
                          ? activeMeta.rowRect.left - 8
                          : activeMeta.rowRect.left + activeMeta.rowRect.width - 8
                      }px`,
                    }}
                    className="no-print touch-none absolute z-30 w-4 h-12 rounded-full bg-[var(--text-heading)] border-2 border-[var(--accent)] shadow-md cursor-ew-resize flex items-center justify-center hover:scale-110 transition-transform"
                  />
                )}

                {resizingLabel && (
                  <div
                    style={{
                      top: `${activeMeta.rect.top + 8}px`,
                      left: `${
                        activeMeta.align === 'right'
                          ? activeMeta.rect.left + 10
                          : activeMeta.rect.left + Math.max(8, activeMeta.rect.width - 72)
                      }px`,
                    }}
                    className="no-print absolute z-30 px-2 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono-tabular pointer-events-none"
                  >
                    {resizingLabel}
                  </div>
                )}
              </>
            );
          })()}

          {/* One-Tap Interactive Recovery / Reconnect Drive Overlays on Recordings */}
          {missingMediaOverlays.map((item) => {
            const barHeight = 52;
            const topPos = Math.max(item.rect.top + 34, item.rect.bottom - barHeight - 2);
            const isDriveReconnect = item.status === 'drive_auth_needed' && Boolean(onConnectDrive);
            return (
              <div
                key={`missing-${item.attId}-${Math.round(item.rect.top)}`}
                data-image-toolbar="true"
                style={{
                  top: `${topPos}px`,
                  left: `${item.rect.left + 8}px`,
                  width: `${Math.max(160, item.rect.width - 16)}px`,
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="no-print absolute z-20 min-h-[46px] px-3 py-2 rounded-lg bg-[var(--bg-elevated)]/95 border border-[var(--border-subtle)] flex items-center justify-between gap-2.5 text-[11px]"
              >
                <span className="text-[var(--text-secondary)] leading-snug line-clamp-2 min-w-0">
                  {item.message}
                </span>
                {isDriveReconnect ? (
                  <button
                    type="button"
                    onClick={() => void Promise.resolve(onConnectDrive?.()).catch(() => {})}
                    className="px-2.5 py-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <Cloud className="w-3 h-3" />
                    <span>Reconnect Drive</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const fig = editorRef.current?.querySelector<HTMLElement>(
                        `figure.ink-media-block[data-att-id="${item.attId}"]`
                      );
                      if (fig) {
                        selectMediaBlock(fig);
                        replaceTargetMediaRef.current = fig;
                        replaceMediaInputRef.current?.click();
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Re-upload</span>
                  </button>
                )}
              </div>
            );
          })}

          {/* Contextual Audio / Video Block Toolbar */}
          {selectedMediaMeta && selectedMediaRef.current?.isConnected && (() => {
            const containerWidth = canvasContainerRef.current?.clientWidth || 720;
            const toolbarLeft = Math.max(
              0,
              Math.min(containerWidth - Math.min(containerWidth, 440), selectedMediaMeta.rect.left)
            );
            const placeBelow = selectedMediaMeta.rect.top < 84;
            const hideForTopCaption = (isEditingCaption || isRenamingMedia) && placeBelow;
            if (hideForTopCaption) return null;

            return (
              <div
                data-image-toolbar="true"
                style={{
                  top: placeBelow
                    ? `${selectedMediaMeta.rect.bottom + 8}px`
                    : `${selectedMediaMeta.rect.top - 8}px`,
                  left: `${toolbarLeft}px`,
                  transform: placeBelow ? 'none' : 'translateY(-100%)',
                  maxWidth: `${containerWidth}px`,
                }}
                onMouseDown={(e) => e.preventDefault()}
                className="no-print absolute z-30 flex items-center gap-1 flex-wrap px-2 py-1.5 rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl text-[11px]"
              >
                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium inline-flex items-center gap-1">
                  {selectedMediaMeta.mediaType === 'video' ? (
                    <VideoIcon className="w-3 h-3" />
                  ) : (
                    <Mic className="w-3 h-3" />
                  )}
                  <span className="font-mono-tabular">{selectedMediaMeta.durationText}</span>
                </span>

                <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                {([50, 75, 100] as const).map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handleSetMediaSize(pct)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                      Math.abs(selectedMediaMeta.pct - pct) <= 4
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}

                <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                <button
                  type="button"
                  onClick={() => handleSetMediaAlign('left')}
                  title="Align Left"
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    selectedMediaMeta.align === 'left'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSetMediaAlign('center')}
                  title="Align Center"
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    selectedMediaMeta.align === 'center'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <AlignCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSetMediaAlign('right')}
                  title="Align Right"
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    selectedMediaMeta.align === 'right'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                <button
                  type="button"
                  onClick={() => handleMoveMediaUpDown(-1)}
                  title="Move up above previous paragraph"
                  className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveMediaUpDown(1)}
                  title="Move down below next paragraph"
                  className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />

                <button
                  type="button"
                  onClick={() => {
                    skipRenameBlurRef.current = false;
                    if (!isRenamingMedia) {
                      setMediaNameDraft(selectedMediaMeta.title);
                      setIsEditingCaption(false);
                    }
                    setIsRenamingMedia((prev) => !prev);
                  }}
                  title="Rename Recording"
                  className={`px-1.5 py-1 rounded inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    isRenamingMedia
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="text-[10px] font-medium">Rename</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsRenamingMedia(false);
                    setIsEditingCaption((prev) => !prev);
                  }}
                  title="Add / Edit Note Caption"
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    isEditingCaption || selectedMediaMeta.caption
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <MessageSquareText className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleTriggerReplaceMedia}
                  title={
                    attachmentMap.get(selectedMediaMeta.attId) && !selectedMediaMeta.isBroken
                      ? 'Replace Recording'
                      : 'Re-upload Missing Recording'
                  }
                  className={
                    attachmentMap.get(selectedMediaMeta.attId) && !selectedMediaMeta.isBroken
                      ? 'p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer'
                      : 'px-2 py-1 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer'
                  }
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {(!attachmentMap.get(selectedMediaMeta.attId) || selectedMediaMeta.isBroken) && (
                    <span>Re-upload</span>
                  )}
                </button>

                {(() => {
                  const activeAtt = attachmentMap.get(selectedMediaMeta.attId);
                  if (!activeAtt || selectedMediaMeta.isBroken) return null;
                  const isUploading = typeof driveUploadProgress[activeAtt.id] === 'number';
                  if (isDriveBackedAttachment(activeAtt) || isCloudSyncableAttachment(activeAtt)) {
                    return null;
                  }
                  if (!onUploadAttachmentToDrive) return null;
                  return (
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() => void onUploadAttachmentToDrive(activeAtt.id)}
                      title={
                        activeAtt.driveStatus === 'quota_full'
                          ? 'Google Drive is full — tap to retry after freeing space'
                          : 'Upload this local recording to Google Drive'
                      }
                      className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <CloudUpload className="w-3.5 h-3.5" />
                      <span className="text-[10px]">
                        {isUploading
                          ? `${driveUploadProgress[activeAtt.id]}%`
                          : activeAtt.driveStatus === 'quota_full'
                          ? 'Retry Drive'
                          : 'Upload to Drive'}
                      </span>
                    </button>
                  );
                })()}

                {attachmentMap.get(selectedMediaMeta.attId) && !selectedMediaMeta.isBroken && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadActiveMedia()}
                    title="Download Recording"
                    className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRemoveActiveMedia}
                  title="Remove Recording"
                  className="p-1 rounded text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })()}

          {/* Independent Inline Caption Editor Bar (Shared for Image & Audio/Video Blocks) */}
          {(selectedMeta || selectedMediaMeta) && isEditingCaption && (() => {
            const activeCaptionMeta = selectedMeta || selectedMediaMeta;
            if (!activeCaptionMeta) return null;
            const containerWidth = canvasContainerRef.current?.clientWidth || 720;
            const barWidth = Math.min(
              containerWidth,
              Math.max(260, activeCaptionMeta.rect.width)
            );
            const barLeft = Math.max(
              0,
              Math.min(containerWidth - barWidth, activeCaptionMeta.rect.left)
            );
            return (
              <div
                style={{
                  top: `${activeCaptionMeta.rect.bottom + 8}px`,
                  left: `${barLeft}px`,
                  width: `${barWidth}px`,
                }}
                className="no-print absolute z-30 p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl flex items-center gap-2 max-w-full"
              >
                <input
                  type="text"
                  autoFocus
                  value={captionDraft}
                  maxLength={500}
                  placeholder={
                    selectedMediaMeta
                      ? 'Write optional note or transcript...'
                      : 'Write optional image caption...'
                  }
                  onCompositionStart={() => {
                    isComposingCaptionRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    isComposingCaptionRef.current = false;
                    const nextVal = e.currentTarget.value;
                    setCaptionDraft(nextVal);
                    handleSaveCaption(nextVal);
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setCaptionDraft(nextVal);
                    if (!isComposingCaptionRef.current) {
                      handleSaveCaption(nextVal);
                    }
                  }}
                  onBlur={(e) => {
                    isComposingCaptionRef.current = false;
                    const finalVal = e.currentTarget.value;
                    setCaptionDraft(finalVal);
                    handleSaveCaption(finalVal);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isComposingCaptionRef.current) {
                      e.preventDefault();
                      const finalVal = e.currentTarget.value;
                      setCaptionDraft(finalVal);
                      handleSaveCaption(finalVal);
                      setIsEditingCaption(false);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      isComposingCaptionRef.current = false;
                      setIsEditingCaption(false);
                    }
                  }}
                  className="flex-1 min-w-0 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
                {captionDraft && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      isComposingCaptionRef.current = false;
                      setCaptionDraft('');
                      handleSaveCaption('');
                    }}
                    className="px-2 py-1 rounded text-[11px] text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    isComposingCaptionRef.current = false;
                    handleSaveCaption(captionDraft);
                    setIsEditingCaption(false);
                  }}
                  className="px-2.5 py-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            );
          })()}

          {/* Inline Media Rename Bar */}
          {selectedMediaMeta && selectedMediaRef.current?.isConnected && isRenamingMedia && (() => {
            const containerWidth = canvasContainerRef.current?.clientWidth || 720;
            const barWidth = Math.min(
              containerWidth,
              Math.max(260, selectedMediaMeta.rect.width)
            );
            const barLeft = Math.max(
              0,
              Math.min(containerWidth - barWidth, selectedMediaMeta.rect.left)
            );
            return (
              <div
                data-image-toolbar="true"
                style={{
                  top: `${selectedMediaMeta.rect.bottom + 8}px`,
                  left: `${barLeft}px`,
                  width: `${barWidth}px`,
                }}
                className="no-print absolute z-30 p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl flex items-center gap-2 max-w-full"
              >
                <input
                  type="text"
                  autoFocus
                  value={mediaNameDraft}
                  maxLength={200}
                  placeholder={
                    selectedMediaMeta.mediaType === 'video'
                      ? 'Rename video recording...'
                      : 'Rename sound recording...'
                  }
                  onCompositionStart={() => {
                    isComposingMediaNameRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    isComposingMediaNameRef.current = false;
                    setMediaNameDraft(e.currentTarget.value);
                  }}
                  onChange={(e) => {
                    setMediaNameDraft(e.target.value);
                  }}
                  onBlur={(e) => {
                    isComposingMediaNameRef.current = false;
                    if (skipRenameBlurRef.current) {
                      skipRenameBlurRef.current = false;
                      return;
                    }
                    const finalVal = e.currentTarget.value.trim();
                    if (finalVal) {
                      handleRenameActiveMedia(finalVal);
                    } else {
                      setMediaNameDraft(selectedMediaMeta.title);
                    }
                    setIsRenamingMedia(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isComposingMediaNameRef.current) {
                      e.preventDefault();
                      skipRenameBlurRef.current = true;
                      const finalVal = e.currentTarget.value.trim();
                      if (finalVal) {
                        handleRenameActiveMedia(finalVal);
                      } else {
                        setMediaNameDraft(selectedMediaMeta.title);
                      }
                      setIsRenamingMedia(false);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      isComposingMediaNameRef.current = false;
                      skipRenameBlurRef.current = true;
                      setMediaNameDraft(selectedMediaMeta.title);
                      setIsRenamingMedia(false);
                    }
                  }}
                  className="flex-1 min-w-0 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    isComposingMediaNameRef.current = false;
                    skipRenameBlurRef.current = true;
                    setMediaNameDraft(selectedMediaMeta.title);
                    setIsRenamingMedia(false);
                  }}
                  className="px-2 py-1 rounded text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    isComposingMediaNameRef.current = false;
                    skipRenameBlurRef.current = true;
                    const finalVal = mediaNameDraft.trim();
                    if (finalVal) {
                      handleRenameActiveMedia(finalVal);
                    } else {
                      setMediaNameDraft(selectedMediaMeta.title);
                    }
                    setIsRenamingMedia(false);
                  }}
                  className="px-2.5 py-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            );
          })()}

          {(backlinks.length > 0 || outgoingLinks.length > 0) && (
            <div className="pt-6 border-t border-[var(--border-hairline)] space-y-4">
              {backlinks.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                    Linked Mentions (Backlinks · {backlinks.length})
                  </div>
                  <div className="space-y-1.5">
                    {backlinks.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          isSplitMode && onOpenInOtherPane
                            ? onOpenInOtherPane(b.id)
                            : onSelectDocument(b.id)
                        }
                        className="w-full text-left px-3 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-between text-xs cursor-pointer transition-colors"
                      >
                        <span className="text-[var(--text-primary)] truncate">{b.title}</span>
                        <span className="text-[var(--text-muted)] shrink-0">
                          {b.collection} · {formatRelativeDate(b.updatedAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Clean Writing Metrics Bar */}
      <div className="no-print px-5 py-2 bg-[var(--bg-surface)] border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono-tabular">
        <div className="flex items-center gap-4">
          <span>{liveMetrics.words.toLocaleString()} words</span>
          <span>{liveMetrics.characters.toLocaleString()} chars</span>
          <span>{liveMetrics.readingMinutes} min read</span>
          {liveMetrics.hasBengali && (
            <span className="text-[var(--accent-text)]">বাংলা Unicode Active</span>
          )}
        </div>
        <span className="hidden sm:inline text-[var(--text-muted)]">
          Updated {formatRelativeDate(doc.updatedAt)}
        </span>
      </div>

      {/* Fullscreen Image Viewer Modal */}
      <ImageViewerModal
        isOpen={isViewerOpen}
        images={viewerImages}
        initialIndex={viewerInitialIndex}
        onClose={() => setIsViewerOpen(false)}
      />

      {/* Live Sound & Video Studio Recorder Modal */}
      <MediaRecorderModal
        isOpen={recorderModalMode !== null}
        initialMode={recorderModalMode || 'audio'}
        noteId={doc.id}
        isDriveConnected={isDriveConnected}
        onClose={() => {
          pendingMediaAnchorRef.current = null;
          setRecorderModalMode(null);
        }}
        onRecorded={async (att) => {
          const anchor = pendingMediaAnchorRef.current ?? savedAnchorRef.current;
          await onAddAttachments([att]);
          insertMediaBlocksAtRange([att], null, anchor);
          setRecorderModalMode(null);
        }}
      />
    </div>
  );
};
