# markedit-citation-links

Turn `[1]`-style citations in [MarkEdit](https://github.com/MarkEdit-app/MarkEdit)'s rendered preview and source editor into links.

Documents that keep a literature-style reference list at the bottom, such as:

```markdown
… register themselves as login items through the `SMAppService` API [1], [2], [4].

## References

[1]: Apple Inc. *Manage login items and background tasks on Mac*. … <https://support.apple.com/…>
[2]: Howard Oakley. *Manage Login and Background items*. … <https://eclecticlight.co/…>
```

render the `[1]`, `[2]` tokens as plain text in MarkEdit-preview: the `[1]: Author … <url>` lines are
not valid Markdown link reference definitions, so the Markdown parser has nothing to link them to. This extension
linkifies those tokens in both views without changing the source format.

## Behaviour

### Preview

- Every `[label]` in the preview whose matching `[label]: …` reference entry exists becomes a link.
- Reference entries are marked with an id (`markedit-citation-ref-<label>`) and a `data-markedit-citation-ref`
  attribute.
- Two link targets (choose in **Extensions → Citation Links**, or in `settings.json`):

  | Setting            | Link goes to                                                                                          |
  | ------------------ | ----------------------------------------------------------------------------------------------------- |
  | `reference` (default) | The `[label]: …` reference entry at the bottom. Clicking scrolls the preview to it and flashes it. |
  | `url`              | The URL inside the reference entry (first external link or `<https://…>`), opened in the browser.      |

  ```json
  {
    "extension.markeditCitationLinks": {
      "linkTarget": "reference",
      "showTooltip": true
    }
  }
  ```

- **Hover preview** (default on): hovering or focusing a citation link shows a tooltip with the reference entry's text,
  its URL and what clicking does. Turn it off via **Extensions → Citation Links → Show Hover Preview** or
  `"showTooltip": false`.

- Text inside inline code, code blocks, existing links, and the reference entries themselves is left alone.
- The preview is re-rendered by MarkEdit-preview on edits; a `MutationObserver` re-applies the links automatically.
- Works in side-by-side and preview-only modes, with any preview theme, and with the
  [Bidirectional Preview Sync](https://github.com/Nigelw/MarkEdit-bidirectional-preview-sync) extension (jumping to a
  reference also scrolls the editor to the corresponding source line).

### Source editor

- Matching `[label]` citation tokens and the `[label]` markers of reference entries get a dotted underline, using
  CodeMirror decorations; code blocks, inline code, markdown links/images and reference entries are skipped.
- **⌘-click** a citation token (`[1]`) to jump to its `[label]: …` reference block (cursor on the reference label,
  centered in the editor).
- **⌘-click** the `[label]` marker of a reference entry to jump back to the citation you came from, or to the first
  occurrence of that citation when no jump was recorded yet.
- Hovering a citation token or a reference label shows the same tooltip (reference text, URL, and a hint such as
  `⌘-click to jump to reference` or `⌘-click to return to citation`). The shared `showTooltip` setting applies here too.
- Menu commands under **Extensions → Citation Links**: **Jump to Reference Entry** (cursor on a citation) and
  **Jump Back to Citation** (cursor in a reference entry, or back to the last jump).
- When the companion [Navigation History](https://github.com/tobiashochguertel/markedit-navigation-history) extension is
  installed, every citation jump records its origin there, so Navigation History's Back/Forward shortcuts return to the
  citation you came from (and revisit the reference).

## Install

In MarkEdit, open **Extensions → Actions → Install from URL…** and paste:

```
https://github.com/tobiashochguertel/markedit-citation-links/releases/download/v0.3.1/markedit-citation-links.js
```

Restart MarkEdit when it asks. To install by hand, save that file as:

```
~/Library/Containers/app.cyan.markedit/Data/Documents/scripts/markedit-citation-links.js
```

## Build

```bash
npm install
npm test
npm run typecheck
npm run build
```

The build copies `dist/markedit-citation-links.js` to:

```
~/Library/Containers/app.cyan.markedit/Data/Documents/scripts/
```

Quit MarkEdit and open it again. `npm run build:check` builds without copying.
