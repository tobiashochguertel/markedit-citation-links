export type CitationMatch = {
  label: string;
  start: number;
  end: number;
};

const CITATION_PATTERN = /\[([A-Za-z0-9][A-Za-z0-9_-]*)\]/g;
const REFERENCE_PATTERN = /^\s*\[([A-Za-z0-9][A-Za-z0-9_-]*)\]:\s+/;
const URL_PATTERN = /<?(https?:\/\/[^\s<>]+)>?/i;

/** Finds [label] citation tokens in a plain-text node. */
export function findCitationMatches(text: string): CitationMatch[] {
  const matches: CitationMatch[] = [];
  CITATION_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CITATION_PATTERN.exec(text)) !== null) {
    matches.push({
      label: match[1],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return matches;
}

/** Label of a reference list entry such as "[1]: Author ... <https://...>". */
export function referenceLabel(text: string): string | undefined {
  const match = REFERENCE_PATTERN.exec(text);
  return match ? match[1] : undefined;
}

/**
 * URL for a reference entry: the first rendered external link inside the entry
 * (MarkEdit-preview auto-links `<https://...>`), or a URL found in its text.
 */
export function extractReferenceUrl(hrefs: readonly string[], text: string): string | undefined {
  const href = hrefs.map(value => value.trim()).find(value => /^https?:\/\//i.test(value));
  if (href !== undefined) {
    return href;
  }
  const match = URL_PATTERN.exec(text);
  return match ? match[1] : undefined;
}

export function citationReferenceId(label: string): string {
  return `markedit-citation-ref-${label.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

/** Reference entry text without its leading "[label]: " prefix. */
export function referenceDescription(text: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`^\\s*\\[${escaped}\\]:\\s*`), '').trim();
}
