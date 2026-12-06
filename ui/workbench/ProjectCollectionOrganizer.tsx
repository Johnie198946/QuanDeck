import {previewTitle} from './previewText';
import { useState, type FormEvent } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { collectionIcons, tagColors, type CollectionFolder, type CollectionTag, type ProjectCollectionIndex } from '../../src/data/projectCollectionIndex';
import type { Snapshot } from '../../src/data/types';
import { CollectionGlyph, FormatGlyph, formatsFor, iconNames } from './collectionPresentation';
import {CollectionTextPreview} from './CollectionTextPreview';
import { CollectionDialog } from './ProjectCollectionDialog';
import { ProjectCollectionFileSample } from './ProjectCollectionFileSample';
import { collectionFile, fileCollectionMaterial, fileFolderMaterials, materialMembership, saveCollectionEntry, type ProjectCollectionItem } from './projectSpaceCollectionData';

export const allMaterials='@all', unfiledMaterials='@unfiled';
type Project=Snapshot['project'];
type FolderCard=CollectionFolder & {items:ProjectCollectionItem[];builtin?:boolean};
export type OrganizerPanel =
  | {mode:'folder';entry?:CollectionFolder}
  | {mode:'tag';entry?:CollectionTag}
  | {mode:'tags'}
  | {mode:'items';folder:CollectionFolder}
  | {mode:'file';item:ProjectCollectionItem};

const colorNames={gray:'灰',blue:'蓝',green:'绿',amber:'琥珀',plum:'紫'};
const toggle=(keys:string[],key:string)=>keys.includes(key)?keys.filter(item=>item!==key):[...keys,key];
export function TagChip({tag}:{tag:CollectionTag}) {
  return <span className="qcf-tag" data-color={tag.color}><CollectionGlyph name={tag.icon} size={12}/>{tag.name}</span>;
}

export function CollectionFolderCard({folder,tags,projectId,onOpen,onEdit}:{folder:FolderCard;tags:CollectionTag[];projectId:string;onOpen:()=>void;onEdit?:()=>void}) {
  const samples=folder.items.slice(0,3);
  return <li className="qcf-folder" data-folder-id={folder.id}>
    <div className="qcf-mosaic" data-count={samples.length} aria-hidden="true">
      {samples.length?samples.map(item=>{
        const file=item.files?.[0],format=formatsFor(item)[0];
        return <div className="qcf-mosaic-tile" key={item.id}>
          <div className="qcf-tile-heading"><FormatGlyph format={format}/><strong title={item.title}>{previewTitle(item.title)}</strong></div>
          {file?<ProjectCollectionFileSample source={collectionFile(projectId,item,file)}/>:<CollectionTextPreview text={item.text} quote={!!item.quoteId} title={item.title} sample/>}
        </div>;
      }):<CollectionGlyph name={folder.icon} size={32}/>}
    </div>
    <div className="qcf-folder-copy">
      <button type="button" className="qcf-folder-open" onClick={onOpen} aria-label={'打开收藏夹 '+folder.name}>
        <CollectionGlyph name={folder.icon} size={18}/><strong title={folder.name}>{previewTitle(folder.name)}</strong></button>
      <div className="qcf-folder-meta"><span>{folder.items.length} 份资料</span>{tags.slice(0,2).map(tag=><TagChip key={tag.id} tag={tag}/>)}{tags.length>2 && <small>+{tags.length-2}</small>}</div>
    </div>
    {onEdit && <button type="button" className="qcf-folder-edit" aria-label={'编辑收藏夹 '+folder.name} title="编辑收藏夹" onClick={onEdit}><Icon name="pencil" size={14}/></button>}
  </li>;
}

