import { readProjectById } from '../../src/data/projectUpdates';
import {createContext,useContext,useEffect,useMemo,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../src/components/ui/ModalDialog';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {clipId,mapRecord,travelCardClip,type TravelMapCard} from '../../src/data/maps/travelCardClip';
import type {TravelReply} from '../../src/data/noteFlightReferences';
import type {GoogleNoteRoute} from '../../src/data/noteMap';
import {projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import {addTravelMapRecord} from './projectSpaceCollectionData';
import {copyMapCard} from './map/copyMapCard';
import './travel-card-actions.css';

const Source=createContext<TravelReply|undefined>(undefined);
export function TravelCardSource({reply,children}:{reply:TravelReply;children:ReactNode}){
  return <Source.Provider value={reply}>{children}</Source.Provider>;
}
const Stored=createContext<ReturnType<typeof useKnowledgeLibrary>['library']|undefined>(undefined);
export function TravelCardLibrary({children}:{children:ReactNode}){
  const {library}=useKnowledgeLibrary();
  return <Stored.Provider value={library}>{children}</Stored.Provider>;
}

type Props={card:TravelMapCard;map?:GoogleNoteRoute;region?:string;compact?:boolean;copyOnly?:boolean};
export function TravelCardActions({card,map,region,compact,copyOnly}:Props){
  const source=useContext(Source),note=useContext(ReceiptNote),library=useContext(Stored);
  const {projectSnapshots,api,refreshProjects,toast}=useWorkdeck();
  const projects=projectSnapshots.filter(s=>!s.project.deletedAt).map(s=>s.project);
  const preferred=source?.projectId&&projects.find(p=>p.id===source.projectId);
  const clip=useMemo(()=>travelCardClip(card,region,map),[card,region,map]);
  const origin=source??{id:'map:'+note?.id,at:'',title:clip.title};
  const [busy,wait]=useState(false),[picker,pick]=useState(false),[copied,mark]=useState(false);
  const [name,write]=useState(''),[error,fail]=useState('');
  const [justSaved,remember]=useState<string>();
  const existing=useMemo(()=>projects.find(p=>{
    const records=note?note.records:library&&projectTripNote(library,p.id)?.records;
    return (!preferred||p.id===preferred.id)&&records?.some(r=>r.id===clipId(p.id,origin,clip));
  }),[preferred,projectSnapshots,library,note,origin.id,clip]);
  const stored=existing??(!note&&!library&&projects.find(p=>clipId(p.id,origin,clip)===justSaved));
  const target=preferred||existing;
  useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>mark(false),1800);return ()=>clearTimeout(timer);},[copied]);
  async function save(id?:string){
    if(busy)return;
    wait(true);fail('');
    try{
      if(!id){
        const created=await api.createProject({name:name.trim()});
        if(!created.ok||!created.projectId)throw Error(created.message||'项目未创建');
        id=created.projectId;
        await refreshProjects();
      }
      const project=(await readProjectById(api, id))?.project;
      if(!project)throw Error('项目已移除，请重新选择。');
      const record=mapRecord(project,origin,clip);
      await addTravelMapRecord(project,record,note?.id);
      remember(record.id);pick(false);toast('已收藏到「'+project.name+'」');
    }catch(cause){fail(cause instanceof Error?cause.message:'收藏失败，请重试。');}
    finally{wait(false);}
  }
  const destination=target?'到「'+target.name+'」':'到项目';
  const caption=stored?'已收藏':busy?'收藏中…':'收藏';
  return <div className="q-map-tools" data-compact={compact||undefined} contentEditable={false}>
    <button type="button" className="q-map-copy" title="复制地图、地点和来源" aria-label={'复制地图卡片 · '+clip.title}
      onClick={async event=>{
        event.stopPropagation();fail('');
        try{await copyMapCard(clip);mark(true);toast('已复制地图卡片和地点链接');}
        catch{fail('无法访问剪贴板，请检查复制权限。');}
      }}><Icon name={copied?'check':'copy'} size={15}/>{!compact&&(copied?'已复制':'复制地图')}</button>
    {!copyOnly&&(source||note)&&<button type="button" className="q-map-save" data-saved={!!stored||undefined}
      aria-label={caption+' · '+clip.title} disabled={busy||!!stored} title={caption+destination}
      onClick={event=>{event.stopPropagation();if(preferred)void save(preferred.id);else pick(true);}}>
      <Icon name={stored?'check':'bookmark'} size={15}/>{caption}</button>}
    {error&&!picker&&<small role="alert">{error}</small>}
    {picker&&createPortal(<ModalDialog className="q-map-picker" aria-label="收藏地图到项目" busy={busy} dismissOnBackdrop onDismiss={()=>pick(false)}>
      <header><strong>收藏到项目</strong><DialogCloseButton label="关闭收藏" disabled={busy} onClick={()=>pick(false)}/></header>
      <p>{clip.title}</p>
      {projects.map(p=><button type="button" disabled={busy} key={p.id} onClick={()=>void save(p.id)}><Icon name="folder" size={16}/>{p.name}</button>)}
      {!projects.length&&<form onSubmit={event=>{event.preventDefault();if(name.trim())void save();}}>
        <input aria-label="新项目名称" placeholder="新项目名称" value={name} maxLength={100} onChange={e=>write(e.target.value)}/>
        <button disabled={busy||!name.trim()} type="submit">创建并收藏</button>
      </form>}
      {error&&<p role="alert">{error}</p>}
    </ModalDialog>,document.body)}
  </div>;
}
