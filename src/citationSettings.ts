import { MarkEdit } from 'markedit-api';
import { readSettings, writeSettings } from './settingsFile';
import type { CitationLinkTarget } from './previewCitations';

/** settings.json namespace owned by this extension. */
export const SETTINGS_NAMESPACE = 'extension.markeditCitationLinks';
const TARGET_KEY = 'linkTarget';
const TOOLTIP_KEY = 'showTooltip';

export function normalizeCitationLinkTarget(value: unknown): CitationLinkTarget {
  return value === 'url' ? 'url' : 'reference';
}

function objectValue(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function userNamespace(): Record<string, unknown> {
  try {
    const settings = objectValue(MarkEdit.userSettings as unknown);
    return objectValue(settings[SETTINGS_NAMESPACE]);
  } catch {
    return {};
  }
}

let currentTarget: CitationLinkTarget = normalizeCitationLinkTarget(userNamespace()[TARGET_KEY]);
let currentShowTooltip: boolean = userNamespace()[TOOLTIP_KEY] !== false;
let listener: (() => void) | undefined;

export function citationLinkTarget(): CitationLinkTarget {
  return currentTarget;
}

export function citationShowTooltip(): boolean {
  return currentShowTooltip;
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
  await persist({ [TARGET_KEY]: next });
}

export async function setCitationShowTooltip(show: boolean): Promise<void> {
  if (show === currentShowTooltip) {
    return;
  }
  currentShowTooltip = show;
  listener?.();
  await persist({ [TOOLTIP_KEY]: show });
}

async function persist(fields: Record<string, unknown>): Promise<void> {
  const settings = await readSettings();
  if (settings === undefined) {
    return;
  }
  const namespace = objectValue(settings[SETTINGS_NAMESPACE]);
  settings[SETTINGS_NAMESPACE] = { ...namespace, ...fields };
  try {
    await writeSettings(settings);
  } catch (error) {
    console.error('[Citation Links] failed to save settings', error);
  }
}
