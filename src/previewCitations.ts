import {
  citationReferenceId,
  extractReferenceUrl,
  findCitationMatches,
  referenceDescription,
  referenceLabel,
} from './citations';

export type CitationLinkTarget = 'reference' | 'url';

type ReferenceEntry = {
  label: string;
  id: string;
  url: string | undefined;
  element: HTMLElement;
};

type TooltipContent = {
  title: string;
  text: string;
  url: string | undefined;
  hint: string;
};

const STYLE_ID = 'markedit-citation-links-style';
const LINK_CLASS = 'markedit-citation-link';
const FLASH_CLASS = 'markedit-citation-flash';
const TOOLTIP_CLASS = 'markedit-citation-tooltip';
const FLASH_MS = 1700;
const PANE_SELECTOR = '.markdown-body';
const REFERENCE_SELECTOR = '[data-markedit-citation-ref]';
const SKIP_SELECTOR = `a, code, pre, kbd, samp, script, style, textarea, button, ${REFERENCE_SELECTOR}`;

const STYLE_TEXT = `
.markdown-body a.${LINK_CLASS} {
  white-space: nowrap;
}
.markdown-body ${REFERENCE_SELECTOR}.${FLASH_CLASS} {
  animation: markedit-citation-flash 1.6s ease-out;
  border-radius: 4px;
}
@keyframes markedit-citation-flash {
  0% { background-color: color-mix(in srgb, currentColor 22%, transparent); }
  100% { background-color: transparent; }
}
.${TOOLTIP_CLASS} {
  position: fixed;
  z-index: 2147483100;
  box-sizing: border-box;
  max-width: min(460px, calc(100vw - 16px));
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, CanvasText 22%, transparent);
  border-radius: 6px;
  background: Canvas;
  color: CanvasText;
  color-scheme: light dark;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  font: 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: none;
}
.${TOOLTIP_CLASS}[hidden] {
  display: none;
}
.${TOOLTIP_CLASS}-title {
  margin-bottom: 3px;
  font-weight: 600;
}
.${TOOLTIP_CLASS}-text {
  display: -webkit-box;
  -webkit-line-clamp: 5;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: color-mix(in srgb, CanvasText 82%, transparent);
}
.${TOOLTIP_CLASS}-url {
  margin-top: 4px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 11px;
  color: color-mix(in srgb, CanvasText 62%, transparent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.${TOOLTIP_CLASS}-hint {
  margin-top: 5px;
  font-size: 11px;
  color: color-mix(in srgb, CanvasText 55%, transparent);
}
`;

/**
 * Turns `[1]`-style citation tokens in MarkEdit-preview's rendered HTML into
 * links to the matching `[1]: ...` reference list entries (or to the URL in
 * that entry). MarkEdit-preview re-renders the preview pane on edits, so the
 * linker re-applies itself through a MutationObserver.
 */
export class CitationLinker {
  private target: CitationLinkTarget = 'reference';
  private showTooltip = true;
  private readonly bodyObserver: MutationObserver;
  private readonly classObserver: MutationObserver;
  private frame: number | undefined;
  private started = false;
  private processing = false;
  private forceRelink = false;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private flashing: HTMLElement | undefined;
  private tooltip: HTMLDivElement | undefined;
  private tooltipLink: HTMLAnchorElement | undefined;

