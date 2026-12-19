import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../../src/components/ui/ai/PromptField';
import {CopyAction,RetryAction} from '../../../src/components/ui/ai/ResponseActions';
import {StreamingResponse,useVisibleReply} from '../../../src/components/ui/ai/StreamingResponse';
import {streamingMarkdownPreview} from '../../../src/components/ui/ai/streamPacing';
import {InlineAiStatus} from '../../../src/components/ui/ai/InlineAiStatus';
import {WebSearch} from '../../../src/components/ui/ai/WebSearch';
import {useEffect,useLayoutEffect,useState,useRef} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {AgentLogo} from '../../../src/components/ui/AgentLogo';
import {TOOL_LABELS,type ToolId} from '../../../src/integration/contracts';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {editStudio,applyDraft,stopStudio,type studioJob} from '../../../src/data/studioStore';
import {dayHeading,dayBody,modeName,planFromResult,resultPlaces,referenceSources,travelIntent,planIntent,
  draftDayLabel,type StudioTurn,type StudioMode,type StudioProgress,type StudioResult} from '../../../src/data/travelStudio';
import {ReceiptFlightCards} from '../ReceiptFlightCards';
import {Picture} from './Pictures';
import {useStudio,message} from './context';
import {useMemo} from 'react';
import {budgetFor} from '../../../src/data/studioBudget';
import {ComposeAs,Mark} from './StudioTools';

type Job=ReturnType<typeof studioJob>;
export const progressLabel:Record<StudioProgress['stage'],string>={
  searching:'正在梳理',checking:'核对来源与地点',photos:'查找地点实景',supplement:'补充不同角度的实景',
  costs:'查找票价、住宿与每日开销',rechecking:'复核行程与时刻',reconciling:'检查调整后的衔接'
};
export function Author({name,turn}:{name?:string;turn?:StudioTurn}){
  const title=name&&Object.prototype.hasOwnProperty.call(TOOL_LABELS,name)?TOOL_LABELS[name as ToolId]:name;
  return <div className="qds-author">
    {name&&title?<AgentLogo agent={{id:name,name:title,color:'var(--qr-ink)'}} tool={name} size={22}/>:<Icon name="message" size={18}/>}
    <b>{title||'一起梳理'}</b>
    {turn?.result&&<details className="qds-process">
      <summary>整理过程 <Icon name="chevron-down" size={11}/></summary>
      <div><span>{new Date(turn.at).toLocaleTimeString('zh-CN')}　收到想法</span>
        {turn.result.shape.sources.length>0&&<span>返回 {turn.result.shape.sources.length} 个来源</span>}
        {turn.result.review?.done&&<span>已核对日程，调整 {turn.result.review.changed.length} 天</span>}
        {turn.result.shape.profiles.length>0&&<span>为 {turn.result.shape.profiles.filter(p=>p.photos.length).length} 处地点找到照片</span>}
        <span>{turn.result.stats.length} 次 Agent 请求 · {turn.applied?'已写入':'已保留回复'}</span></div>
    </details>}
  </div>;
}

const travelMode=(turn:StudioTurn)=>['explore','consult','plan'].includes(turn.mode);
function studioActivity(job:NonNullable<Job>,travel:boolean) {
  const p=job.progress;
  const looking=travel&&['searching','photos','costs','supplement'].includes(p.stage);
  const label=p.stage==='searching'&&travel?'正在查找旅行资料':progressLabel[p.stage];
  const detail=p.stage==='rechecking'&&p.reviewCount?p.reviewCount+' 项':
    p.stage==='photos'&&p.photoCount?p.photoCount+' 张':p.stage==='supplement'&&p.missing?p.missing+' 处':undefined;
  const state=looking?'researching':p.stage!=='searching'?'analyzing':p.text?'writing':'thinking';
  return {looking:looking&&!job.cancelled,label:state==='writing'?'正在撰写':label,detail,state} as const;
}
export function StudioStatus({job,turn}:{job:NonNullable<Job>;turn?:StudioTurn}) {
  const {state,label,detail}=studioActivity(job,!!turn&&travelMode(turn));
  return <InlineAiStatus state={state} label={job.cancelled?'正在停止':label}
    detail={job.cancelled?undefined:detail} latticeAt={turn?.at}/>;
}



