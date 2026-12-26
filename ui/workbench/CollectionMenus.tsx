import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {CollectionGlyph,FormatGlyph,formatsFor} from './collectionPresentation';
import type {ProjectCollectionItem} from './projectSpaceCollectionData';
import type {CollectionFolder} from '../../src/data/projectCollectionIndex';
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
   <summary aria-label={label}>{trigger}</summary><div className="qcl-menu-body">{children(close)}</div>
 </details>;
}
export function CollectionAddMenu({onAdd,onNewFolder,onManageTags}:{onAdd:(kind:DraftKind)=>void;onNewFolder:()=>void;onManageTags:()=>void}){
 return <CollectionMenu label="添加资料" primary trigger={<><Icon name="plus" size={16}/>添加资料<Icon name="chevron-down" size={12}/></>}>{close=><>
   {(Object.keys(draftLabels) as DraftKind[]).map(key=><button key={key} type="button" onClick={()=>{close();onAdd(key);}}>
     <Icon size={15} name={key==='place'?'pin':key==='link'?'link':key==='file'?'attachment':key==='grid'?'table':key==='highlight'?'bookmark':key==='html'?'external':key==='section'?'list-bullets':'pencil'}/>{draftLabels[key]}</button>)}
   <button type="button" className="qcl-menu-last" onClick={()=>{close();onNewFolder();}}><Icon name="folder" size={15}/>新建收藏夹</button>
   <button type="button" onClick={()=>{close();onManageTags();}}><CollectionGlyph name="tag" size={15}/>管理项目标签</button>
 </>}</CollectionMenu>;
}

type FolderChoice=Pick<CollectionFolder,'id'|'name'|'icon'> & {items:ProjectCollectionItem[]};
export function CollectionSearch({value,onChange,folders,items,onFolder,onItem}:{
 value:string;onChange:(s:string)=>void;folders:FolderChoice[];items:ProjectCollectionItem[];onFolder:(id:string)=>void;onItem:(item:ProjectCollectionItem)=>void;
}){
 const [open,setOpen]=useState(false),[expanded,setExpanded]=useState<string>(),[active,setActive]=useState(-1);
 const ref=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null),id=useId();
 useEffect(()=>{
   const outside=(e:PointerEvent)=>{if(e.target instanceof Node && !ref.current?.contains(e.target))setOpen(false);};
   document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
 },[]);
 const folderMatches=folders.filter(folder=>folder.name.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase())).slice(0,3);
 const rows:{id:string;name:string;meta:string;icon:ReactNode;run:()=>void;group?:FolderChoice;child?:boolean}[]=[];
 folderMatches.forEach(folder=>{
   rows.push({id:'folder/'+folder.id,name:folder.name,meta:folder.items.length+' 份资料',icon:<CollectionGlyph name={folder.icon} size={16}/>,run:()=>onFolder(folder.id),group:folder});
   if(expanded===folder.id)folder.items.slice(0,4).forEach(item=>rows.push({id:folder.id+'/'+item.id,name:item.title,meta:formatsFor(item).join(' · '),icon:<FormatGlyph format={formatsFor(item)[0]}/>,run:()=>onItem(item),child:true}));
 });
 items.slice(0,5).forEach(item=>rows.push({id:item.id,name:item.title,meta:formatsFor(item).join(' · '),icon:<FormatGlyph format={formatsFor(item)[0]}/>,run:()=>onItem(item)}));
 function select(i:number){if(rows[i]){setOpen(false);rows[i].run();}}
 return <div ref={ref} className="qcl-autocomplete" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
   <label className="qsc-search"><Icon name="search" size={16}/><input ref={input} role="combobox" aria-controls={id} aria-expanded={open} aria-autocomplete="list"
     aria-activedescendant={open&&rows[active]?id+'-'+active:undefined} type="search" aria-label="搜索项目资料" placeholder="搜索收藏夹和资料" value={value}
     onFocus={()=>setOpen(true)} onChange={e=>{onChange(e.target.value);setOpen(true);setActive(-1);setExpanded(undefined);}}
     onKeyDown={e=>{
       if(e.key==='Escape'){setOpen(false);return;}
       if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(i=>!rows.length?-1:i<0?(e.key==='ArrowDown'?0:rows.length-1):(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length);return;}
       if(e.key==='Enter'&&open&&active>=0){e.preventDefault();select(active);}
     }}/></label>
   {open&&<div className="qcl-suggestions" role="listbox" id={id} aria-label="搜索建议">
     {rows.map((row,i)=><div key={row.id} className="qcl-suggestion" data-child={row.child||undefined} data-active={active===i||undefined}>
       <button id={id+'-'+i} type="button" role="option" aria-selected={active===i} onClick={()=>select(i)}>{row.icon}<span><strong>{row.name}</strong><small>{row.meta}</small></span></button>
       {row.group && row.group.items.length>0 && <button className="qcl-expand" type="button" aria-label={'展开 '+row.name} aria-expanded={expanded===row.group.id}
         onClick={()=>{setActive(-1);setExpanded(expanded===row.group!.id?undefined:row.group!.id);}}><Icon name="chevron-down" size={13}/></button>}
     </div>)}{!rows.length&&<div className="qcl-no-match">没有找到匹配的收藏夹或资料</div>}
   </div>}
 </div>;
}
