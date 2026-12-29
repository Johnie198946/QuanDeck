import type { ReactNode } from 'react';
import { DirectorySearch } from '../../src/components/ui/DirectorySearch';
import { Icon } from '../../src/components/ui/Icon';
import { MediaRowButton } from '../../src/components/ui/MediaRowButton';
import {collectionPlace,collectionStop} from './collectionPlace';
import {PlaceThumb} from './map/PlaceVisual';
import { collectionCopy } from '../../src/data/collectionCopy';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { FormatGlyph, formatsFor, materialFormat } from './collectionPresentation';
import type { ProjectCollectionItem } from './projectSpaceCollectionData';

export type CollectionPreviewMode = 'cards' | 'notes';

interface Props {
  title?: string;
  mode: CollectionPreviewMode;
  onPreview: (mode: CollectionPreviewMode) => void;
  children: ReactNode;
  folder?: string;
  onBack: () => void;
  folderMenu?: ReactNode;
  query: string;
  onQuery: (query: string) => void;
  onFirst: () => void;
  onEnter: () => void;
  hasItems: boolean;
}

export function CollectionPreviewHeader({title,mode,onPreview,children,folder,onBack,folderMenu,query,onQuery,onFirst,onEnter,hasItems}: Props) {
  const Heading = title ? 'h1' : 'h3';
  return <header className="qsc-preview-toolbar">
    <div className="qsc-heading-start">
      {folder && <button type="button" className="qsc-icon-action" aria-label="返回全部资料" title="返回全部资料" onClick={onBack}><Icon name="chevron-left" size={18}/></button>}
      {(title || folder) && <Heading tabIndex={-1} title={folder} className="qsc-preview-title">{folder || title}</Heading>}
      {folderMenu}
    </div>
    {hasItems && <>
      <DirectorySearch label="搜索项目资料" placeholder={folder?'搜索夹内资料':'搜索资料或收藏夹'} value={query} onChange={onQuery} onNext={onFirst} onEnter={onEnter}/>
      <div className="qsc-preview-modes qd-header-controls" role="group" aria-label="资料预览方式">
        <button type="button" title="卡片预览" aria-label="卡片预览" aria-pressed={mode==='cards'} onClick={()=>onPreview('cards')}><Icon name="grid" size={15}/></button>
        <button type="button" title="笔记预览" aria-label="笔记预览" aria-pressed={mode==='notes'} onClick={()=>onPreview('notes')}><Icon name="list-bullets" size={16}/></button>
      </div>
    </>}
    <div className="qsc-preview-actions">{children}</div>
  </header>;
}

export function CollectionRow({item, insight, selected, onOpen}:{
  item: ProjectCollectionItem; insight?: string; selected?: boolean; onOpen: ()=>void;
}) {
  const copy=collectionCopy(item);
  const format=formatsFor(item)[0];
  const map=item.tripMap;
  const link=map&&!map.to&&collectionPlace(item.text);
  const point=link&&collectionStop(link.url,map?.from);
  const excerpt=insight || copy.summary || (point?[point.locationType,point.address].filter(Boolean).join(' · ')||'地图地点':
    !['HTML','表格'].includes(format) && resultExcerpt(item.text,150));
  const detail=excerpt && excerpt!==copy.title ? excerpt : [materialFormat(item),item.noteTitle].filter(Boolean).join(' · ');
  return <MediaRowButton className="qsc-row" aria-current={selected||undefined} onClick={onOpen}
    aria-label={copy.title} thumbnail={<span className="qsc-row-icon">{point?<PlaceThumb place={point} option/>:<FormatGlyph format={format} item={item}/>}</span>}
    trailing={<Icon name="chevron-right" size={14}/>}>
    <span className="qsc-row-copy"><strong title={copy.title}>{copy.title}</strong><small>{detail}</small></span>
  </MediaRowButton>;
}
