import {
  citationReferenceId,
  extractReferenceUrl,
  findCitationMatches,
  referenceLabel,
} from './citations';

export type CitationLinkTarget = 'reference' | 'url';

type ReferenceEntry = {
  label: string;
  id: string;
  url: string | undefined;
  element: HTMLElement;
};

const STYLE_ID = 'markedit-citation-links-style';
const LINK_CLASS = 'markedit-citation-link';
const FLASH_CLASS = 'markedit-citation-flash';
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
`;

/**
 * Turns `[1]`-style citation tokens in MarkEdit-preview's rendered HTML into
 * links to the matching `[1]: ...` reference list entries (or to the URL in
 * that entry). MarkEdit-preview re-renders the preview pane on edits, so the
 * linker re-applies itself through a MutationObserver.
 */
export class CitationLinker {
  private target: CitationLinkTarget = 'reference';
  private readonly bodyObserver: MutationObserver;
  private readonly classObserver: MutationObserver;
  private frame: number | undefined;
  private started = false;
  private processing = false;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private flashing: HTMLElement | undefined;

  constructor(private readonly targetProvider: () => CitationLinkTarget) {
    this.bodyObserver = new MutationObserver(() => this.schedule());
    this.classObserver = new MutationObserver(() => this.schedule());
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.target = this.targetProvider();
    this.ensureStyle();
    document.addEventListener('click', this.handleClick, true);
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
    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
    this.clearFlash();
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
    this.schedule();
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
    this.bodyObserver.disconnect();
    this.classObserver.disconnect();
    try {
      for (const pane of this.visiblePanes()) {
        this.unwrapLinks(pane);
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

  private readonly handleClick = (event: MouseEvent): void => {
    if (this.target !== 'reference') {
      return;
    }
    const link = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>(`a.${LINK_CLASS}`)
      : null;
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
