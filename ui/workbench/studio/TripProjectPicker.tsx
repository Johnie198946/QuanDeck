import {useMemo,useRef,useState} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {fileSize} from '../../../src/data/outputFiles';
import {alreadyCollected,tripProjectMaterials} from '../../../src/data/projections/tripProjectMaterials';
import {referenceTripMaterials} from '../../../src/data/tripReferences';
import {FormatGlyph} from '../collectionPresentation';
import type {TripOriginal,TripProjectRef} from '../../../src/data/tripMaterials';
import {message,useStudio} from './context';

export function useTripProject(){
  const {studio}=useStudio();
  const {projectSnapshots}=useWorkdeck();
  return projectSnapshots.find(s=>!s.project.deletedAt&&s.project.id===studio.work?.owner?.project);
}

const formats={text:'文本',link:'网页链接',image:'图片',pdf:'PDF 文档'};
export function TripMaterialGlyph({kind,unavailable}:{kind:TripOriginal['kind'];unavailable?:boolean}){
  return <span className="qds-material-glyph" data-kind={unavailable?'missing':kind} aria-hidden="true">
    {unavailable?<Icon name="alert" size={17}/>:<FormatGlyph format={formats[kind]}/>}
  </span>;
}

export function ProjectReferenceButton({done,inline}:{done?:()=>void;inline?:boolean}){
  const project=useTripProject();
  const [open,show]=useState(false);
  if(!project)return null;
  return <>
    <button className={inline?'qds-project-shortcut':'qds-text'} type="button" onClick={()=>show(true)}
      title={'从「'+project.project.name+'」引用资料'} aria-label="从项目资料引用" aria-haspopup="dialog">
      <Icon name="folder" size={15}/>引用项目资料
    </button>
    {open&&<TripProjectPicker close={()=>show(false)} done={()=>{show(false);done?.()}}/>}
  </>;
}

export function TripProjectPicker({close,done}:{close:()=>void;done:()=>void}){
  const {note,library,notify}=useStudio(),{api}=useWorkdeck();
  const snapshot=useTripProject();
  const [query,search]=useState(''),[warning,warn]=useState(''),[saving,wait]=useState(false);
  const [chosen,choose]=useState(new Map<string,TripProjectRef>());
  const pending=useRef(false);
  const candidates=useMemo(()=>tripProjectMaterials(library,note,snapshot),[library,note,snapshot]);
  const term=query.trim().toLocaleLowerCase();
  const rows=[...candidates].filter(([,r])=>!term||[r.title,r.body,r.item.title].some(t=>t.toLocaleLowerCase().includes(term)));
  const stale=[...chosen.keys()].some(k=>!candidates.has(k));
  async function submit(){
    if(pending.current||stale||!chosen.size)return;
    pending.current=true;wait(true);warn('');
    try{
      const count=await referenceTripMaterials(api,note.id,[...chosen.values()]);
      done();notify(count?'已引用 '+count+' 份项目资料':'所选资料已在素材收集站');
    }catch(e){warn(message(e))}finally{pending.current=false;wait(false)}
  }
  return <ModalDialog className="qds-modal qds-project-picker" aria-label="从项目资料引用" onDismiss={close}
    dismissOnBackdrop busy={saving} initialFocus={candidates.size>5?'input[type=search]':'input:not(:disabled)'}>
    <header><strong>从项目资料引用</strong><DialogCloseButton label="关闭资料选择" disabled={saving} onClick={close}/></header>
    <div className="qds-dialog-scroll">
      <p className="qds-meta">{snapshot?.project.name||'项目已解除关联'} · 只引用原件，不会自动发给 Agent</p>
      {(candidates.size>5||query)&&<input type="search" aria-label="查找项目资料" placeholder="查找文件名或正文"
        value={query} onChange={e=>search(e.target.value)}/>}
      {!candidates.size?<p>还没有可引用的资料。可在项目「资料收藏」中添加文字、网页、图片、PDF 或文本文件。</p>:
        !rows.length?<p>没有匹配的项目资料。</p>:rows.map(([key,row])=>{
          const linked=alreadyCollected(note,row);
          const checked=!!linked||chosen.has(key), disabled=saving||!!linked;
          return <label key={key} className="qds-project-entry" data-state={disabled?'disabled':checked?'selected':undefined}>
            <input type="checkbox" aria-label={row.title} checked={checked} disabled={disabled}
              onChange={()=>{const next=new Map(chosen);if(!next.delete(key))next.set(key,row.ref);choose(next);warn('')}}/>
            <TripMaterialGlyph kind={row.kind}/>
            <span className="qds-project-copy"><strong>{row.title}</strong><small>{row.file?[row.file.name.split('.').at(-1)?.toUpperCase(),fileSize(row.file.size),
              row.title!==row.item.title&&row.item.title].filter(Boolean).join(' · '):row.body.slice(0,100)}</small></span>
            {linked&&<small>{linked.archived?'已收起':'已添加'}</small>}
          </label>;
        })}
      {stale?<p role="alert">部分资料已变化，请清除后重新选择。</p>:warning&&<p role="alert">{warning}</p>}
    </div>
    <footer>
      {!!chosen.size&&<button type="button" disabled={saving} className="qds-text" onClick={()=>{choose(new Map());warn('')}}>清除选择</button>}
      <button className="qr-primary-action" type="button" disabled={stale||!chosen.size||saving} onClick={()=>void submit()}>
        {saving?'正在引用…':chosen.size?'引用 '+chosen.size+' 份资料':'引用所选'}</button>
    </footer>
  </ModalDialog>;
}
