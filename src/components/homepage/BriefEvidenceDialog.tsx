import { useId } from 'react';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { createPortal } from 'react-dom';
import { Icon } from '../ui/Icon';
import { briefDate, evidenceLabels } from './BriefTaskTrail';
import type { BriefEvidence } from '../../data/projections/projectBriefs';

export function BriefEvidenceDialog({entry, onClose, onLocate}: {
  entry: BriefEvidence;
  onClose: () => void;
  onLocate: () => void;
}) {
  const titleId = useId();
  const destination = entry.noteId ? '打开原笔记' : entry.taskId ? '打开关联任务' : '打开所属项目';
  return createPortal(<ModalDialog className="qhb-dialog" aria-labelledby={titleId} onDismiss={onClose}>
    <header><div><span className="qhb-context">{entry.projectName || '帮你记'} · {evidenceLabels[entry.kind]}</span>
      <h2 id={titleId}>{entry.title}</h2><p>{briefDate(entry.at)}</p></div>
      <DialogCloseButton className="qd-icon-btn" label="关闭记录" size={16} onClick={onClose} autoFocus/></header>
    <div className="qhb-detail-body"><blockquote><p>{entry.text}</p></blockquote></div>
    <footer className="qhb-detail-actions"><button type="button" className="qp-btn" onClick={onLocate}>{destination}<Icon name="arrow-right" size={13}/></button></footer>
  </ModalDialog>, document.body);
}
