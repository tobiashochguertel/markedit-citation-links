import { EditorSelection, type Extension, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  closeHoverTooltips,
  hoverTooltip,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from '@codemirror/view';
import { MarkEdit } from 'markedit-api';
import {
  citationAt,
  citationAtCursor,
  parseEditorCitations,
  referenceBlockAt,
  referenceLabelAt,
  type EditorCitation,
  type EditorCitationDocument,
  type EditorReference,
} from './editorCitations';

const LINK_CLASS = 'cm-markedit-citation-link';
const REF_CLASS = 'cm-markedit-citation-ref';

type ParsedCache = {
  doc: unknown;
  parsed: EditorCitationDocument;
};

type CitationOrigin = {
  label: string;
  from: number;
  to: number;
};

const parsedCache = new WeakMap<EditorView, ParsedCache>();
const lastOriginByLabel = new Map<string, CitationOrigin>();
let lastJumpLabel: string | undefined;

function rememberParsed(view: EditorView, parsed: EditorCitationDocument): void {
  parsedCache.set(view, { doc: view.state.doc, parsed });
}

function parsedFor(view: EditorView): EditorCitationDocument {
  const cached = parsedCache.get(view);
  if (cached !== undefined && cached.doc === view.state.doc) {
    return cached.parsed;
  }
  const parsed = parseEditorCitations(view.state.doc.toString());
  rememberParsed(view, parsed);
  return parsed;
}

function buildDecorations(parsed: EditorCitationDocument): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const reference of parsed.references) {
    ranges.push(Decoration.mark({
      class: REF_CLASS,
      attributes: { 'data-citation-ref': reference.label },
    }).range(reference.labelFrom, reference.labelTo));
  }
  for (const citation of parsed.citations) {
    ranges.push(Decoration.mark({
      class: LINK_CLASS,
      attributes: { 'data-citation-label': citation.label },
    }).range(citation.from, citation.to));
  }
  return Decoration.set(ranges, true);
}

const citationDecorations = ViewPlugin.fromClass(class {
  decorations: DecorationSet;

  constructor(private readonly view: EditorView) {
    const parsed = parseEditorCitations(view.state.doc.toString());
    rememberParsed(view, parsed);
    this.decorations = buildDecorations(parsed);
  }

  update(update: ViewUpdate): void {
    if (!update.docChanged) {
      return;
    }
    const parsed = parseEditorCitations(update.state.doc.toString());
    parsedCache.set(this.view, { doc: update.state.doc, parsed });
    this.decorations = buildDecorations(parsed);
  }
}, {
  decorations: plugin => plugin.decorations,
});

const citationEditorTheme = EditorView.baseTheme({
  [`.${LINK_CLASS}, .${REF_CLASS}`]: {
    textDecoration: 'underline',
    textDecorationStyle: 'dotted',
    textUnderlineOffset: '2px',
    textDecorationColor: 'color-mix(in srgb, currentColor 55%, transparent)',
  },
  [`.${LINK_CLASS}:hover, .${REF_CLASS}:hover`]: {
    textDecorationStyle: 'solid',
    textDecorationColor: 'currentColor',
  },
  '.cm-tooltip:has(.markedit-citation-editor-tooltip)': {
    border: '1px solid color-mix(in srgb, CanvasText 22%, transparent)',
    borderRadius: '6px',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.18)',
    backgroundColor: 'transparent',
    overflow: 'hidden',
  },
  '.markedit-citation-editor-tooltip': {
    boxSizing: 'border-box',
    maxWidth: 'min(460px, calc(100vw - 16px))',
    padding: '8px 10px',
    backgroundColor: 'Canvas',
    color: 'CanvasText',
    colorScheme: 'light dark',
    font: '12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    textAlign: 'left',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  },
  '.markedit-citation-editor-tooltip-title': {
    marginBottom: '3px',
    fontWeight: '600',
  },
  '.markedit-citation-editor-tooltip-text': {
    display: '-webkit-box',
    '-webkit-line-clamp': '5',
    '-webkit-box-orient': 'vertical',
    overflow: 'hidden',
    color: 'color-mix(in srgb, CanvasText 82%, transparent)',
  },
  '.markedit-citation-editor-tooltip-url': {
    marginTop: '4px',
    fontFamily: 'ui-monospace, Menlo, monospace',
    fontSize: '11px',
    color: 'color-mix(in srgb, CanvasText 62%, transparent)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  '.markedit-citation-editor-tooltip-hint': {
    marginTop: '5px',
    fontSize: '11px',
    color: 'color-mix(in srgb, CanvasText 55%, transparent)',
  },
});

