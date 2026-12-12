import type { ReactNode } from 'react';

export type CollectionPreviewMode = 'cards' | 'notes';

interface Props {
  title?: string;
  mode?: CollectionPreviewMode;
  onPreview: (mode: CollectionPreviewMode) => void;
  children: ReactNode;
  section?: boolean;
}

export function CollectionPreviewHeader({title, mode, onPreview, children, section}: Props) {
  const Heading = section ? 'h2' : 'h1';
  return <header className={(title ? 'qsc-preview-toolbar' : 'qsc-embedded-toolbar')+' qd-centered-header'}>
    {title && <div className="qsc-heading-start qd-header-start">
      <Heading className="qsc-preview-title">{title}</Heading>
    </div>}
    <div className="qsc-preview-modes qd-header-center qd-header-controls" role="group" aria-label="资料预览方式">
      <button type="button" aria-pressed={mode === undefined ? undefined : mode === 'cards'} onClick={() => onPreview('cards')}>卡片预览</button>
      <button type="button" aria-pressed={mode === undefined ? undefined : mode === 'notes'} onClick={() => onPreview('notes')}>笔记预览</button>
    </div>
    <div className="qsc-preview-actions qd-header-end">{children}</div>
  </header>;
}