  constructor(
    private readonly targetProvider: () => CitationLinkTarget,
    private readonly tooltipProvider: () => boolean,
  ) {
    this.bodyObserver = new MutationObserver(() => this.schedule());
    this.classObserver = new MutationObserver(() => this.schedule());
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.target = this.targetProvider();
    this.showTooltip = this.tooltipProvider();
    this.ensureStyle();
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('mouseover', this.handleMouseOver);
    document.addEventListener('mouseout', this.handleMouseOut);
    document.addEventListener('focusin', this.handleFocusIn);
    document.addEventListener('focusout', this.handleFocusOut);
    window.addEventListener('scroll', this.handleScroll, true);
    const body = document.body ?? document.documentElement;
    this.bodyObserver.observe(body, { childList: true, subtree: true });
    this.classObserver.observe(document.body ?? document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    this.schedule();
  }

  stop(): void {
    if (!this.started) {
      return;
    }
    this.started = false;
    this.bodyObserver.disconnect();
    this.classObserver.disconnect();
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('mouseover', this.handleMouseOver);
    document.removeEventListener('mouseout', this.handleMouseOut);
    document.removeEventListener('focusin', this.handleFocusIn);
    document.removeEventListener('focusout', this.handleFocusOut);
    window.removeEventListener('scroll', this.handleScroll, true);
    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
    this.clearFlash();
    this.destroyTooltip();
    this.unwrapAllLinks();
  }

  refresh(): void {
    this.schedule();
  }

  setTarget(target: CitationLinkTarget): void {
    if (target === this.target) {
      return;
    }
    this.target = target;
    this.forceRelink = true;
    this.schedule();
  }

  setShowTooltip(show: boolean): void {
    this.showTooltip = show;
    if (!show) {
      this.hideTooltip();
    }
  }

  private schedule(): void {
    if (!this.started || this.frame !== undefined) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      this.process();
    });
  }

  private process(): void {
    if (this.processing) {
      return;
    }
    this.processing = true;
    const tooltipLink = this.tooltipLink;
    const relink = this.forceRelink;
    this.forceRelink = false;
    this.bodyObserver.disconnect();
    this.classObserver.disconnect();
    try {
      for (const pane of this.visiblePanes()) {
        // Existing links are skipped by applyToPane; unwrap them only when the
        // link target changed, otherwise hover/focus state is lost on every
        // preview mutation.
        if (relink) {
          this.unwrapLinks(pane);
        }
        this.applyToPane(pane);
      }
    } finally {
      if (this.started) {
        const body = document.body ?? document.documentElement;
        this.bodyObserver.observe(body, { childList: true, subtree: true });
        this.classObserver.observe(document.body ?? document.documentElement, {
          attributes: true,
          attributeFilter: ['class'],
        });
      }
      this.processing = false;
    }
    if (tooltipLink !== undefined && !tooltipLink.isConnected) {
      this.hideTooltip();
    }
  }

  private visiblePanes(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>(PANE_SELECTOR))
      .filter(pane => getComputedStyle(pane).display !== 'none' && pane.getClientRects().length > 0);
  }

  private applyToPane(pane: HTMLElement): void {
    const references = this.collectReferences(pane);
    if (references.size === 0) {
      return;
    }

    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let node = walker.nextNode();
    while (node !== null) {
      if (node instanceof Text && this.isLinkableTextNode(node)) {
        nodes.push(node);
      }
      node = walker.nextNode();
    }

    for (const textNode of nodes) {
      this.linkifyTextNode(textNode, references);
    }
  }

  private collectReferences(pane: HTMLElement): Map<string, ReferenceEntry> {
    const references = new Map<string, ReferenceEntry>();
    const candidates = Array.from(pane.querySelectorAll<HTMLElement>('p, li'));
    for (const element of candidates) {
      if (element.closest('pre, code') !== null) {
        continue;
      }
      const text = element.textContent ?? '';
      const label = referenceLabel(text);
      if (label === undefined || references.has(label)) {
        continue;
      }

      const id = citationReferenceId(label);
      const existing = document.getElementById(id);
      if (existing === null || existing === element) {
        element.id = id;
      }
      element.dataset.markeditCitationRef = label;
      const hrefs = Array.from(element.querySelectorAll<HTMLAnchorElement>('a[href]'))
        .map(anchor => anchor.getAttribute('href') ?? '');
      references.set(label, {
        label,
        id: element.id || id,
        url: extractReferenceUrl(hrefs, text),
        element,
      });
    }
    return references;
  }

  private isLinkableTextNode(node: Text): boolean {
    const text = node.data;
    if (!text.includes('[')) {
      return false;
    }
    const parent = node.parentElement;
    if (parent === null) {
      return false;
    }
    return parent.closest(SKIP_SELECTOR) === null;
  }

  private linkifyTextNode(node: Text, references: Map<string, ReferenceEntry>): void {
    const text = node.data;
    const matches = findCitationMatches(text).filter(match => references.has(match.label));
    if (matches.length === 0) {
      return;
    }

    const fragment = document.createDocumentFragment();
    let position = 0;
    for (const match of matches) {
      if (match.start > position) {
        fragment.append(text.slice(position, match.start));
      }
      const reference = references.get(match.label) as ReferenceEntry;
      fragment.append(this.createLink(text.slice(match.start, match.end), reference));
      position = match.end;
    }
    if (position < text.length) {
      fragment.append(text.slice(position));
    }
    node.parentNode?.replaceChild(fragment, node);
  }

  private createLink(text: string, reference: ReferenceEntry): HTMLAnchorElement {
    const anchor = document.createElement('a');
    anchor.className = LINK_CLASS;
    anchor.textContent = text;
    anchor.dataset.citationLabel = reference.label;
    if (this.target === 'url' && reference.url !== undefined) {
      anchor.href = reference.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.dataset.citationKind = 'url';
    } else {
      anchor.href = `#${reference.id}`;
      anchor.dataset.citationKind = 'reference';
      anchor.dataset.citationTarget = reference.id;
    }
    return anchor;
  }

  private unwrapLinks(pane: HTMLElement): void {
    const links = Array.from(pane.querySelectorAll<HTMLAnchorElement>(`a.${LINK_CLASS}`));
    for (const link of links) {
      const text = document.createTextNode(link.textContent ?? '');
      link.replaceWith(text);
      text.parentElement?.normalize();
    }
  }

  private unwrapAllLinks(): void {
    for (const pane of Array.from(document.querySelectorAll<HTMLElement>(PANE_SELECTOR))) {
      this.unwrapLinks(pane);
    }
  }

  private citationLinkFromEvent(target: EventTarget | null): HTMLAnchorElement | null {
    if (!(target instanceof Element)) {
      return null;
    }
    return target.closest<HTMLAnchorElement>(`a.${LINK_CLASS}`);
  }

  private readonly handleClick = (event: MouseEvent): void => {
    this.hideTooltip();
    if (this.target !== 'reference') {
      return;
    }
    const link = this.citationLinkFromEvent(event.target);
    if (link === null || link.dataset.citationKind !== 'reference') {
      return;
    }
    const targetId = link.dataset.citationTarget;
    const reference = targetId === undefined ? null : document.getElementById(targetId);
    const pane = link.closest<HTMLElement>(PANE_SELECTOR);
    if (reference === null || pane === null) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.scrollToReference(pane, reference);
    this.flash(reference);
  };

  private readonly handleMouseOver = (event: MouseEvent): void => {
    if (!this.showTooltip) {
      return;
    }
    const link = this.citationLinkFromEvent(event.target);
    if (link === null || link === this.tooltipLink) {
      return;
    }
    this.showTooltipFor(link);
  };

  private readonly handleMouseOut = (event: MouseEvent): void => {
    const link = this.citationLinkFromEvent(event.target);
    if (link === null) {
      return;
    }
    const next = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (next !== null && link.contains(next)) {
      return;
    }
    if (link === this.tooltipLink) {
      this.hideTooltip();
    }
  };

  private readonly handleFocusIn = (event: FocusEvent): void => {
    if (!this.showTooltip) {
      return;
    }
    const link = this.citationLinkFromEvent(event.target);
    if (link !== null) {
      this.showTooltipFor(link);
    }
  };

  private readonly handleFocusOut = (event: FocusEvent): void => {
    const link = this.citationLinkFromEvent(event.target);
    if (link !== null && link === this.tooltipLink) {
      this.hideTooltip();
    }
  };

  private readonly handleScroll = (): void => {
    this.hideTooltip();
  };

  private showTooltipFor(link: HTMLAnchorElement): void {
    const content = this.tooltipContent(link);
    if (content === undefined) {
      return;
    }
    const tooltip = this.ensureTooltip();
    tooltip.replaceChildren();

    const title = document.createElement('div');
    title.className = `${TOOLTIP_CLASS}-title`;
    title.textContent = content.title;
    tooltip.append(title);

    if (content.text.length > 0) {
      const text = document.createElement('div');
      text.className = `${TOOLTIP_CLASS}-text`;
      text.textContent = content.text;
      tooltip.append(text);
    }
    if (content.url !== undefined) {
      const url = document.createElement('div');
      url.className = `${TOOLTIP_CLASS}-url`;
      url.textContent = content.url;
      tooltip.append(url);
    }

    const hint = document.createElement('div');
    hint.className = `${TOOLTIP_CLASS}-hint`;
    hint.textContent = content.hint;
    tooltip.append(hint);

    tooltip.hidden = false;
    this.tooltipLink = link;
    this.positionTooltip(tooltip, link);
  }

  private tooltipContent(link: HTMLAnchorElement): TooltipContent | undefined {
    const label = link.dataset.citationLabel;
    if (label === undefined) {
      return undefined;
    }
    const kind = link.dataset.citationKind === 'url' ? 'url' : 'reference';
    const referenceId = kind === 'reference'
      ? link.dataset.citationTarget
      : citationReferenceId(label);
    const entry = referenceId === undefined ? null : document.getElementById(referenceId);
    const rawText = entry?.textContent ?? '';
    const hrefs = entry === null
      ? []
      : Array.from(entry.querySelectorAll<HTMLAnchorElement>('a[href]'))
        .map(anchor => anchor.getAttribute('href') ?? '');
    const url = kind === 'url'
      ? link.getAttribute('href') ?? undefined
      : extractReferenceUrl(hrefs, rawText);
    return {
      title: `[${label}]`,
      text: entry === null ? '' : referenceDescription(rawText, label),
      url,
      hint: kind === 'url' ? 'Click to open URL' : 'Click to jump to reference',
    };
  }

  private ensureTooltip(): HTMLDivElement {
    if (this.tooltip !== undefined) {
      return this.tooltip;
    }
    const tooltip = document.createElement('div');
    tooltip.className = TOOLTIP_CLASS;
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    // Keep the tooltip outside <body>: the MutationObserver watches the body
    // subtree, and inserting the tooltip there would trigger a re-process that
    // tears down the hovered link and hides the tooltip on the next frame.
    (document.documentElement ?? document.body).appendChild(tooltip);
    this.tooltip = tooltip;
    return tooltip;
  }

  private positionTooltip(tooltip: HTMLDivElement, link: HTMLAnchorElement): void {
    const margin = 8;
    const gap = 6;
    const linkRect = link.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const left = Math.max(
      margin,
      Math.min(linkRect.left, window.innerWidth - tooltipRect.width - margin),
    );
    let top = linkRect.bottom + gap;
    if (top + tooltipRect.height > window.innerHeight - margin) {
      top = Math.max(margin, linkRect.top - tooltipRect.height - gap);
    }
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
  }

  private hideTooltip(): void {
    this.tooltipLink = undefined;
    if (this.tooltip !== undefined) {
      this.tooltip.hidden = true;
    }
  }

  private destroyTooltip(): void {
    this.hideTooltip();
    this.tooltip?.remove();
    this.tooltip = undefined;
  }

  private scrollToReference(pane: HTMLElement, reference: HTMLElement): void {
    const paneRect = pane.getBoundingClientRect();
    const referenceRect = reference.getBoundingClientRect();
    const top = pane.scrollTop + (referenceRect.top - paneRect.top) - 8;
    pane.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }

  private flash(reference: HTMLElement): void {
    this.clearFlash();
    // Restart the animation when the same reference is clicked again.
    reference.classList.remove(FLASH_CLASS);
    void reference.offsetWidth;
    reference.classList.add(FLASH_CLASS);
    this.flashing = reference;
    this.flashTimer = setTimeout(() => {
      this.flashTimer = undefined;
      this.flashing = undefined;
      reference.classList.remove(FLASH_CLASS);
    }, FLASH_MS);
  }

  private clearFlash(): void {
    if (this.flashTimer !== undefined) {
      clearTimeout(this.flashTimer);
      this.flashTimer = undefined;
    }
    this.flashing?.classList.remove(FLASH_CLASS);
    this.flashing = undefined;
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID) !== null) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    (document.head ?? document.documentElement).appendChild(style);
  }
}