function createEditorTooltip(reference: EditorReference, hint: string): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'markedit-citation-editor-tooltip';

  const title = document.createElement('div');
  title.className = 'markedit-citation-editor-tooltip-title';
  title.textContent = `[${reference.label}]`;
  dom.append(title);

  if (reference.description.length > 0) {
    const text = document.createElement('div');
    text.className = 'markedit-citation-editor-tooltip-text';
    text.textContent = reference.description;
    dom.append(text);
  }

  if (reference.url !== undefined) {
    const url = document.createElement('div');
    url.className = 'markedit-citation-editor-tooltip-url';
    url.textContent = reference.url;
    dom.append(url);
  }

  const hintElement = document.createElement('div');
  hintElement.className = 'markedit-citation-editor-tooltip-hint';
  hintElement.textContent = hint;
  dom.append(hintElement);

  return dom;
}

function tooltipFor(
  reference: EditorReference,
  from: number,
  to: number,
  hint: string,
): Tooltip {
  return {
    pos: from,
    end: to,
    create: () => ({ dom: createEditorTooltip(reference, hint) }),
  };
}

function isValidOrigin(view: EditorView, origin: CitationOrigin): boolean {
  return view.state.sliceDoc(origin.from, origin.to) === `[${origin.label}]`;
}

function originFor(view: EditorView, parsed: EditorCitationDocument, label: string): EditorCitation | undefined {
  const saved = lastOriginByLabel.get(label);
  if (saved !== undefined && isValidOrigin(view, saved)) {
    return { label: saved.label, from: saved.from, to: saved.to };
  }
  return parsed.citations.find(citation => citation.label === label);
}

function recordNavigationOrigin(): void {
  try {
    const api = (window as unknown as {
      markeditNavigationHistory?: { recordOrigin?: () => void };
    }).markeditNavigationHistory;
    api?.recordOrigin?.();
  } catch {
    // MarkEdit Navigation History is an optional companion extension.
  }
}

function jumpToReferenceFrom(view: EditorView, citation: EditorCitation, reference: EditorReference): void {
  recordNavigationOrigin();
  lastOriginByLabel.set(reference.label, {
    label: citation.label,
    from: citation.from,
    to: citation.to,
  });
  lastJumpLabel = reference.label;
  view.dispatch({
    selection: EditorSelection.cursor(reference.labelFrom),
    effects: EditorView.scrollIntoView(reference.lineFrom, { y: 'center' }),
  });
  view.focus();
}

function jumpToOrigin(view: EditorView, origin: EditorCitation): void {
  recordNavigationOrigin();
  view.dispatch({
    selection: EditorSelection.cursor(origin.from),
    effects: EditorView.scrollIntoView(origin.from, { y: 'center' }),
  });
  view.focus();
}

function jumpBackFromReference(view: EditorView, reference: EditorReference): boolean {
  const parsed = parsedFor(view);
  const origin = originFor(view, parsed, reference.label);
  if (origin === undefined) {
    MarkEdit.playSystemBeep();
    return false;
  }
  jumpToOrigin(view, origin);
  return true;
}

function citationForElement(
  view: EditorView,
  parsed: EditorCitationDocument,
  element: HTMLElement,
  label: string,
  event: MouseEvent,
): EditorCitation | undefined {
  let pos: number | undefined;
  try {
    pos = view.posAtDOM(element, 0);
  } catch {
    pos = undefined;
  }
  if (pos !== undefined) {
    const fromDom = parsed.citations.find(citation => (
      citation.label === label && pos >= citation.from && pos <= citation.to
    )) ?? parsed.citations.find(citation => (
      citation.label === label && Math.abs(citation.from - pos as number) <= 2
    ));
    if (fromDom !== undefined) {
      return fromDom;
    }
  }

  const coords = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (coords === null) {
    return undefined;
  }
  return parsed.citations.find(citation => (
    citation.label === label && coords >= citation.from && coords <= citation.to
  ));
}

