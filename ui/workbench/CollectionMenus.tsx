import {useEffect,useRef,type ReactNode} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {CollectionGlyph} from './collectionPresentation';
import {draftLabels,type DraftKind} from './collectionText';

export function CollectionMenu({label,trigger,children,primary=false}:{label:string;trigger:ReactNode;children:(close:()=>void)=>ReactNode;primary?:boolean}) {
 const el=useRef<HTMLDetailsElement>(null);
 function close(focus=true){
   if(!el.current)return;
   el.current.open=false;
   if(focus)el.current.querySelector('summary')?.focus({preventScroll:true});
 }
 useEffect(()=>{
   const outside=(event:PointerEvent)=>{if(el.current?.open && event.target instanceof Node && !el.current.contains(event.target))close(false);};
   document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
 },[]);
 return <details className={'qcl-menu'+(primary?' qcl-menu-primary':'')} ref={el} onKeyDown={event=>{
   if(event.key==='Escape' && el.current?.open){event.stopPropagation();close();}
 }}>
   <summary aria-label={label} title={label} className={primary?'qr-primary-action':undefined}>{trigger}</summary><div className="qcl-menu-body">{children(close)}</div>
 </details>;
}
export function CollectionAddMenu({onAdd,onNewFolder,onManageTags,onCompose}:{onCompose?:()=>void;onAdd:(kind:DraftKind)=>void;onNewFolder:()=>void;onManageTags:()=>void}){
 return <CollectionMenu label="添加资料" primary trigger={<><Icon name="plus" size={16}/>添加资料</>}>{close=><>
   {(Object.keys(draftLabels) as DraftKind[]).map(key=><button key={key} type="button" onClick={()=>{close();onAdd(key);}}>
     <Icon size={15} name={key==='place'?'map-pin':key==='link'?'link':key==='file'?'attachment':key==='grid'?'table':key==='highlight'?'bookmark':key==='html'?'external':key==='section'?'list-bullets':'pencil'}/>{draftLabels[key]}</button>)}
   <button type="button" className="qcl-menu-last" onClick={()=>{close();onNewFolder();}}><Icon name="folder" size={15}/>新建收藏夹</button>
   <button type="button" onClick={()=>{close();onManageTags();}}><CollectionGlyph name="tag" size={15}/>管理项目标签</button>
   {onCompose && <button type="button" onClick={()=>{close();onCompose();}}><Icon name="map" size={15}/>合成行程攻略</button>}
 </>}</CollectionMenu>;
}
