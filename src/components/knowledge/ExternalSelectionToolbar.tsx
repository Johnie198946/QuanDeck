import { desktopHost } from '../../integration/desktop';
import { Icon } from '../ui/Icon';
import './note-selection.css';
import '../../../ui/workbench/selection-prompt-review.css';

export function ExternalSelectionToolbar() {
  return <div className="qd-notes-shell qd-external-selection-toolbar">
    <div data-review-prompt><div className="qd-passage-actions" role="toolbar" aria-label="端外选段操作">
      <button type="button" className="qd-passage-trigger" onMouseDown={event => event.preventDefault()}
        onClick={() => void desktopHost()?.collectExternalToolbar?.()}>
        <Icon name="bookmark" size={15}/><span>收藏到笔记</span>
      </button>
    </div></div>
  </div>;
}