const citationClickHandler = EditorView.domEventHandlers({
  mousedown: (event, view) => {
    if (event.button !== 0 || !event.metaKey) {
      return false;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target === null) {
      return false;
    }

    const referenceElement = target.closest<HTMLElement>(`.${REF_CLASS}`);
    if (referenceElement !== null) {
      const label = referenceElement.dataset.citationRef;
      const reference = label === undefined ? undefined : parsedFor(view).referenceMap.get(label);
      if (reference !== undefined) {
        event.preventDefault();
        jumpBackFromReference(view, reference);
        return true;
      }
    }

    const linkElement = target.closest<HTMLElement>(`.${LINK_CLASS}`);
    if (linkElement === null) {
      return false;
    }
    const label = linkElement.dataset.citationLabel;
    if (label === undefined) {
      return false;
    }
    const parsed = parsedFor(view);
    const reference = parsed.referenceMap.get(label);
    if (reference === undefined) {
      return false;
    }
    const citation = citationForElement(view, parsed, linkElement, label, event);
    if (citation === undefined) {
      return false;
    }

    event.preventDefault();
    jumpToReferenceFrom(view, citation, reference);
    return true;
  },
});

function createEditorHoverTooltip(showTooltip: () => boolean): Extension {
  return hoverTooltip((view, pos, side) => {
    if (!showTooltip()) {
      return null;
    }
    const parsed = parsedFor(view);

    const citation = citationAt(parsed, pos, side);
    if (citation !== undefined) {
      const reference = parsed.referenceMap.get(citation.label);
      if (reference === undefined) {
        return null;
      }
      return tooltipFor(reference, citation.from, citation.to, '⌘-click to jump to reference');
    }

    const reference = referenceLabelAt(parsed, pos, side);
    if (reference !== undefined) {
      const hint = lastOriginByLabel.has(reference.label)
        ? '⌘-click to return to citation'
        : `⌘-click to jump to [${reference.label}] citation`;
      return tooltipFor(reference, reference.labelFrom, reference.labelTo, hint);
    }

    return null;
  }, {
    hoverTime: 250,
    hideOnChange: true,
  });
}

/** Reference entry that can be jumped to from the current cursor position. */
export function citationReferenceAtCursor(): EditorReference | undefined {
  const view = MarkEdit.editorView as EditorView | undefined;
  if (view === undefined) {
    return undefined;
  }
  const parsed = parsedFor(view);
  const citation = citationAtCursor(parsed, view.state.selection.main.head);
  return citation === undefined ? undefined : parsed.referenceMap.get(citation.label);
}

/** Whether the cursor is inside a reference entry or a previous jump can be reversed. */
export function canJumpBackToCitation(): boolean {
  return referenceEntryAtCursor() !== undefined || lastJumpLabel !== undefined;
}

function referenceEntryAtCursor(): EditorReference | undefined {
  const view = MarkEdit.editorView as EditorView | undefined;
  if (view === undefined) {
    return undefined;
  }
  const parsed = parsedFor(view);
  return referenceBlockAt(parsed, view.state.selection.main.head);
}

export function jumpToCitationReferenceAtCursor(): boolean {
  const view = MarkEdit.editorView as EditorView | undefined;
  if (view === undefined) {
    return false;
  }
  const parsed = parsedFor(view);
  const citation = citationAtCursor(parsed, view.state.selection.main.head);
  const reference = citation === undefined ? undefined : parsed.referenceMap.get(citation.label);
  if (citation === undefined || reference === undefined) {
    return false;
  }
  jumpToReferenceFrom(view, citation, reference);
  return true;
}

export function jumpBackToCitationAtCursor(): boolean {
  const view = MarkEdit.editorView as EditorView | undefined;
  if (view === undefined) {
    return false;
  }
  const parsed = parsedFor(view);
  const reference = referenceBlockAt(parsed, view.state.selection.main.head);
  if (reference !== undefined) {
    return jumpBackFromReference(view, reference);
  }
  if (lastJumpLabel === undefined) {
    return false;
  }
  const origin = originFor(view, parsed, lastJumpLabel);
  if (origin === undefined) {
    MarkEdit.playSystemBeep();
    return false;
  }
  jumpToOrigin(view, origin);
  return true;
}

export function closeEditorCitationTooltips(): void {
  const view = MarkEdit.editorView as EditorView | undefined;
  if (view !== undefined) {
    view.dispatch({ effects: closeHoverTooltips });
  }
}

export function editorCitationExtension(options: { showTooltip: () => boolean }): Extension {
  return [
    citationEditorTheme,
    citationDecorations,
    citationClickHandler,
    createEditorHoverTooltip(options.showTooltip),
  ];
}