function Responses({result}:{result:StudioResult}){
  const {go,open,places}=useStudio();
  const s=result.shape;
  const matches=resultPlaces(result).map(place=>places.find(v=>v.key===place.key)||place);
  return <>
    {matches.length>0&&<div className="qds-suggestions">
      {matches.slice(0,3).map(p=><button type="button" key={p.profile.id} onClick={()=>open(p)}>
        <span className="qds-visual"><Picture photos={p.profile.photos} alt={p.name}/></span><span>{p.name}<small>{p.kind}</small></span>
      </button>)}
      <button type="button" className="qds-text" onClick={()=>go('explore')}>看全部地点 <Icon name="arrow-right" size={14}/></button>
    </div>}
    {s.legs.map(([a,b,m,title,from,to,info,,sources,basis,fee,backup],i)=><details className="qds-leg-answer" key={i}>
      <summary>{a} – {b}　{title||modeName[m]}<small>{from} → {to} · {basis==='dated'?'有日期来源':basis==='reference'?'参考时刻':'建议'}</small></summary>
      <p>{info}</p>{fee&&<p>{fee}</p>}{backup&&<p>{backup}</p>}{referenceSources(s.sources,sources).map(([id,name,url])=><a key={id} href={url} target="_blank" rel="noreferrer">{name} ↗</a>)}
    </details>)}
    {!!s.flights.length&&<button className="qds-action" type="button" onClick={()=>go('traffic')}><Icon name="plane" size={14}/>查看 {s.flights.length} 个航班</button>}
    {s.tables.map((t,i)=><details className="qds-leg-answer" key={i} open><summary>{t.label} · {t.printed}</summary>
      {t.directions.map(([dir,slots],k)=><p key={k}>{dir}　{slots.join('　')}</p>)}</details>)}
  </>;
}

export function FlightReplies({result}:{result:StudioResult}){
  const s=result.shape;
  const keys=[...new Set(s.flights.map(f=>JSON.stringify(f.slice(2,5))))];
  return <>{keys.map(key=>{
    const list=s.flights.filter(f=>JSON.stringify(f.slice(2,5))===key);
    const [,,from,to,date]=list[0];
    const offers=list.map(([airline,flightNumber,,,,departure,arrival,priceBasis,ids])=>({
      airline,flightNumber,departure,arrival,priceBasis,sourceUrl:referenceSources(s.sources,ids)[0]?.[2]
    }));
    return <ReceiptFlightCards key={key} result={{from,to,date,directOnly:false,offers,checkedAt:result.at}}/>;
  })}</>;
}

