import { MarkEdit } from 'markedit-api';
import { readSettings, writeSettings } from './settingsFile';
import type { CitationLinkTarget } from './previewCitations';

/** settings.json namespace owned by this extension. */
export const SETTINGS_NAMESPACE = 'extension.markeditCitationLinks';
const SETTING_KEY = 'linkTarget';

export function normalizeCitationLinkTarget(value: unknown): CitationLinkTarget {
  return value === 'url' ? 'url' : 'reference';
}

function objectValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function readInitialTarget(): CitationLinkTarget {
  try {
    const settings = objectValue(MarkEdit.userSettings as unknown);
    return normalizeCitationLinkTarget(objectValue(settings[SETTINGS_NAMESPACE])[SETTING_KEY]);
  } catch {
    return 'reference';
  }
}

let currentTarget: CitationLinkTarget = readInitialTarget();
let listener: (() => void) | undefined;

export function citationLinkTarget(): CitationLinkTarget {
  return currentTarget;
}

export function onCitationLinkTargetChange(callback: () => void): void {
  listener = callback;
}

export async function setCitationLinkTarget(target: CitationLinkTarget): Promise<void> {
  const next = normalizeCitationLinkTarget(target);
  if (next === currentTarget) {
    return;
  }
  currentTarget = next;
  listener?.();
  await persistTarget(next);
}

async function persistTarget(target: CitationLinkTarget): Promise<void> {
  const settings = await readSettings();
  if (settings === undefined) {
    return;
  }
  const namespace = objectValue(settings[SETTINGS_NAMESPACE]);
  settings[SETTINGS_NAMESPACE] = { ...namespace, [SETTING_KEY]: target };
  try {
    await writeSettings(settings);
  } catch (error) {
    console.error('[Citation Links] failed to save the link target', error);
  }
}
