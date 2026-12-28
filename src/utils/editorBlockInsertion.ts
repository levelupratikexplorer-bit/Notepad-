export interface CaretInsertionAnchor {
  docId: string;
  range: Range | null;
  topBlockIndex: number;
  charOffsetInBlock: number;
  gapBeforeChildIndex: number | null;
  totalBlocks: number;
}

const isMediaOrImageElement = (node: Node | null): node is HTMLElement => {
  if (!(node instanceof HTMLElement)) return false;
  return (
    node.classList.contains('ink-image-block') ||
    node.classList.contains('ink-image-row') ||
    node.classList.contains('ink-media-block')
  );
};

const getCharOffsetWithin = (container: Node, targetNode: Node, targetOffset: number): number => {
  const doc = container.ownerDocument || document;
  const r = doc.createRange();
  try {
    r.setStart(container, 0);
    r.setEnd(targetNode, targetOffset);
    return r.toString().length;
  } catch {
    return 0;
  }
};

const findTextPositionAtOffset = (
  block: Node,
  targetCharOffset: number
): { node: Node; offset: number } | null => {
  const doc = block.ownerDocument || document;
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let consumed = 0;
  let lastText: Text | null = null;
  let cur = walker.nextNode() as Text | null;
  while (cur) {
    lastText = cur;
    const len = cur.length;
    if (targetCharOffset <= consumed + len) {
      return { node: cur, offset: Math.max(0, targetCharOffset - consumed) };
    }
    consumed += len;
    cur = walker.nextNode() as Text | null;
  }
  if (lastText) {
    return { node: lastText, offset: lastText.length };
  }
  return { node: block, offset: block.childNodes.length };
};

export const captureCaretAnchor = (
  root: HTMLElement | null,
  docId: string,
  liveRange?: Range | null
): CaretInsertionAnchor | null => {
  if (!root) return null;
  const doc = root.ownerDocument || document;
  let range = liveRange || null;
  if (!range) {
    const sel = doc.defaultView?.getSelection?.();
    if (sel && sel.rangeCount > 0) {
      const candidate = sel.getRangeAt(0);
      if (root.contains(candidate.commonAncestorContainer)) {
        range = candidate;
      }
    }
  }
  if (!range || !root.contains(range.commonAncestorContainer)) {
    return null;
  }

  const children = Array.from(root.childNodes);
  const cloned = range.cloneRange();

  if (range.startContainer === root) {
    const gapIndex = Math.max(0, Math.min(children.length, range.startOffset));
    return {
      docId,
      range: cloned,
      topBlockIndex: gapIndex < children.length ? gapIndex : Math.max(0, children.length - 1),
      charOffsetInBlock: 0,
      gapBeforeChildIndex: gapIndex,
      totalBlocks: children.length,
    };
  }

  let topBlock: Node | null = range.startContainer;
  while (topBlock && topBlock.parentNode !== root) {
    topBlock = topBlock.parentNode;
  }
  if (!topBlock) return null;

  const topBlockIndex = children.indexOf(topBlock as ChildNode);
  if (topBlockIndex < 0) return null;

  const charOffsetInBlock = isMediaOrImageElement(topBlock)
    ? -1
    : getCharOffsetWithin(topBlock, range.startContainer, range.startOffset);

  return {
    docId,
    range: cloned,
    topBlockIndex,
    charOffsetInBlock,
    gapBeforeChildIndex: null,
    totalBlocks: children.length,
  };
};

export const resolveCaretAnchorRange = (
  root: HTMLElement,
  docId: string,
  anchor: CaretInsertionAnchor | null | undefined,
  fallbackRange?: Range | null
): { range: Range; gapBeforeChildIndex: number | null; fromSavedPosition: boolean } => {
  const doc = root.ownerDocument || document;

  // 1. Live explicit Range still connected inside root
  if (fallbackRange && root.contains(fallbackRange.commonAncestorContainer)) {
    return {
      range: fallbackRange,
      gapBeforeChildIndex:
        fallbackRange.startContainer === root ? fallbackRange.startOffset : null,
      fromSavedPosition: true,
    };
  }

  // 2. Snapshotted anchor for this exact document
  if (anchor && anchor.docId === docId) {
    if (anchor.range && root.contains(anchor.range.commonAncestorContainer)) {
      return {
        range: anchor.range,
        gapBeforeChildIndex:
          anchor.range.startContainer === root
            ? anchor.range.startOffset
            : anchor.gapBeforeChildIndex,
        fromSavedPosition: true,
      };
    }

    // Rebuild from structural block index + char offset if DOM was refreshed while picker was open
    const children = Array.from(root.childNodes);
    if (children.length > 0) {
      if (anchor.gapBeforeChildIndex !== null) {
        const clampedGap = Math.max(0, Math.min(children.length, anchor.gapBeforeChildIndex));
        const r = doc.createRange();
        r.setStart(root, clampedGap);
        r.collapse(true);
        return { range: r, gapBeforeChildIndex: clampedGap, fromSavedPosition: true };
      }

      const clampedIdx = Math.max(0, Math.min(children.length - 1, anchor.topBlockIndex));
      const targetBlock = children[clampedIdx];
      if (targetBlock) {
        const r = doc.createRange();
        if (isMediaOrImageElement(targetBlock) || anchor.charOffsetInBlock < 0) {
          r.setStartAfter(targetBlock);
          r.collapse(true);
          return { range: r, gapBeforeChildIndex: null, fromSavedPosition: true };
        }
        const pos = findTextPositionAtOffset(targetBlock, anchor.charOffsetInBlock);
        if (pos) {
          try {
            r.setStart(pos.node, pos.offset);
            r.collapse(true);
            return { range: r, gapBeforeChildIndex: null, fromSavedPosition: true };
          } catch {
            r.setStartAfter(targetBlock);
            r.collapse(true);
            return { range: r, gapBeforeChildIndex: null, fromSavedPosition: true };
          }
        }
      }
    }
  }

  // 3. Final fallback: end of document
  const endRange = doc.createRange();
  endRange.selectNodeContents(root);
  endRange.collapse(false);
  return { range: endRange, gapBeforeChildIndex: null, fromSavedPosition: false };
};

