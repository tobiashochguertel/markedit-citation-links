import { MarkEdit } from 'markedit-api';
import {
  citationLinkTarget,
  onCitationLinkTargetChange,
  setCitationLinkTarget,
} from './src/citationSettings';
import { CitationLinker } from './src/previewCitations';

const linker = new CitationLinker(citationLinkTarget);
onCitationLinkTargetChange(() => linker.setTarget(citationLinkTarget()));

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
  ],
});
