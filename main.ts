import { MarkEdit } from 'markedit-api';
import {
  citationLinkTarget,
  citationShowTooltip,
  onCitationLinkTargetChange,
  setCitationLinkTarget,
  setCitationShowTooltip,
} from './src/citationSettings';
import { CitationLinker } from './src/previewCitations';
import {
  canJumpBackToCitation,
  citationReferenceAtCursor,
  closeEditorCitationTooltips,
  editorCitationExtension,
  jumpBackToCitationAtCursor,
  jumpToCitationReferenceAtCursor,
} from './src/editorCitationExtension';

const linker = new CitationLinker(citationLinkTarget, citationShowTooltip);
onCitationLinkTargetChange(() => {
  linker.setTarget(citationLinkTarget());
  linker.setShowTooltip(citationShowTooltip());
  if (!citationShowTooltip()) {
    closeEditorCitationTooltips();
  }
});

MarkEdit.addExtension(editorCitationExtension({ showTooltip: citationShowTooltip }));

function start(): void {
  linker.start();
  if (typeof MarkEdit.onEditorReady === 'function') {
    MarkEdit.onEditorReady(() => linker.refresh());
  }
}

if (document.body !== null) {
  start();
} else {
  window.addEventListener('DOMContentLoaded', start, { once: true });
}

MarkEdit.addMainMenuItem({
  title: 'Citation Links',
  children: [
    {
      title: 'Link to Reference Entry',
      state: () => ({ isSelected: citationLinkTarget() === 'reference' }),
      action: () => {
        void setCitationLinkTarget('reference');
      },
    },
    {
      title: 'Link to URL',
      state: () => ({ isSelected: citationLinkTarget() === 'url' }),
      action: () => {
        void setCitationLinkTarget('url');
      },
    },
    { separator: true },
    {
      title: 'Show Hover Preview',
      state: () => ({ isSelected: citationShowTooltip() }),
      action: () => {
        void setCitationShowTooltip(!citationShowTooltip());
      },
    },
    { separator: true },
    {
      title: 'Jump to Reference Entry',
      state: () => ({ isEnabled: citationReferenceAtCursor() !== undefined }),
      action: () => {
        jumpToCitationReferenceAtCursor();
      },
    },
    {
      title: 'Jump Back to Citation',
      state: () => ({ isEnabled: canJumpBackToCitation() }),
      action: () => {
        jumpBackToCitationAtCursor();
      },
    },
  ],
});
