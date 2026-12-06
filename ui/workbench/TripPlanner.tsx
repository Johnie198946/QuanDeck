import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon} from '../../src/components/ui/Icon';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {saveOutputFile} from '../../src/data/outputFiles';
import type {Snapshot} from '../../src/data/types';
import {applyTripSource,hasTripDays,newTripDay,newTripItem,tripItemPlaces,type TripItem,type TripPlan,type TripSource,type TripTarget} from '../../src/data/tripPlan';
import {collectTripSources,readTripPlan,saveTripPlan} from './tripPlanStore';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {ResultContent} from '../../src/components/results/ResultDocument';
import {MaterialThumbnail} from './BriefAttachmentGallery';
import type {CollectedReply} from './ProjectCollectionDrawer';
import {TripItemEditor,type TripItemDraft} from './TripItemEditor';
import {TripMap} from './TripMap';
import {TripHeader,TripMapIcon,type TripView} from './TripHeader';
import {CollectionCalendar} from './CollectionCalendar';
import './trip-planner.css';

const drafts=new Map<string,TripItemDraft>();
const itemsIn=(plan:TripPlan,id:string)=>id==='ideas'?plan.ideas:plan.days.find(day=>day.id===id)?.items;
function setItems(plan:TripPlan,id:string,items:TripItem[]):TripPlan {
  if(id==='ideas')return {...plan,ideas:items};
  if(!plan.days.some(day=>day.id===id))throw Error('此日期已更新，请重新选择。');
  return {...plan,days:plan.days.map(day=>day.id===id?{...day,items}:day)};
}
function distanceBetween(from:TripItem,to:TripItem) {
  const a=tripItemPlaces(from).at(-1), b=tripItemPlaces(to)[0];
  if(!a||!b)return;
  const rad=Math.PI/180;
  const hav=Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  const meters=12742000*Math.asin(Math.sqrt(Math.min(1,hav)));
  return meters<1000 ? Math.round(meters)+' 米' : new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(meters/1000)+' 公里';
}
const timePrefix=/^(凌晨|清晨|早晨|早上|上午|中午|午后|下午|傍晚|晚上|夜间|全天|\d{1,2}[:：]\d{2}(?:\s*[–—~-]\s*\d{1,2}[:：]\d{2})?)[\s·—–|:：-]+(.+)$/u;
const transitTitle=/(?:地铁|高铁|列车|乘车|火车|动车|铁路|railway|train\b)/iu;
function PlaceIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d="M19 9.5c0 4.9-7 11-7 11s-7-6.1-7-11a7 7 0 1 1 14 0Z"/><circle cx="12" cy="9.5" r="2.2"/></svg>;
}
function StayIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 18v-9m0 5h18v4m-1-4V9H9v5M3 18v2m18-2v2"/><circle cx="6" cy="10" r="1.7"/></svg>;
}
const lodgingNote=(item:TripItem)=>!item.images.length && /^(?:住宿[：:]|宿于|住在|staying at\b)/iu.test(item.title);
function TrainIcon({size=18}:{size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5.5" y="3" width="13" height="15" rx="4"/><path d="M6 11h12m-9 4h1m4 0h1M8 18l-2.5 3m10.5-3 2.5 3"/></svg>;
}
function ItemLabel({item}:{item:TripItem}) {
  const label=item.title.replace(/\[([^\]]+)\]\(https?:\/\/[^\s]+\)/g,'$1');
  const timed=timePrefix.exec(label);
  const time=timed?.[1] ?? timePrefix.exec(item.body.trim().replace(/^[-*+]\s+/,''))?.[1];
  const title=timed?.[2]??label;
  return <span className="qtrip-row-copy"><strong>{lodgingNote(item)?<StayIcon/>:item.place&&<PlaceIcon/>}{title}</strong><small>
    {time&&<span><Icon name="clock" size={13}/>{time}</span>}
    {item.place && item.place.label!==title && <span><Icon name="pin" size={14}/>{item.place.label}</span>}
  </small></span>;
}
function ItemPicture({item,index=0,project,details=false}:{item:TripItem;index?:number;project:string;details?:boolean}) {
  const [failedUrl,setFailedUrl]=useState<string>(),[requestedUrl,setRequestedUrl]=useState<string>();
  const image=item.images[index];
  if(!image)return transitTitle.test(item.title)?<TrainIcon/>:<Icon name={item.place?'pin':'list-bullets'} size={19}/>;
  if(image.file)return <MaterialThumbnail source={{file:image.file,storage:image.storageId??project,...(image.noteId?{noteId:image.noteId}:{owner:{kind:'trip',itemId:item.id}})}} fallback={<Icon name="picture" size={20}/>}/>;
  if(!image.url || !/^https?:\/\//i.test(image.url) || image.url===failedUrl)
    return details?<span className="qtrip-image-unavailable"><Icon name="picture" size={20}/>图片暂时无法加载</span>:<Icon name="picture" size={20}/>;
  if(!details)return <Icon name="picture" size={20}/>;
  if(requestedUrl!==image.url)return <button type="button" className="qtrip-sub" onClick={()=>setRequestedUrl(image.url)}><Icon name="picture" size={15}/>载入网络图片</button>;
  return <img src={image.url} alt={image.name} referrerPolicy="no-referrer" onError={()=>setFailedUrl(image.url)}/>;
}

export function TripPlanner({snapshot,entry,pendingSource,onClose,onBack}:{
  snapshot:Snapshot;entry:CollectedReply|null;pendingSource?:TripSource;onClose:()=>void;onBack:()=>void;
}) {
  const project=snapshot.project.id,name=snapshot.project.name;
  const {library,error:loadError,ready}=useKnowledgeLibrary();
  const stored=useMemo(()=>readTripPlan(library,project,name),[library,project,name]);
  const [saved,setSaved]=useState<TripPlan>();
  const plan=saved && saved.revision>=stored.revision?saved:stored;
  const panelId=useId();
  const scroll=useRef<HTMLDivElement>(null);
  const [view,setView]=useState<TripView>('itinerary');
  const [distances,setDistances]=useState(true);
  const sources=useMemo(()=>{
    const all:TripSource[]=collectTripSources(library,project,snapshot);
    if(entry && !all.some(s=>s.id===entry.id))all.unshift({id:entry.id,title:entry.savedName??entry.title,text:entry.text,images:entry.images??[]});
    if(pendingSource)return [pendingSource,...all.filter(s=>s.id!==pendingSource.id)];
    return all;
  },[library,project,snapshot,entry,pendingSource]);

  const [form,setForm]=useState<TripItemDraft|undefined>(()=>drafts.get(project));
  const [rename,setRename]=useState<{key:string;value:string;original:string}>();
  const [sourceId,setSourceId]=useState<string|undefined>(pendingSource?.id);
  const [target,setTarget]=useState('ideas');
  const [mapScope,setMapScope]=useState<string>();
  const [confirm,setConfirm]=useState<{title:string;text:string;label:string;save:()=>Promise<boolean>}>();
  const [note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [dayOpen,setDayOpen]=useState<Map<string,boolean>>(()=>new Map());
  const [expanded,setExpanded]=useState<string>();
  const source=sources.find(s=>s.id===sourceId);
  const allItems=[...plan.ideas,...plan.days.flatMap(day=>day.items)];
  const places=allItems.flatMap(tripItemPlaces);
  useEffect(()=>{
    if(pendingSource){setView(hasTripDays(pendingSource.text)?'itinerary':'ideas');setSourceId(pendingSource.id);setTarget(hasTripDays(pendingSource.text)?'days':'ideas');setNote('');}
  },[pendingSource]);
  function draft(next?:TripItemDraft) {
    if(next){drafts.set(project,next);if(!form)scroll.current?.scrollTo({top:0});}else drafts.delete(project);
    setForm(next);setError('');setNote('');
  }
  async function persist(change:(p:TripPlan)=>TripPlan|Promise<TripPlan>,message:string) {
    if(lock.current||!ready||loadError)return false;
    lock.current=true;setBusy(true);setError('');setNote('');
    try {
      const next=await change(plan);
      if(next===plan){setNote('这份内容已收录。');return true;}
      const result=await saveTripPlan(project,name,next);setSaved(result);setNote(message);return true;
    } catch(e){setError(e instanceof Error?e.message:'暂时无法保存旅行攻略。');return false;}
    finally{lock.current=false;setBusy(false);}
  }
  function openDestination(id:string) {
    setView(id==='ideas'?'ideas':'itinerary');
    setDayOpen(previous=>new Map(previous).set(id,true));
  }
  function changeView(next:TripView) {
    setView(next);
    setMapScope(undefined);
    setNote('');
    scroll.current?.scrollTo({top:0});
  }
  async function saveEntry() {
    if(!form)return;
    const data=form;
    const ok=await persist(async current=>{
      const original=itemsIn(current,data.from)?.find(i=>i.id===data.item.id);
      if(data.original && JSON.stringify(original)!==JSON.stringify(data.original))throw Error('原条目已在其他窗口更新。请取消后重新打开。');
      if(!itemsIn(current,data.to))throw Error('目标日期已变化，请选择新的日期。');
      const images=[...data.item.images];
      for(const upload of data.uploads)images.push({name:upload.name,file:await saveOutputFile(project,upload,true),storageId:project});
      const item={...data.item,title:data.item.title.trim(),images};
      if(original && data.from===data.to)return setItems(current,data.to,itemsIn(current,data.to)!.map(i=>i.id===item.id?item:i));
      const moved=original?setItems(current,data.from,itemsIn(current,data.from)!.filter(i=>i.id!==item.id)):current;
      return setItems(moved,data.to,[...itemsIn(moved,data.to)!,item]);
    },'条目已保存在本机');
    if(ok){drafts.delete(project);setForm(undefined);openDestination(data.to);}
  }
  async function importSource(from:TripSource,destination:string) {
    const action:TripTarget=destination==='ideas'||destination==='days'||destination==='replace-days'?destination:{dayId:destination};
    const ok=await persist(p=>applyTripSource(p,from,action),'收藏已加入旅行攻略');
    if(ok){setSourceId(undefined);openDestination(destination==='days'||destination==='replace-days'?plan.days[0].id:destination);}
    return ok;
  }
  function runImport() {
    if(!source)return;
    if(target==='replace-days')setConfirm({title:'替换这些日期的安排？',text:'回复中列出的日期会使用新条目，其他日期和待安排素材将保留。',label:'替换日期',save:()=>importSource(source,target)});
    else void importSource(source,target);
  }
  function removeItem(item:TripItem,group:string) {
    setConfirm({title:'从攻略移除这项安排？',text:item.title,label:'移除条目',save:()=>persist(p=>setItems(p,group,(itemsIn(p,group)??[]).filter(i=>i.id!==item.id)),'条目已移除')});
  }
  function reorder(group:string,index:number,offset:number) {
    void persist(p=>{const rows=[...(itemsIn(p,group)??[])];const other=index+offset;if(other<0||other>=rows.length)return p;
      [rows[index],rows[other]]=[rows[other],rows[index]];return setItems(p,group,rows);},'顺序已保存');
  }
  function openSources(){
    if(view==='calendar')changeView('itinerary');
    scroll.current?.scrollTo({top:0});
    const next=sources.find(s=>s.id===entry?.id)??sources[0];setSourceId(next?.id??'');setTarget(next && hasTripDays(next.text)?'days':'ideas');setNote('');setError('');
  }
  function renderGroup(key:string,label:string,subtitle:string,items:TripItem[]) {
    const idea=key==='ideas';
    const open=idea || (dayOpen.get(key)??key===plan.days[0]?.id);
    return <section className={'qtrip-group'+(idea?' qtrip-ideas':'')} key={key} aria-label={label}>
      {!idea&&<header><button type="button" className="qtrip-toggle" aria-expanded={open} onClick={()=>setDayOpen(previous=>new Map(previous).set(key,!open))}><Icon name={open?'chevron-down':'chevron-right'} size={17}/><strong>{label}</strong>
        {subtitle&&<span>{subtitle}</span>}</button>
        <button type="button" className="qtrip-icon" aria-label={'编辑 '+label+' 标题'} title="编辑当日标题" onClick={()=>setRename({key,value:subtitle,original:subtitle})}><Icon name="pencil" size={14}/></button>
        {items.some(i=>tripItemPlaces(i).length)&&<button type="button" className="qtrip-day-map qtrip-round" aria-label={(mapScope===key?'收起':'查看')+label+'地图'} title={mapScope===key?'收起当天地图':'查看当天地图'} aria-pressed={mapScope===key} onClick={()=>{
          setDayOpen(previous=>new Map(previous).set(key,true));setMapScope(mapScope===key?undefined:key);
        }}><TripMapIcon/></button>}
      </header>}
      {open&&<div className="qtrip-stops">{mapScope===key&&<TripMap items={items}/>}<ol>{items.map((item,index)=><li key={item.id} className={idea&&item.images[0]?.file?'qtrip-photo-idea':undefined} data-expanded={expanded===item.id}>
        {index>0&&!idea&&<div className="qtrip-leg">{distances&&distanceBetween(items[index-1],item)}</div>}
        <div className="qtrip-card" data-stay={!idea&&lodgingNote(item)||undefined}>
        <button type="button" className="qtrip-row" aria-expanded={expanded===item.id} onClick={()=>setExpanded(expanded===item.id?undefined:item.id)}>
          <span className="qtrip-thumb" data-kind={transitTitle.test(item.title)?'transit':undefined}><ItemPicture item={item} project={project}/></span>
          <ItemLabel item={item}/>
          <span className="qtrip-details-pill">{expanded===item.id?'收起':'详情'}</span>
        </button>
        {expanded===item.id&&<div className="qtrip-detail">
          {item.body&&(item.images.length>0?<div className="qd-result-prose"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]}
            components={{img:()=>null,a:({href,children})=>href?<a href={href} target="_blank" rel="noreferrer">{children}</a>:<>{children}</>}}>{item.body}</ReactMarkdown></div>:<ResultContent text={item.body}/>)}
          {item.images.length>0&&<div className="qtrip-images">{item.images.map((img,i)=><figure key={img.file?.id??img.url??i}><ItemPicture item={item} index={i} project={project} details/><figcaption>{img.name}
            {img.url && /^https?:\/\//i.test(img.url)?<a href={img.url} target="_blank" rel="noreferrer">网络图片 · 查看来源<Icon name="external" size={12}/></a>:
              <span>{item.sourceId?.startsWith('note:')?'来自帮你记 · 本地图片':'本地图片'}</span>}
          </figcaption></figure>)}</div>}
          {item.sourceTitle&&<p className="qtrip-origin">来自收藏 · {item.sourceTitle}</p>}
          <div className="qtrip-actions"><button className="qtrip-sub" type="button" onClick={()=>draft({item,from:key,to:key,original:item,uploads:[]})}><Icon name="pencil" size={14}/>编辑条目</button>
            <button type="button" disabled={index===0||busy} onClick={()=>reorder(key,index,-1)}>上移</button><button type="button" disabled={index===items.length-1||busy} onClick={()=>reorder(key,index,1)}>下移</button>
            <button type="button" className="qtrip-icon" aria-label={'移除 '+item.title} onClick={()=>removeItem(item,key)}><Icon name="trash" size={15}/></button>
          </div></div>}
      </div></li>)}</ol>
      <div className="qtrip-addrow">{!idea&&<button type="button" className="qtrip-link" onClick={()=>draft({item:newTripItem(),from:key,to:key,uploads:[]})}><Icon name="plus" size={15}/>添加条目</button>}
      </div></div>}
    </section>;
  }
  if(!ready||loadError)return <div className="qtrip-body" role="status"><button type="button" className="qtrip-sub" onClick={onBack}>返回项目收藏</button>{loadError||'正在读取旅行攻略…'}</div>;
  const hasDistances=plan.days.some(day=>day.items.some((item,i)=>i>0&&distanceBetween(day.items[i-1],item)!==undefined));
  return <div className="qtrip" data-map-overview={mapScope==='all'||undefined} aria-label="旅行攻略编辑器">
    <div className="qtrip-scroll" ref={scroll}>
    <TripHeader title={plan.title} days={plan.days.length} ideas={plan.ideas.length} stops={allItems.length-plan.ideas.length} view={view} panelId={panelId}
      busy={busy||!!form||!!rename} mapOpen={mapScope==='all'} onView={changeView} onBack={onBack} onClose={onClose} onCollect={openSources}
      onRename={()=>{if(view==='calendar')changeView('itinerary');setRename({key:'title',value:plan.title,original:plan.title});scroll.current?.scrollTo({top:0});}}
      onMap={()=>{if(view==='calendar')setView('itinerary');setMapScope(mapScope==='all'?undefined:'all');scroll.current?.scrollTo({top:0});}}/>
    <div className={'qtrip-body'+(view==='calendar'?' qtrip-calendar':'')} role="tabpanel" aria-label={{itinerary:'行程',ideas:'待安排素材',calendar:'日历'}[view]} id={panelId}>
    {view==='calendar'?<CollectionCalendar snapshot={snapshot} initialAt={entry?.at}/>:<>
    {error&&<p className="qtrip-error" role="alert">{error}</p>}
    {form?<TripItemEditor draft={form} days={plan.days} places={places} busy={busy} onChange={draft} onCancel={()=>draft()} onSave={()=>void saveEntry()}/>:
    rename?<form className="qtrip-editor" onSubmit={async e=>{e.preventDefault();
      const ok=await persist(p=>{if(rename.key==='title'){if(p.title!==rename.original)throw Error('攻略名称已更新，请重新编辑。');return {...p,title:rename.value.trim()};}
        const current=p.days.find(d=>d.id===rename.key);if(!current||current.title!==rename.original)throw Error('日期名称已更新，请重新编辑。');
        return {...p,days:p.days.map(d=>d.id===rename.key?{...d,title:rename.value.trim()}:d)};},'名称已保存');
      if(ok)setRename(undefined);
    }}><label>{rename.key==='title'?'攻略名称':'当日主题'}<input autoFocus required={rename.key==='title'} value={rename.value} onChange={e=>setRename({...rename,value:e.target.value})}/></label>
      <footer>{rename.key!=='title' && plan.days.length>1 && <button type="button" className="qtrip-remove-day" disabled={busy} onClick={()=>setConfirm({
        title:'移除这一天？',text:'这一天的条目将移到待安排，后续天数会重新编号。',label:'移除日期',
        save:async()=>{const ok=await persist(p=>{const day=p.days.find(d=>d.id===rename.key);
          if(!day || p.days.length<=1)throw Error('日期已更新，请重新打开。');
          return {...p,ideas:[...p.ideas,...day.items],days:p.days.filter(d=>d.id!==day.id)};
        },'日期已移除');if(ok)setRename(undefined);return ok;}
      })}>移除这一天</button>}<button className="qtrip-sub" type="button" disabled={busy} onClick={()=>setRename(undefined)}>取消</button><button className="qtrip-primary" disabled={busy || (rename.key==='title'&&!rename.value.trim())}>保存名称</button></footer></form>:
    <>
    {sourceId!==undefined&&<section className="qtrip-import" aria-label="从收藏添加"><header><strong>从收藏添加</strong><button data-qd-dismiss className="qtrip-icon" type="button" aria-label="关闭素材选择" onClick={()=>setSourceId(undefined)}><Icon name="close" size={15}/></button></header>
      {sources.length>0?<><label>素材<select aria-label="选择收藏素材" value={source?.id??''} onChange={e=>{setSourceId(e.target.value);const next=sources.find(s=>s.id===e.target.value);setTarget(next&&hasTripDays(next.text)?'days':'ideas');}}>{!source&&<option value="">选择素材</option>}{sources.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
      {source&&<><details><summary>预览{source.images.length?' · '+source.images.length+' 张图片':''}</summary><div className="qtrip-preview">{source.text||source.title}</div></details>
        <div className="qtrip-import-actions"><label>安排到<select aria-label="安排到" value={target} onChange={e=>setTarget(e.target.value)}><option value="ideas">待安排</option>
          {hasTripDays(source.text)&&<><option value="days">按天追加行程</option>{plan.days.some(d=>d.items.length>0)&&<option value="replace-days">替换所列日期</option>}</>}
          {plan.days.map((d,i)=><option key={d.id} value={d.id}>Day {i+1}{d.title?' · '+d.title:''}</option>)}</select></label><button type="button" className="qtrip-primary" disabled={busy} onClick={runImport}>加入攻略</button></div>
      </>}</>:<p>对话里收藏的文案、图片和分日行程会出现在这里。</p>}
    </section>}
    <div className="qtrip-summary"><h3>{view==='ideas'?'待安排':'行程'}</h3><span>{view==='ideas'?plan.ideas.length+' 项':plan.days.length+' 天'}</span>
      {view==='ideas'&&<button type="button" className="qtrip-sub qtrip-add-idea" onClick={()=>draft({item:newTripItem(),from:'ideas',to:'ideas',uploads:[]})}><Icon name="plus" size={15}/>添加候选</button>}
      {view==='itinerary'&&hasDistances&&<button type="button" className="qtrip-distance" role="switch" aria-checked={distances} onClick={()=>setDistances(!distances)}>直线距离<i/></button>}
    </div>
    {view==='ideas'?renderGroup('ideas','待安排','',plan.ideas):<>{plan.days.map((day,i)=>renderGroup(day.id,'Day '+(i+1),day.title,day.items))}
    <button type="button" className="qtrip-addday" disabled={busy} onClick={async()=>{const day=newTripDay();if(await persist(p=>({...p,days:[...p.days,day]}),'已添加一天'))openDestination(day.id);}}><Icon name="plus" size={15}/>添加一天</button></>}</>}
    {note&&<p role="status" className="qtrip-feedback">{note}</p>}</>}
    </div></div>
    {mapScope==='all'&&<aside className="qtrip-overview-map" aria-label="全程地图"><TripMap items={allItems} routeItems={plan.days.flatMap(day=>day.items)} onCloseOverview={()=>setMapScope(undefined)}/></aside>}
    {confirm&&<ConfirmDialog destructive title={confirm.title} text={confirm.text} confirmLabel={confirm.label} busy={busy} onClose={()=>setConfirm(undefined)} error={error} onConfirm={()=>void confirm.save().then(ok=>{if(ok)setConfirm(undefined);})}/>}
  </div>;
}
