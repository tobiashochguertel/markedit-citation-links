import test from 'node:test';
import assert from 'node:assert/strict';
import {
  citationReferenceId,
  extractReferenceUrl,
  findCitationMatches,
  referenceDescription,
  referenceLabel,
} from './citations.ts';

test('finds [1]-style citation tokens in text', () => {
  const text = 'API [1], [2], [4].';
  const matches = findCitationMatches(text);
  assert.deepEqual(matches.map(match => match.label), ['1', '2', '4']);
  assert.deepEqual(
    matches.map(match => text.slice(match.start, match.end)),
    ['[1]', '[2]', '[4]'],
  );
  assert.deepEqual(matches[0], { label: '1', start: 4, end: 7 });
});

test('supports alphanumeric labels and ignores empty brackets', () => {
  const text = 'see [note] and [] and [a_b-2]';
  const matches = findCitationMatches(text);
  assert.deepEqual(matches.map(match => match.label), ['note', 'a_b-2']);
  assert.deepEqual(
    matches.map(match => text.slice(match.start, match.end)),
    ['[note]', '[a_b-2]'],
  );
});

test('recognises reference list entries', () => {
  assert.equal(referenceLabel('[1]: Apple Inc. *Manage login items*. <https://example.com>'), '1');
  assert.equal(referenceLabel('  [ref-2]: text'), 'ref-2');
  assert.equal(referenceLabel('[1] no colon'), undefined);
  assert.equal(referenceLabel('body text [1]: not a reference'), undefined);
  assert.equal(referenceLabel('[1]:no space'), undefined);
});

test('extracts the reference URL from links or text', () => {
  assert.equal(
    extractReferenceUrl(['https://first.example/', 'https://second.example/'], 'text'),
    'https://first.example/',
  );
  assert.equal(
    extractReferenceUrl([], '2025-12-17. Retrieved from <https://support.apple.com/guide/deployment/web>'),
    'https://support.apple.com/guide/deployment/web',
  );
  assert.equal(extractReferenceUrl(['relative.md'], 'no url here'), undefined);
});

test('builds stable reference ids', () => {
  assert.equal(citationReferenceId('1'), 'markedit-citation-ref-1');
  assert.equal(citationReferenceId('note-2'), 'markedit-citation-ref-note-2');
});

test('strips the reference label prefix for tooltip text', () => {
  assert.equal(
    referenceDescription('[1]: Apple Inc. *Manage login items*. <https://example.com>', '1'),
    'Apple Inc. *Manage login items*. <https://example.com>',
  );
  assert.equal(referenceDescription('no prefix', '1'), 'no prefix');
  assert.equal(referenceDescription('[a+b]: text', 'a+b'), 'text');
});