export function Draft({turn,close}:{turn:StudioTurn;close:()=>void}){
  const {note,notify,go}=useStudio();
  const [pending,toggle]=useState(false);
  const r=turn.result!,s=r.shape;
  const plan=useMemo(()=>planFromResult(r),[r]);
  const ledger=useMemo(()=>budgetFor(plan,r),[plan,r]);
  const valid=turn.mode==='write'?!!s.document:!!s.days.length&&s.days.every(d=>d.events.length)&&!r.review?.left.some(q=>q.level>=40);
  async function apply(){
    toggle(true);
    try{await applyDraft(note,turn.id);close();go('body');notify('已写入正文，可撤销')}
    catch(e){notify(message(e),true)}finally{toggle(false)}
  }
  return <ModalDialog className="qds-modal qds-draft" aria-label="预览新稿" onDismiss={close} busy={pending}>
    <header><strong>{s.title||'预览新稿'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      {s.document?<ResultMarkdown text={s.document}/>:<>
        <p>{s.answer}</p>{r.review?.left.map((v,i)=><p key={i} className="qds-risk">{v.why}</p>)}
        {plan.days.map((d,i)=><details key={d.id}><summary>{dayHeading(d,i,s.start)}</summary><p>{dayBody(d,i,s.start,ledger,r).split('\n').slice(1).join('\n')}</p></details>)}
      </>}
    </div>
    <footer><button type="button" className="qds-action" onClick={close}>保留当前稿</button>
      {turn.applied?<span className="qds-meta">历史版本</span>:valid?<button type="button" disabled={pending} className="qr-primary-action" onClick={()=>void apply()}>替换正文{turn.mode==='plan'?'和日程':''}</button>:<span className="qds-risk">日程还不完整，保留原稿</span>}</footer>
  </ModalDialog>;
}

function Reply({turn,live}:{turn:StudioTurn;live?:Job}){
  const {busy,ask,go,note,notify,studio}=useStudio();
  const [review,show]=useState(false);
  const receipt=turn.result,s=receipt?.shape;
  const travel=travelMode(turn);
  const p=live?.progress;
  const activity=live&&studioActivity(live,travel);
  const fresh=useRef(!receipt);
  const received=useRef(false);
  useLayoutEffect(()=>{if(live?.progress.text)received.current=true;},[live?.progress.text]);
  const answer=s?.answer||'';
  const display=useVisibleReply(answer,!!receipt&&fresh.current&&!received.current);
  const typing=display!==answer;
  const doc=!!s&&(!!s.document||!!s.days.length);
  const active=turn.applied&&(turn.mode==='plan'?studio.activePlanId===turn.id:
    [...studio.turns].reverse().find(t=>t.applied)?.id===turn.id);
  const retry=()=>ask(turn.mode,turn.question);
  const vote=(v:'up'|'down')=>void editStudio(note.id,(_,s)=>{
    const t=s.turns.find(t=>t.id===turn.id);
    if(t)t.feedback=t.feedback===v?undefined:v;
  }).catch(e=>notify(message(e),true));
  return <article className="qds-turn">
    <div className="qds-me">{!!turn.imageCount&&<small>时刻表 · {turn.imageCount} 张</small>}{turn.question}</div>
    {live&&p&&!receipt?<div className="qds-progress" aria-busy="true">
      <Author name={p.provider}/>
      <WebSearch rows={p.preview?.shape.sources} searching={activity?.looking} defaultOpen={activity?.looking}
        label={activity?.looking?[activity.label,activity.detail].filter(Boolean).join(' · '):undefined}/>
      {p.text&&<StreamingResponse text={p.text} className="qds-stream" active={!live.cancelled}><ResultMarkdown text={streamingMarkdownPreview(p.text)}/></StreamingResponse>}
      {!activity?.looking&&<div className="qds-status"><StudioStatus job={live} turn={turn}/></div>}
      {!!p.outline?.length&&<details className="qds-sources">
        <summary>{draftDayLabel(p)}</summary>
        {p.outline.map((v,i)=><p key={i}>{i+1}　{v}</p>)}</details>}
    </div>:receipt&&s?<div className="qds-answer" data-fresh={fresh.current||undefined}>
      <Author name={receipt.stats[0]?.provider} turn={turn}/>
      <WebSearch rows={s.sources}/>
      <StreamingResponse text={display} active={typing}>
        <ResultMarkdown text={typing?streamingMarkdownPreview(display):display}/>
      </StreamingResponse>
      {!typing&&<>
      {receipt.unstructured&&<p className="qds-meta">已保留原回复，这次未生成结构化卡片。</p>}
      {doc?<button type="button" className="qds-receipt" onClick={()=>active?go('body'):show(true)}>
        <span className="qds-visual" data-trip={!!s.days.length}>
          <span className="qds-page"><Icon name={s.days.length?'map':'box'} size={14}/><strong>{s.title||note.title}</strong><i/><i/><i/></span>
        </span>
        <span><small>{s.days.length?'旅行手册 · '+s.days.length+' 天 · '+s.days.reduce((n,d)=>n+d.events.length,0)+' 项活动':'可编辑文档'}</small>
          <b>{s.title||note.title}</b><span className="qds-brief">{s.answer||s.document?.slice(0,88)}</span><em>{active?'打开正文':turn.applied?'回看这版':'预览新稿'} <Icon name="external" size={12}/></em></span>
      </button>:<Responses result={receipt}/>}
      {!doc&&!!receipt.review?.left.length&&<button className="qds-text qds-risk" type="button" onClick={()=>go('sources')}><Icon name="alert" size={13}/>{receipt.review.left.length} 项需核对</button>}
      {!doc&&!!s.check.length&&<details className="qds-sources"><summary>还需确认</summary>{s.check.map((x,i)=><p key={i}>{x}</p>)}</details>}
      <button className="qds-text qds-cite" type="button" onClick={()=>go('sources')}><Icon name="link" size={14}/>原稿与来源</button>
      <div className="qds-reply-tools" data-slot="streaming-response-actions">
        <CopyAction value={()=>s.answer}/>
        {!turn.imageCount&&<RetryAction disabled={busy} onRetry={retry}/>}
        <button type="button" aria-label="有帮助" title="有帮助" aria-pressed={turn.feedback==='up'} onClick={()=>vote('up')}><Icon name="thumb-up" size={14}/></button>
        <button type="button" aria-label="没帮助" title="没帮助" aria-pressed={turn.feedback==='down'} onClick={()=>vote('down')}><Icon name="thumb-down" size={14}/></button>
      </div>
      </>}
    </div>:<div className="qds-interrupted"><p>{turn.error||'上次整理中断，原话已保留。'}</p>
      {turn.imageCount?<button className="qds-action" type="button" onClick={()=>go('traffic')}>重新选择图片</button>:
        <button type="button" className="qds-action" disabled={busy} onClick={retry}>重试<Icon name="refresh" size={14}/></button>}</div>}
    {review&&<Draft turn={turn} close={()=>show(false)}/>}
  </article>;
}
export function StudioChat({hidden,job,close,quote,clear}:{hidden:boolean;job:Job;close:()=>void;quote:string;clear:()=>void}){
  const {studio,ask,go,notify,note,addMaterial}=useStudio();
  const [text,change]=useState('');
  const [excerpt,saveExcerpt]=useState(false);
  const list=useRef<HTMLDivElement>(null),field=useRef<HTMLTextAreaElement>(null);
  const near=useRef(true);
  const travel=studio.kind==='travel'||travelIntent(text),busy=!!job;
  const latest=studio.turns.at(-1);
  const send=(action?:StudioMode)=>{
    if(!action&&excerpt){
      if(!text.trim()){field.current?.focus();return}
      const content=[quote,text].filter(Boolean).join('\n');
      void editStudio(note.id,(_,draft)=>{
        if(draft.clips.some(c=>c.body===content))throw Error('已存入来源');
        draft.clips.push({id:crypto.randomUUID(),title:content.slice(0,24),body:content,url:''});
      }).then(()=>{change('');clear();saveExcerpt(false);notify('已存到来源与素材')},e=>notify(message(e),true));
      return;
    }
    const choice=action||(planIntent(text)?'plan':travel?'consult':'note');
    const q=text.trim()||(choice==='write'?'把对话和我的想法整理成一篇完整文档。':
      choice==='plan'?'按我的想法和已选地点生成完整旅行手册，排好每天的路线和衔接。':
      choice==='explore'?'根据我想玩的，找 6 个值得去的地点，带上真实照片和玩法。':'');
    if(!q||busy){field.current?.focus();return}
    const content=quote?'引用正文「'+quote+'」\n'+q:q;
    if(content.length>6000){notify('引用和问题合计请控制在 6000 字以内。',true);return}
    near.current=true;ask(choice,content);change('');clear();saveExcerpt(false);
  };
  useLayoutEffect(()=>{if(quote)field.current?.focus()},[quote]);
  useLayoutEffect(()=>{
    const host=list.current;
    if(host&&!hidden&&near.current)host.scrollTop=host.scrollHeight;
  },[latest?.id,latest?.result,latest?.error,job,hidden]);
  useEffect(()=>{
    const box=list.current,thread=box?.firstElementChild;
    if(!box||!thread||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>{if(near.current)box.scrollTop=box.scrollHeight});
    observer.observe(thread);return ()=>observer.disconnect();
  },[]);
  return <aside className="qds-chat" aria-label="一起梳理" hidden={hidden}>
    <div className="qds-chat-head"><Icon name="message" size={17}/><b>一起梳理</b>
      <button type="button" className="qds-text" onClick={()=>go('sources')}><Icon name="attachment" size={14}/>素材{studio.clips.length?' '+studio.clips.length:''}</button>
      <button type="button" className="qds-icon" onClick={close} aria-label="收起一起梳理"><Mark name="panel" size={15}/></button>
    </div>
    <div className="qds-thread" ref={list} onScroll={e=>{
      const box=e.currentTarget;near.current=box.scrollHeight-box.scrollTop-box.clientHeight<88;
    }}><div>
      {!!(note.expansions.length||note.records?.length)&&<button className="qds-past qds-action" type="button" onClick={()=>go('sources')}>
        <Icon name="message" size={14}/>原笔记 · {[note.expansions.length?note.expansions.length+' 轮问答':'',note.records?.length?note.records.length+' 条摘录':''].filter(Boolean).join('、')} <Icon name="chevron-right" size={13}/>
      </button>}
      {studio.turns.map(t=><Reply key={t.id} turn={t} live={job?.id===t.id?job:undefined}/>)}
      {!studio.turns.length&&<div className="qds-empty"><p>继续说说想法，或选中正文里的一段来提问。</p></div>}
    </div></div>
    <form className="qds-compose" data-slot="prompt-box" onSubmit={e=>{e.preventDefault();send()}}>
      {quote&&<button type="button" className="qds-quote" onClick={clear} aria-label="移除选段">{quote.slice(0,60)} <Icon name="close" size={13}/></button>}
      <PromptField hints={excerpt||quote?undefined:['把这一段整理成清单…','还想补充哪些细节？']} ref={field} value={text} onChange={e=>change(e.target.value)} rows={1} maxLength={6000}
        placeholder={excerpt?'记下原文，存到来源与素材…':'选一段修改，或补充新想法…'} aria-label="继续梳理"
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)send()}}}/>
      <div className="qds-actions">
        <button type="button" className="qds-icon" aria-label="添加素材" title="添加素材" onClick={addMaterial}><Icon name="plus" size={17}/></button>
        <ComposeAs send={send}/>
        <span className="qds-local-draft">本机草稿</span>
        <button type="button" className="qds-text" onClick={()=>{saveExcerpt(!excerpt);field.current?.focus()}} aria-pressed={excerpt}><Icon name="link" size={14}/>摘录</button>
        <PromptButton type={busy?'button':'submit'} className="qr-primary-action" stopping={busy} size={17}
          disabled={busy?job.cancelled:!text.trim()} aria-label={busy?'停止生成':excerpt?'存为摘录':'发送'} title={busy?'停止生成':undefined}
          onClick={busy?()=>void stopStudio(note.id).catch(e=>notify(message(e),true)):undefined}/>
      </div>
    </form>
    <small className="qds-quiet">本机保存 · {busy?'整理中，可切换页面':excerpt?'摘录只保存到当前笔记':'按原话和所选素材整理'}</small>
  </aside>;
}