function EntryDialog({panel,project,index,onClose,onSaved}:{panel:Extract<OrganizerPanel,{mode:'folder'|'tag'}>;project:Project;index:ProjectCollectionIndex;onClose:()=>void;onSaved:()=>void}) {
  const original=panel.entry;
  const [name,setName]=useState(original?.name??''),[icon,setIcon]=useState(original?.icon??(panel.mode==='folder'?'folder':'tag'));
  const [color,setColor]=useState(panel.mode==='tag'&&panel.entry?panel.entry.color:'gray');
  const originalTags=panel.mode==='folder'?panel.entry?.tagIds??[]:[];
  const [selected,setSelected]=useState(originalTags);
  const [iconsOpen,setIconsOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const type=panel.mode==='folder'?'收藏夹':'标签';
  async function submit(event:FormEvent) {
    event.preventDefault();if(busy)return;
    setBusy(true);setError('');
    try {await saveCollectionEntry(project,{id:original?.id,original,kind:panel.mode,name,icon,color,beforeTagIds:originalTags,tagIds:selected});onSaved();}
    catch(cause){setError(cause instanceof Error?cause.message:'保存失败。');}
    finally{setBusy(false);}
  }
  return <CollectionDialog title={(original?'编辑':'新建')+type} onClose={onClose} busy={busy}>
    <form className="qsc-form" onSubmit={submit}>
      <div className="qcf-title-input"><button type="button" className="qcf-icon-picker" aria-expanded={iconsOpen} aria-label="更换图标" onClick={()=>setIconsOpen(!iconsOpen)}><CollectionGlyph name={icon} size={22}/><Icon name="chevron-down" size={12}/></button>
        <input autoFocus aria-label={type+'名称'} placeholder={type+'名称'} maxLength={80} required disabled={busy} value={name} onChange={event=>setName(event.target.value)}/></div>
      {iconsOpen && <div className="qcf-icons" role="group" aria-label="选择图标">{collectionIcons.map(key=><button type="button" key={key} aria-label={iconNames[key]+'图标'} title={iconNames[key]} aria-pressed={key===icon}
        onClick={()=>{setIcon(key);setIconsOpen(false);}}><CollectionGlyph name={key} size={18}/></button>)}</div>}
      {panel.mode==='tag' && <div className="qcf-colors" role="group" aria-label="标签颜色">{tagColors.map(value=><button type="button" key={value} data-color={value} aria-label={colorNames[value]+'色'} title={colorNames[value]} aria-pressed={value===color} onClick={()=>setColor(value)}>{value===color&&<Icon name="check" size={13}/>}</button>)}</div>}
      {panel.mode==='folder' && index.tags.length>0 && <div className="qcf-checks" role="group" aria-label="收藏夹标签">{index.tags.map(tag=><button key={tag.id} type="button" aria-pressed={selected.includes(tag.id)} onClick={()=>setSelected(toggle(selected,tag.id))}><TagChip tag={tag}/></button>)}</div>}
      {error && <p role="alert">{error}</p>}
      <footer className="qsc-form-actions"><span><Icon name="folder" size={14}/>{project.name}</span><button className="qsc-primary" disabled={!name.trim()||busy}>{original?'保存修改':'创建'+type}</button></footer>
    </form>
  </CollectionDialog>;
}

function MembershipDialog({panel,project,index,items,onClose}:{panel:Extract<OrganizerPanel,{mode:'file'|'items'}>;project:Project;index:ProjectCollectionIndex;items:ProjectCollectionItem[];onClose:()=>void}) {
  const [before]=useState(()=>panel.mode==='file'?materialMembership(index,panel.item.id):{folders:panel.folder.itemIds,tags:[]});
  const [folders,setFolders]=useState(before.folders),[tags,setTags]=useState(before.tags);
  const [query,setQuery]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(event:FormEvent) {
    event.preventDefault();if(busy)return;
    setBusy(true);setError('');
    try{
      if(panel.mode==='file')await fileCollectionMaterial(project,panel.item.id,before,{folders,tags});
      else await fileFolderMaterials(project,panel.folder.id,before.folders,folders);
      onClose();
    }catch(cause){setError(cause instanceof Error?cause.message:'归档失败。');}finally{setBusy(false);}
  }
  const choices=panel.mode==='file'?index.folders.map(folder=>({id:folder.id,name:folder.name,icon:<CollectionGlyph name={folder.icon} size={16}/>})):
    items.map(item=>({id:item.id,name:item.title,icon:<FormatGlyph format={formatsFor(item)[0]}/>}));
  return <CollectionDialog title={panel.mode==='file'?'整理资料':'管理夹内资料'} onClose={onClose} busy={busy}>
    <form className="qsc-form" onSubmit={submit}>
      {panel.mode==='items' && <input type="search" aria-label="搜索可归档的资料" placeholder="搜索项目资料" value={query} onChange={event=>setQuery(event.target.value)}/>}
      {panel.mode==='file' && <h4>收藏夹</h4>}
      <div className="qcf-choice-list">{choices.filter(row=>row.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(row=><label key={row.id}>
        <input type="checkbox" aria-label={row.name} checked={folders.includes(row.id)} disabled={busy} onChange={()=>setFolders(toggle(folders,row.id))}/>{row.icon}<span>{row.name}</span></label>)}
        {!choices.length && <small>还没有{panel.mode==='file'?'收藏夹，可在资料收藏页新建。':'项目资料。'}</small>}</div>
      {panel.mode==='file' && index.tags.length>0 && <div><h4>标签</h4><div className="qcf-checks">{index.tags.map(tag=><button type="button" key={tag.id} aria-pressed={tags.includes(tag.id)} onClick={()=>setTags(toggle(tags,tag.id))}><TagChip tag={tag}/></button>)}</div></div>}
      {error && <p role="alert">{error}</p>}<footer className="qsc-form-actions"><span>{panel.mode==='file'?panel.item.title:panel.folder.name}</span><button className="qsc-primary" disabled={busy}>保存归属</button></footer>
    </form>
  </CollectionDialog>;
}

export function CollectionOrganizer({panel,setPanel,index,items,project}:{panel:OrganizerPanel;setPanel:(panel?:OrganizerPanel)=>void;index:ProjectCollectionIndex;items:ProjectCollectionItem[];project:Project}) {
  if(panel.mode==='folder'||panel.mode==='tag')return <EntryDialog panel={panel} project={project} index={index} onClose={()=>setPanel(panel.mode==='tag'?{mode:'tags'}:undefined)} onSaved={()=>setPanel(panel.mode==='tag'?{mode:'tags'}:undefined)}/>;
  if(panel.mode==='file'||panel.mode==='items')return <MembershipDialog panel={panel} index={index} project={project} items={items} onClose={()=>setPanel()}/>;
  return <CollectionDialog title="项目标签" onClose={()=>setPanel()}>
    <div className="qsc-form"><ul className="qcf-tags-list">{index.tags.map(tag=><li key={tag.id}><TagChip tag={tag}/><button type="button" aria-label={'编辑标签 '+tag.name} onClick={()=>setPanel({mode:'tag',entry:tag})}><Icon name="pencil" size={15}/></button></li>)}</ul>
      {!index.tags.length && <p className="qsc-muted">还没有标签。</p>}<footer className="qsc-form-actions"><span>{project.name}</span><button type="button" className="qsc-primary" onClick={()=>setPanel({mode:'tag'})}><Icon name="plus" size={14}/>新建标签</button></footer>
    </div></CollectionDialog>;
}
