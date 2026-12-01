import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { InspirationNode } from '../../src/data/inspirationCanvas';
import type { CanvasDatasetSource } from '../../src/data/canvasDataset';
import type { CanvasView } from '../../src/components/knowledge/InspirationStage';
import { CanvasResultPreview } from '../../src/components/knowledge/CanvasResultContent';
import { InlineCardTitle } from '../../src/components/knowledge/CanvasCardControls';
import { DeferredNoteImage } from '../../src/components/knowledge/NoteThumbnail';
import { isNotePicture } from '../../src/components/knowledge/noteDraft';
import { plainNoteBody } from '../../src/components/knowledge/NoteWriter';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { menuOffset, menuSide, menuSpace } from './menuPosition';
import './workflow-node-face.css';

export function workflowKind(node:InspirationNode) {
  if (node.resultCard) return 'result';
  if (node.dataset) return 'dataset';
  if (node.methodCall || node.configuration || node.idea?.method) return 'method';
  if (node.idea?.reference) return 'reference';
  return 'text';
}

export function WorkflowNodeActions({title, rename, remove, open, settings}:{
  title:string; rename:(original:string,next:string)=>Promise<boolean>;
  remove:()=>void; open:()=>void; settings:boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [menuOpen,setMenuOpen] = useState(false);
  const close = (restore:boolean) => {
    setMenuOpen(false);
    if (restore) trigger.current?.focus({preventScroll:true});
  };
  useEffect(()=>{
    if (!menuOpen) return;
    menu.current?.querySelector('button')?.focus({preventScroll:true});
    function outside(e:Event) {
      if (!(e.target instanceof Node) || menu.current?.contains(e.target) || trigger.current?.contains(e.target)) return;
      // The native inline title saves on blur. Keep failed or pending edits mounted.
      if (menu.current?.querySelector('[data-canvas-unsaved]')) {
        requestAnimationFrame(()=>{
          if (!menu.current?.querySelector('[data-canvas-unsaved]')) setMenuOpen(false);
        });
      } else setMenuOpen(false);
    }
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside,true);
    return () => {
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside,true);
    };
  },[menuOpen]);
  useLayoutEffect(()=>{
    if (!menuOpen || !trigger.current || !menu.current) return;
    const anchor=trigger.current, panel=menu.current;
    const place = () => {
      const space=menuSpace(anchor);
      const border=panel.offsetHeight-panel.clientHeight;
      const side=menuSide(space,panel.scrollHeight+border);
      panel.style.maxHeight=(side==='above'?space.above:space.below)+'px';
      const offset=menuOffset(space,panel.offsetWidth,panel.offsetHeight,side);
      panel.style.left=offset.left+'px';
      panel.style.top=offset.top+'px';
      panel.dataset.side=side;
    };
    place();
    const resize=new ResizeObserver(place);
    resize.observe(anchor);
    for(const child of panel.children)resize.observe(child);
    // Canvas movement can animate the anchor's position without resizing its box.
    let frame=0;
    let previous=anchor.getBoundingClientRect();
    const track=()=>{
      const rect=anchor.getBoundingClientRect();
      if (rect.left!==previous.left || rect.top!==previous.top || rect.width!==previous.width || rect.height!==previous.height) {
        previous=rect;
        place();
      }
      frame=requestAnimationFrame(track);
    };
    frame=requestAnimationFrame(track);
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    window.visualViewport?.addEventListener('resize',place);
    window.visualViewport?.addEventListener('scroll',place);
    return ()=>{
      resize.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize',place);
      window.removeEventListener('scroll',place,true);
      window.visualViewport?.removeEventListener('resize',place);
      window.visualViewport?.removeEventListener('scroll',place);
    };
  },[menuOpen]);
  return <div className="qw-node-tools" data-card-action>
    {settings && <button aria-label={'设置「'+title+'」'} title="设置" onClick={open}><Icon name="sliders" size={14}/></button>}
    <button title="更多操作" aria-label={'更多操作「'+title+'」'} aria-expanded={menuOpen} aria-controls={menuOpen?id:undefined}
      ref={trigger} onClick={()=>menuOpen ? close(true) : setMenuOpen(true)}><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/>
      </svg></button>
    {menuOpen && createPortal(<div ref={menu} id={id} role="group" data-card-action aria-label={'卡片操作「'+title+'」'} className="qw-node-menu"
      onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();close(true);}}}>
      <div className="qw-node-rename"><Icon name="pencil" size={14}/><InlineCardTitle title={title} rename={async(original,next)=>{
        const ok=await rename(original,next);
        if(ok)close(true);
        return ok;
      }}/></div>
      <button type="button" onClick={()=>{close(true);remove();}} aria-label={'删除「'+title+'」'}><Icon name="trash" size={14}/>删除卡片</button>
    </div>,trigger.current?.closest('.qd-flow-workbench') || document.body)}
  </div>;
}

function datasetSource(source:CanvasDatasetSource, views:Map<string,CanvasView>):[IconName,string] {
  switch(source.kind) {
    case 'file': return [isNotePicture(source.file)?'picture':'attachment',source.file.name];
    case 'link': return ['link',source.url];
    case 'text': return ['list-bullets',source.text];
    case 'structured': return ['table',source.fileName || source.text];
    case 'note': return ['pencil',views.get(source.noteId)?.title || '笔记已移除'];
  }
}

export function WorkflowNodeFace({node,views,fields,running,open}:{
  node:InspirationNode; views:Map<string,CanvasView>; fields:[string,string][]; running:boolean; open:()=>void;
}) {
  const note=views.get(node.noteId)?.note;
  const reference=node.idea?.reference;
  const kind=workflowKind(node);
  const fileSource=node.dataset?.sources.find(source=>source.kind==='file' && isNotePicture(source.file));
  const picture=fileSource?.kind==='file' ? fileSource.file :
    reference && 'file' in reference && isNotePicture(reference.file) ? reference.file : note?.attachments.find(isNotePicture);
  const body=node.idea?.detail || note?.body || node.configuration?.requirements || '';
  const action=kind==='dataset'?'编辑资料':kind==='result'?'查看结果':kind==='method'?'配置节点':'';
  return <>
    <div className={'qw-node-content qw-node-'+kind}>
      {picture && <figure className="qw-node-picture"><DeferredNoteImage noteId={note?.id || node.noteId} file={picture} alt={picture.name}/></figure>}
      {node.resultCard ? <CanvasResultPreview card={node.resultCard} running={running}/> :
        node.dataset ? node.dataset.sources.length ? <ul className="qw-node-sources">{node.dataset.sources.slice(0,4).map(source=>{
          const [icon,name]=datasetSource(source,views);
          return <li key={source.id}><Icon name={icon} size={14}/><span title={name}>{name}</span></li>;
        })}</ul> : <span className="qw-node-placeholder"><Icon name="folder" size={24}/>尚未添加资料</span> :
        kind==='method' && fields.length ? <dl className="qw-node-fields">{fields.map(([label,value])=><div key={label}><dt>{label}</dt><dd title={value}>{value}</dd></div>)}</dl> :
        picture && !body ? null : <p className="qw-node-prose">{body ? plainNoteBody(body) : reference && 'url' in reference ? reference.url : reference && 'file' in reference ? reference.file.name : '点击卡片编辑'}</p>}
    </div>
    {action && <div className="qw-node-footer"><button data-card-action type="button" onClick={open}>{action}</button></div>}
  </>;
}