export const insertBlocksAtCaret = (
  root: HTMLElement,
  docId: string,
  blocks: HTMLElement[],
  anchor: CaretInsertionAnchor | null | undefined,
  explicitRange?: Range | null
): { lastInserted: HTMLElement | null; nextEditableBlock: HTMLElement | null } => {
  if (blocks.length === 0) {
    return { lastInserted: null, nextEditableBlock: null };
  }

  const doc = root.ownerDocument || document;
  const resolved = resolveCaretAnchorRange(root, docId, anchor, explicitRange);
  const { range, gapBeforeChildIndex } = resolved;

  const fragment = doc.createDocumentFragment();
  blocks.forEach((b) => fragment.appendChild(b));
  const lastInserted = blocks[blocks.length - 1] || null;

  const makeEmptyParagraph = (): HTMLElement => {
    const p = doc.createElement('p');
    p.appendChild(doc.createElement('br'));
    return p;
  };

  let nextEditableBlock: HTMLElement | null = null;

  const ensureTrailingParagraphIfNeeded = () => {
    if (!lastInserted) return;
    const nextSib = lastInserted.nextSibling;
    if (!nextSib || isMediaOrImageElement(nextSib)) {
      const trailingP = makeEmptyParagraph();
      lastInserted.after(trailingP);
      nextEditableBlock = trailingP;
    } else if (nextSib instanceof HTMLElement) {
      nextEditableBlock = nextSib;
    }
  };

  // Case A: Caret was directly on root between child nodes (gap index)
  if (gapBeforeChildIndex !== null) {
    const childAtGap = root.childNodes[gapBeforeChildIndex] || null;
    if (childAtGap) {
      if (childAtGap instanceof HTMLElement) {
        childAtGap.before(fragment);
      } else {
        root.insertBefore(fragment, childAtGap);
      }
      ensureTrailingParagraphIfNeeded();
    } else {
      root.appendChild(fragment);
      ensureTrailingParagraphIfNeeded();
    }
    return { lastInserted, nextEditableBlock };
  }

  // Find top-level block containing range.startContainer
  let topBlock: Node | null = range.startContainer;
  if (topBlock === root) {
    topBlock = root.childNodes[range.startOffset] || null;
  } else {
    while (topBlock && topBlock.parentNode !== root) {
      topBlock = topBlock.parentNode;
    }
  }

  if (!topBlock || !topBlock.parentNode) {
    root.appendChild(fragment);
    ensureTrailingParagraphIfNeeded();
  } else if (isMediaOrImageElement(topBlock)) {
    // Insert right after the focused image/media block
    topBlock.after(fragment);
    ensureTrailingParagraphIfNeeded();
  } else if (topBlock.nodeType === 3 /* Node.TEXT_NODE */) {
    const p = doc.createElement('p');
    topBlock.parentNode.insertBefore(p, topBlock);
    p.appendChild(topBlock);
    p.after(fragment);
    ensureTrailingParagraphIfNeeded();
  } else if (topBlock instanceof HTMLElement) {
    const blockText = (topBlock.textContent || '').trim();
    const hasMediaInside = Boolean(topBlock.querySelector('img, audio, video'));
    if (!blockText && !hasMediaInside) {
      // Empty paragraph: replace cleanly with the inserted block(s)
      topBlock.replaceWith(fragment);
      ensureTrailingParagraphIfNeeded();
    } else {
      // Split non-empty paragraph at exact caret position
      const tailRange = doc.createRange();
      tailRange.setStart(range.startContainer, range.startOffset);
      tailRange.setEndAfter(topBlock.lastChild || topBlock);
      const tailText = tailRange.toString().trim();

      const headRange = doc.createRange();
      headRange.setStartBefore(topBlock.firstChild || topBlock);
      headRange.setEnd(range.startContainer, range.startOffset);
      const headText = headRange.toString().trim();

      if (!headText) {
        topBlock.before(fragment);
        nextEditableBlock = topBlock;
      } else if (!tailText) {
        topBlock.after(fragment);
        ensureTrailingParagraphIfNeeded();
      } else {
        const extracted = tailRange.extractContents();
        const afterBlock = doc.createElement(
          topBlock.tagName === 'H1' ||
            topBlock.tagName === 'H2' ||
            topBlock.tagName === 'H3' ||
            topBlock.tagName === 'BLOCKQUOTE'
            ? 'p'
            : topBlock.tagName.toLowerCase()
        );
        afterBlock.appendChild(extracted);
        if (!afterBlock.textContent?.trim() && !afterBlock.querySelector('br, img, audio, video')) {
          afterBlock.appendChild(doc.createElement('br'));
        }
        topBlock.after(fragment);
        if (lastInserted) {
          lastInserted.after(afterBlock);
        }
        nextEditableBlock = afterBlock;
      }
    }
  } else {
    root.appendChild(fragment);
    ensureTrailingParagraphIfNeeded();
  }

  return { lastInserted, nextEditableBlock };
};
