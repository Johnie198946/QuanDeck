import { readProjectById } from '../../src/data/projectUpdates';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {desktopHost} from '../../src/integration/desktop';
import {getConfiguredAgents} from '../../src/integration/configuredAgents';
import {AgentLogo} from '../../src/components/ui/AgentLogo';
import {ModalDialog,DialogCloseButton} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import {mutateKnowledge} from '../../src/data/knowledgeStore';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {guideOwner} from '../../src/data/projectOutcome';
import {guidePhotoQuery,searchableVenue,validVenuePhoto,type GuidePlace,type PlacePhotoResult} from '../../src/data/projections/guidePlaces';
import type {Snapshot} from '../../src/data/types';

export function GuidePhotoPicker({project,places}:{project:Snapshot['project'];places:GuidePlace[]}){
  const [open,set]=useState(false);
  const available=places.filter(searchableVenue);
  if(!available.length)return null;
  return <>
    <button type="button" className="qgp-action" onClick={()=>set(true)}><Icon name="picture" size={16}/>为攻略配图</button>
    {open&&createPortal(<PhotoSearch project={project} places={available} close={()=>set(false)}/>,document.body)}
  </>;
}
function PhotoSearch({project,places,close}:{project:Snapshot['project'];places:GuidePlace[];close:()=>void}){
  const {api,toast}=useWorkdeck();
  const [picked,choose]=useState<string[]>(()=>places.filter(p=>!p.photos.length).slice(0,4).map(p=>p.id));
  const [results,assign]=useState<PlacePhotoResult[]>();
  const [loaded,setLoaded]=useState<string[]>([]),[rejected,reject]=useState<string[]>([]);
  const [busy,wait]=useState<'lookup'|'save'>(),[error,fail]=useState('');
  const running=useRef<string|undefined>(undefined);
  const tool=getConfiguredAgents()[0];
  const name=tool?.displayName||tool?.tool||'Agent';
  const photos=results?.flatMap(r=>r.photos.map(photo=>({...photo,id:r.id,name:r.name})))??[];
  const included=photos.filter(p=>loaded.includes(p.url)&&!rejected.includes(p.url));
  const cancel=()=>{
    const id=running.current;running.current=undefined;
    if(id)void desktopHost()?.stopAssistant?.(id).catch(()=>{});
  };
  useEffect(()=>cancel,[]);
  async function lookup(){
    if(busy)return;
    const host=desktopHost();
    if(!host?.findGuidePhotos){fail('请在桌面端连接 Codex 或 Claude 后查询。');return;}
    const request=crypto.randomUUID();
    fail('');wait('lookup');running.current=request;
    try{
      const list=await host.findGuidePhotos(project.id,picked,request);
      if(running.current!==request)return;
      if(!list.length){fail('没有找到带来源的实景照片。可以换个地点，或在章节编辑中上传图片。');return;}
      assign(list);setLoaded([]);reject([]);
    }catch(reason){
      if(running.current===request)fail(reason instanceof Error?reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''):'查找失败，请重试。');
    }finally{if(running.current===request){running.current=undefined;wait(undefined);}}
  }
  async function save(){
    if(busy||!included.length)return;
    wait('save');fail('');
    try{
      const current=await readProjectById(api, project.id);
      if(!current)throw Error('项目已移除。');
      await mutateKnowledge(library=>{
        const valid=guidePhotoQuery(current,library,picked);
        const note=guideOwner(library,project);
        const saved=note.projectVenuePhotos??={};
        for(const photo of included){
          const checked=validVenuePhoto(photo);
          if(!checked?.source||!valid.some(row=>row.id===photo.id&&row.name===photo.name))throw Error('地点或图片来源已变化，请重新选择。');
          const all=saved[photo.id]??[];
          if(!all.some(old=>old.url===checked.url))all.push(checked);
          saved[photo.id]=all;
        }
      },analysisNoteId(project.id));
      toast('已保存所选配图和来源');close();
    }catch(reason){fail(reason instanceof Error?reason.message:'配图未保存，请重试。');}
    finally{wait(undefined);}
  }
  return <ModalDialog className="qgp-picker" aria-label="为攻略配图" busy={busy==='save'} onDismiss={close}>
    <header><DialogCloseButton label="关闭配图" onClick={close} disabled={busy==='save'}/><strong>为攻略配图</strong>
      {tool&&<AgentLogo agent={{id:tool.tool,name,color:'var(--qd-blue)'}} label={name} size={20}/>}</header>
    <div className="qgp-choices">
      {!results?<>
        <h2>为哪些地点找实景照片？</h2>
        <p>最多选 6 处。只用下列选中的名称查询公开网页，预览后再保存。</p>
        {places.map(place=><label key={place.id}><input type="checkbox" checked={picked.includes(place.id)}
          disabled={!!busy||(!picked.includes(place.id)&&picked.length>=6)} onChange={e=>choose(e.target.checked?[...picked,place.id]:picked.filter(id=>id!==place.id))}/>
          <strong>{place.point.label}</strong><small>{place.photos.length?place.photos.length+' 张配图':'暂无配图'}</small></label>)}
      </>:<>
        <h2>核对地点与照片</h2>
        <p>取消勾选不合适的图片。图片会保留来源链接，无法加载的照片不会写入。</p>
        <div className="qgp-results">{photos.map(photo=><article key={photo.url}>
          <label><input type="checkbox" aria-label={'保留 '+photo.name+' '+photo.caption}
            disabled={!!busy||!loaded.includes(photo.url)} checked={loaded.includes(photo.url)&&!rejected.includes(photo.url)}
            onChange={e=>reject(e.target.checked?rejected.filter(url=>url!==photo.url):[...rejected,photo.url])}/>
            <img src={photo.url} alt={photo.caption} referrerPolicy="no-referrer"
              onLoad={e=>{if(e.currentTarget.naturalWidth>=150&&e.currentTarget.naturalHeight>=96)setLoaded(old=>[...old,photo.url]);
                else reject(old=>[...old,photo.url]);}}
              onError={()=>reject(old=>[...old,photo.url])}/></label>
          <strong>{photo.name}</strong><p>{!loaded.includes(photo.url)&&rejected.includes(photo.url)?'未能读取合适尺寸的图片':photo.caption}</p>
          <a href={photo.source} target="_blank" rel="noreferrer">{photo.credit||'图片来源'} ↗</a>
        </article>)}</div>
      </>}
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer>
      {results?<><button type="button" disabled={!!busy} onClick={()=>{assign(undefined);fail('');}}>重选地点</button>
        <button type="button" disabled={!!busy||!included.length} onClick={()=>void save()}>保存 {included.length} 张照片</button></>:
        busy==='lookup'?<><span role="status">正在查找图片和来源…</span><button type="button" onClick={()=>{cancel();wait(undefined);}}>停止查找</button></>:
        <button type="button" disabled={!picked.length} onClick={()=>void lookup()}>查找图片 · {picked.length} 处</button>}
    </footer>
  </ModalDialog>;
}
