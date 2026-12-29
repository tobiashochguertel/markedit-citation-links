import {
  extractReferenceUrl,
  findCitationMatches,
  referenceDescription,
} from './citations.ts';

export type EditorReference = {
  label: string;
  description: string;
  url: string | undefined;
  /** Start of the line containing the `[label]:` definition marker. */
  lineFrom: number;
  /** Start of the whole reference paragraph (first line). */
  blockFrom: number;
  /** End of the whole reference paragraph (exclusive). */
  blockTo: number;
  /** Range of the `[label]` marker at the start of the reference entry. */
  labelFrom: number;
  labelTo: number;
};

export type EditorCitation = {
  label: string;
  from: number;
  to: number;
};

export type EditorCitationDocument = {
  references: EditorReference[];
  referenceMap: Map<string, EditorReference>;
  citations: EditorCitation[];
};

type Line = {
  text: string;
  from: number;
  to: number;
};

const REFERENCE_START = /^(\s*)\[([A-Za-z0-9][A-Za-z0-9_-]*)\]:\s+/;
const FENCE_START = /^\s{0,3}(`{3,}|~{3,})/;

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let offset = 0;
  for (const raw of text.split('\n')) {
    const content = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    lines.push({ text: content, from: offset, to: offset + content.length });
    offset += raw.length + 1;
  }
  return lines;
}

function fencedLines(lines: readonly Line[]): boolean[] {
  const result = new Array<boolean>(lines.length).fill(false);
  let fenceChar: string | undefined;
  let fenceLength = 0;
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].text;
    if (fenceChar === undefined) {
      const match = FENCE_START.exec(text);
      if (match !== null) {
        fenceChar = match[1][0];
        fenceLength = match[1].length;
        result[index] = true;
      }
      continue;
    }

    result[index] = true;
    // A closing fence uses the same character, at least as many times, and has
    // no info string after it.
    const trimmed = text.replace(/^\s{0,3}/, '');
    let run = 0;
    while (trimmed[run] === fenceChar) run++;
    if (run >= fenceLength && trimmed.slice(run).trim().length === 0) {
      fenceChar = undefined;
      fenceLength = 0;
    }
  }
  return result;
}

/** Ranges of inline code spans (backtick delimited) on one line. */
export function inlineCodeRanges(text: string): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  let index = 0;
  while (index < text.length) {
    if (text[index] !== '`') {
      index++;
      continue;
    }
    let run = 0;
    while (text[index + run] === '`') run++;
    let cursor = index + run;
    let closed = false;
    while (cursor < text.length) {
      if (text[cursor] === '`') {
        let closeRun = 0;
        while (text[cursor + closeRun] === '`') closeRun++;
        if (closeRun === run) {
          ranges.push({ from: index, to: cursor + closeRun });
          index = cursor + closeRun;
          closed = true;
          break;
        }
        cursor += closeRun;
      } else {
        cursor++;
      }
    }
    if (!closed) {
      index += run;
    }
  }
  return ranges;
}

function inRanges(ranges: ReadonlyArray<{ from: number; to: number }>, start: number, end: number): boolean {
  return ranges.some(range => start < range.to && end > range.from);
}

/**
 * Parses editor source text into reference entries (`[1]: Author …`) and
 * matching citation tokens (`[1]`). Code fences, inline code spans, markdown
 * links/images and reference entries themselves are excluded from citations.
 */
export function parseEditorCitations(text: string): EditorCitationDocument {
  const lines = splitLines(text);
  const fenced = fencedLines(lines);
  const referenceLines = new Set<number>();
  const references: EditorReference[] = [];
  const referenceMap = new Map<string, EditorReference>();

  for (let index = 0; index < lines.length; index++) {
    if (fenced[index]) {
      continue;
    }
    const match = REFERENCE_START.exec(lines[index].text);
    if (match === null) {
      continue;
    }

    const leading = match[1].length;
    const label = match[2];
    let end = index + 1;
    while (end < lines.length
      && !fenced[end]
      && lines[end].text.trim().length > 0
      && REFERENCE_START.exec(lines[end].text) === null) {
      end++;
    }

    const blockLines = lines.slice(index, end).map(line => line.text.trim());
    const combined = blockLines.join(' ');
    const labelFrom = lines[index].from + leading;
    const reference: EditorReference = {
      label,
      description: referenceDescription(combined, label),
      url: extractReferenceUrl([], combined),
      lineFrom: lines[index].from,
      blockFrom: lines[index].from,
      blockTo: lines[end - 1].to,
      labelFrom,
      labelTo: labelFrom + `[${label}]`.length,
    };

    if (!referenceMap.has(label)) {
      references.push(reference);
      referenceMap.set(label, reference);
    }
    for (let lineIndex = index; lineIndex < end; lineIndex++) {
      referenceLines.add(lineIndex);
    }
    index = end - 1;
  }

  const citations: EditorCitation[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (fenced[index] || referenceLines.has(index)) {
      continue;
    }
    const line = lines[index];
    const code = inlineCodeRanges(line.text);
    for (const match of findCitationMatches(line.text)) {
      if (!referenceMap.has(match.label)) {
        continue;
      }
      if (inRanges(code, match.start, match.end)) {
        continue;
      }
      const before = match.start > 0 ? line.text[match.start - 1] : '';
      if (before === '!' || before === ']') {
        continue;
      }
      const after = match.end < line.text.length ? line.text[match.end] : '';
      if (after === '(' || after === '[') {
        continue;
      }
      citations.push({
        label: match.label,
        from: line.from + match.start,
        to: line.from + match.end,
      });
    }
  }

  return { references, referenceMap, citations };
}

/** Citation token under a document position (hover positions may be at either edge). */
export function citationAt(
  document: EditorCitationDocument,
  pos: number,
  side: 0 | -1 | 1 = 0,
): EditorCitation | undefined {
  const inside = document.citations.find(citation => pos >= citation.from && pos < citation.to);
  if (inside !== undefined) {
    return inside;
  }
  if (side <= 0) {
    return document.citations.find(citation => citation.to === pos);
  }
  return undefined;
}

/** Reference label marker (`[label]` in `[label]: …`) under a document position. */
export function referenceLabelAt(
  document: EditorCitationDocument,
  pos: number,
  side: 0 | -1 | 1 = 0,
): EditorReference | undefined {
  return document.references.find(reference => {
    if (pos >= reference.labelFrom && pos < reference.labelTo) {
      return true;
    }
    return side <= 0 && pos === reference.labelTo;
  });
}

/** Reference entry block under a document position (e.g. the cursor). */
export function referenceBlockAt(
  document: EditorCitationDocument,
  pos: number,
): EditorReference | undefined {
  return document.references.find(reference => pos >= reference.blockFrom && pos <= reference.blockTo);
}

/** Citation token touching a cursor position (inclusive on both sides). */
export function citationAtCursor(
  document: EditorCitationDocument,
  pos: number,
): EditorCitation | undefined {
  return document.citations.find(citation => pos >= citation.from && pos <= citation.to);
}
