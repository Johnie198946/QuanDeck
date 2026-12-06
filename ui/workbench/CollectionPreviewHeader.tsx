import type { ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';

export type CollectionPreviewMode = 'cards' | 'notes';

interface Props {
  title?: string;
  mode?: CollectionPreviewMode;
  onBack?: () => void;
  onPreview: (mode: CollectionPreviewMode) => void;
  children: ReactNode;
  section?: boolean;
}

export function CollectionPreviewHeader({title, mode, onPreview, onBack, children, section}: Props) {
  const Heading = section ? 'h2' : 'h1';
  return <header className={title ? 'qsc-preview-toolbar' : 'qsc-embedded-toolbar'}>
    {title && <div className="qsc-heading-start">
      {onBack && <button type="button" className="qsc-project-back" aria-label="返回项目总览" title="返回项目总览" onClick={onBack}><Icon name="chevron-left" size={17}/></button>}
      <Heading className="qsc-preview-title">{title}</Heading>
    </div>}
    <div className="qsc-preview-modes" role="group" aria-label="资料预览方式">
      <button type="button" aria-pressed={mode === undefined ? undefined : mode === 'cards'} onClick={() => onPreview('cards')}>卡片预览</button>
      <button type="button" aria-pressed={mode === undefined ? undefined : mode === 'notes'} onClick={() => onPreview('notes')}>笔记预览</button>
    </div>
    <div className="qsc-preview-actions">{children}</div>
  </header>;
}
