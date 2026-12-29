import test from 'node:test';
import assert from 'node:assert/strict';
import {
  citationAt,
  citationAtCursor,
  inlineCodeRanges,
  parseEditorCitations,
  referenceBlockAt,
  referenceLabelAt,
} from './editorCitations.ts';

const sample = [
  'Text with [1] and [2] and [ref-2] and [missing].',
  '',
  '`[1]` inline code and [1](https://example.com) link and ![1] image and [text][1].',
  '',
  '```md',
  '[1] inside fence',
  '```',
  '',
  '## References',
  '',
  '[1]: Apple Inc. *Manage items*. 2025-12-17.',
  '2025-12-17. Retrieved from <https://support.apple.com/x>',
  '',
  '[2]: Howard Oakley. <https://eclecticlight.co/y>',
  '',
  '[ref-2]: Multi',
  'line description <https://example.com/z>',
].join('\n');

test('parses reference entries including multi-line paragraphs and URLs', () => {
  const doc = parseEditorCitations(sample);
  assert.deepEqual(doc.references.map(reference => reference.label), ['1', '2', 'ref-2']);
  assert.deepEqual(doc.references.map(reference => reference.url), [
    'https://support.apple.com/x',
    'https://eclecticlight.co/y',
    'https://example.com/z',
  ]);
  assert.equal(
    doc.references[0].description,
    'Apple Inc. *Manage items*. 2025-12-17. 2025-12-17. Retrieved from <https://support.apple.com/x>',
  );
  assert.equal(doc.references[2].description, 'Multi line description <https://example.com/z>');
  for (const reference of doc.references) {
    assert.equal(sample.slice(reference.labelFrom, reference.labelTo), `[${reference.label}]`);
    assert.equal(sample.slice(reference.labelFrom, reference.labelFrom + reference.label.length + 3), `[${reference.label}]:`);
  }
});

test('finds citation tokens outside code, links, images, fences and reference entries', () => {
  const doc = parseEditorCitations(sample);
  assert.deepEqual(doc.citations.map(citation => citation.label), ['1', '2', 'ref-2']);
  assert.deepEqual(
    doc.citations.map(citation => sample.slice(citation.from, citation.to)),
    ['[1]', '[2]', '[ref-2]'],
  );
  assert.equal(doc.citations[0].from, sample.indexOf('[1]'));
});

test('marks inline code spans with matching backtick runs', () => {
  assert.deepEqual(inlineCodeRanges('a `code [1]` b'), [{ from: 2, to: 12 }]);
  assert.deepEqual(inlineCodeRanges('a ``code `x` [1]`` b'), [{ from: 2, to: 18 }]);
  assert.equal('a ``code `x` [1]`` b'.slice(2, 18), '``code `x` [1]``');
  assert.deepEqual(inlineCodeRanges('unmatched `code [1]'), []);
  assert.deepEqual(inlineCodeRanges('no code'), []);
});

test('resolves citation, reference label and reference block positions', () => {
  const doc = parseEditorCitations(sample);
  const first = doc.citations[0];
  assert.equal(citationAt(doc, first.from)?.label, '1');
  assert.equal(citationAt(doc, first.to - 1)?.label, '1');
  assert.equal(citationAt(doc, first.to, -1)?.label, '1');
  assert.equal(citationAt(doc, first.to, 1), undefined);
  assert.equal(citationAtCursor(doc, first.to)?.label, '1');
  assert.equal(citationAt(doc, sample.indexOf('inside fence')), undefined);

  const ref = doc.referenceMap.get('1');
  assert.ok(ref);
  assert.equal(referenceLabelAt(doc, ref.labelFrom)?.label, '1');
  assert.equal(referenceLabelAt(doc, ref.labelFrom - 1), undefined);
  assert.equal(referenceLabelAt(doc, ref.blockTo - 1), undefined);
  assert.equal(referenceBlockAt(doc, ref.blockTo - 1)?.label, '1');
  assert.equal(referenceBlockAt(doc, ref.blockTo + 1), undefined);
  assert.equal(referenceBlockAt(doc, ref.lineFrom)?.label, '1');
});
