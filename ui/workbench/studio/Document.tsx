import {useState,useRef} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {Icon} from '../../../src/components/ui/Icon';
import {writeStudioText,canSync,type studioJob} from '../../../src/data/studioStore';
import {dateNotice,subjectCover,dayHeading,travelDay,type StudioResult} from '../../../src/data/travelStudio';
import {exportStudio} from '../../../src/data/studioExport';
import {Picture} from './Pictures';
import {useStudio,message} from './context';
import {DayTimeline,DayMap,PlanPrompt} from './Journey';

type Job=ReturnType<typeof studioJob>;
function Verification({result}:{result:StudioResult}){
  const {review,ground}=result;
  const refs=ground?.rail.filter(r=>r.checkedRoute&&r.arr).length||0;
  if(!review)return null;
  return <details className="qds-audit">
    <summary><Icon name="check-square" size={15}/>行程核对
      <span>{[refs?refs+' 段铁路有参考时刻':'',review.changed.length?'已调整 '+review.changed.length+' 天':''].filter(Boolean).join(' · ')}</span>
      <b className={review.left.length?'qds-risk':'qds-ok'}>{review.left.length?review.left.length+' 项待核':'已检查安排'}</b>
      <Icon name="chevron-down" size={14}/></summary>
    <div>{review.reason&&<p>{review.reason}</p>}
      {review.left.map((v,i)=><p key={i}>{v.day?'第 '+v.day+' 天　':''}{v.why}</p>)}
      {review.changed.length>0&&<p>根据原始建议和可查的时刻表调整了第 {review.changed.join('、')} 天。可在来源中查看初稿的问题。</p>}
      {!!ground?.holidays?.length&&<p>{ground.holidays.map(h=>h.day+' '+h.label).join(' · ')}</p>}
      <p>班次及营业时间以出行当天运营方公告为准。</p></div>
  </details>;
}

function Outline({job}:{job:NonNullable<Job>}){
  const {text,outline,stage,preview,photoCount,missing}=job.progress;
  const reviewing=['checking','reconciling','rechecking'].includes(stage);
  return <div className="qds-outline" aria-busy="true">
    <h2>{reviewing?'核对日程与衔接':preview?.shape.title||'正在整理你的想法'}</h2>
    {text&&<p>{text}</p>}
    {preview?.shape.places.length?<p className="qds-meta">{preview.shape.places.length} 个地点　{preview.shape.sources.length} 个来源{photoCount?'　'+photoCount+' 张照片':''} · {stage==='supplement'?'正在补 '+missing+' 处实景':reviewing?'核对中':'正在找照片'}</p>:null}
    {outline?.length?<ol>{outline.map((v,i)=>{
      const d=preview?.shape.days[i];
      return <li key={i}><span>{i+1}</span>{d?<details><summary>{v}<small>{d.events.length} 项</small></summary>
        {d.events.map(([a,b,,name],k)=><p key={k}><time>{a} – {b}</time>{name}</p>)}</details>:v}</li>;
    })}</ol>:
      <div className="qds-skeleton"><b className="qds-wave"/><span className="qds-wave"/><span className="qds-wave"/></div>}
  </div>;
}
export function Document({job,edit,quote}:{job:Job;edit:()=>void;quote:(v:string)=>void}){
  const {note,studio,tab,places,plan,result,go,selectDay,ask,busy,open}=useStudio();
  const [selection,set]=useState('');
  const content=useRef<HTMLElement>(null);
  const travel=studio.kind==='travel',guide=tab==='guide',ready=!!plan&&(guide||!!result&&canSync(note));
  const start=plan?.schedule?.startDate;
  const s=result?.shape,changed=plan?dateNotice(plan,result):'';
  const cover=subjectCover(places,studio.seed);
  const hero=cover?.place;
  if(guide&&!plan)return <PlanPrompt/>;
  function selected(){
    const s=window.getSelection();
    set(s?.anchorNode&&s.focusNode&&content.current?.contains(s.anchorNode)&&content.current.contains(s.focusNode)?s.toString().trim().slice(0,2200):'');
  }
  return <article className="qds-pad qds-doc" ref={content} onMouseUp={selected} onKeyUp={selected}>
    {ready&&hero&&<button type="button" className="qds-cover qds-visual" onClick={()=>open(hero,cover.photo.url)} aria-label={'查看封面地点 '+hero.name}>
      <Picture photos={[cover.photo,...hero.profile.photos]} full alt={hero.name}/><span><Icon name="map-pin" size={13}/>{hero.name}</span>
    </button>}
    <div className="qds-paper-head">
      {ready&&plan&&<div className="qds-meta"><Icon name="map" size={15}/> {s?.area||'旅行手册'}　{start&&start+' 至 '+travelDay(start,plan.days.length-1)}　{plan.days.length} 天</div>}
      <h1>{note.title}</h1>
      <div className="qds-actions">
        <button type="button" className="qds-text" onClick={edit}><Icon name="pencil" size={14}/>修改</button>
        {travel&&<button type="button" className="qds-text" onClick={()=>go('explore')}><Icon name="map-pin" size={14}/>探索地点</button>}
        {plan&&<button type="button" className="qds-text" onClick={()=>go('schedule')}><Icon name="calendar" size={14}/>调整日程</button>}
        <button type="button" className="qds-text" onClick={()=>go('sources')}><Icon name="link" size={14}/>查看来源</button>
      </div>
    </div>
    {selection&&<button type="button" className="qds-quote-btn qr-primary-action" onMouseDown={e=>e.preventDefault()} onClick={()=>{
      quote(selection);set('');window.getSelection()?.removeAllRanges();
    }}><Icon name="reply" size={14}/>带选段追问</button>}
    {job&&!ready&&!studio.manual&&!studio.generated?<Outline job={job}/>:
      ready&&plan?<>{changed?<div className="qds-advice"><p>{changed}</p><button type="button" className="qds-action" disabled={busy} onClick={()=>ask('plan','按已选的新日期逐日复核时刻、换乘和预约条件。保留我自己添加或调整过的安排。')}>按新日期复核</button></div>:result&&<Verification result={result}/>}
      {!changed&&s?.answer&&<p className="qds-lead">{s.answer}</p>}
      {!changed&&!!s?.assumptions.length&&<details className="qds-sources"><summary>日期与住宿假设</summary>{s.assumptions.map((v,i)=><p key={i}>{v}</p>)}</details>}
      <div className="qds-pills qds-jumps" aria-label="跳转到某一天">
        {plan.days.map((d,i)=><button type="button" key={d.id} onClick={()=>{
          selectDay(i);document.getElementById('qds-chapter-'+d.id)?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
        }} title={d.title}>第 {i+1} 天</button>)}
      </div>
      {plan.days.map((d,i)=><section className="qds-chapter" key={d.id} id={'qds-chapter-'+d.id}>
        <div className="qds-section-head"><h2>{dayHeading(d,i,start)}</h2><button type="button" className="qds-text" onClick={()=>{selectDay(i);go('schedule')}}>
          <Icon name="calendar" size={14}/>调整</button></div>
        <div className="qds-chapter-grid"><DayMap day={d} index={i} embedded/><DayTimeline day={d} index={i}/></div>
      </section>)}
      {!!s?.check.length&&<section className="qds-checks"><h2>出发前核对</h2>{s.check.map((v,i)=><p key={i}>{v}</p>)}</section>}
    </>:<>
      {note.body!==note.title&&<ResultMarkdown text={note.body}/>}
      {!!plan&&<div className="qds-actions"><button type="button" className="qds-action" onClick={()=>go('guide')}>看最新行程与地图 <Icon name="arrow-right" size={13}/></button></div>}
      {!busy&&!studio.generated&&<div className="qds-empty">
        <button type="button" className="qr-primary-action" onClick={()=>ask(travel?'plan':'write',travel?'把我们的想法和选好的地点排成完整旅行手册。':'按上面的对话整理为完整文档。')}>{travel?'生成旅行手册':'整理成文档'}<Icon name="arrow-right" size={14}/></button>
      </div>}
    </>}
  </article>;
}

export function Sources(){
  const {studio,go,note}=useStudio();
  return <section className="qds-pad qds-source-list">
    <div className="qds-section-head"><h2>来源与原话</h2><button type="button" className="qds-action" onClick={()=>go('body')}>返回正文</button></div>
    {studio.clips.length>0&&<><h3>我的灵感</h3>{studio.clips.map(c=>c.url?<a key={c.id} href={c.url} rel="noreferrer" target="_blank">{c.title} ↗</a>:<p key={c.id}>{c.body}</p>)}</>}
    {!studio.turns.length&&!studio.fromExisting&&<p>{studio.seed}</p>}
    {!!note.expansions.length&&<details className="qds-sources qds-previous">
      <summary>原笔记的 {note.expansions.length} 轮问答</summary>
      {note.expansions.map(e=><details key={e.id}><summary>{e.question}</summary>
        {e.selection?.quote&&<blockquote>{e.selection.quote}</blockquote>}
        <ResultMarkdown text={e.answer}/></details>)}
    </details>}
    {!!note.records?.length&&<details className="qds-sources qds-previous">
      <summary>原笔记的 {note.records.length} 条摘录</summary>
      {note.records.map(r=><details key={r.id}><summary>{r.title||r.body.slice(0,36)}</summary><ResultMarkdown text={r.body}/></details>)}
    </details>}
    {[...studio.turns].reverse().map(t=>{
      const r=t.result;
      return <article key={t.id}>
        <span className="qds-meta">{new Date(t.at).toLocaleString('zh-CN')}{!!t.imageCount&&'　附 '+t.imageCount+' 张图'}</span>
        <h3>{t.question}</h3>{t.error&&<p>{t.error}</p>}
        {r&&<><p>{r.shape.answer}</p>
          {r.review&&<Verification result={r}/>}
          {!!r.review?.issues.length&&<details className="qds-sources"><summary>初稿的核对记录</summary>{r.review.issues.map((issue,i)=><p key={i}>{issue.day?'第 '+issue.day+' 天 · ':''}{issue.why}</p>)}</details>}
          {r.shape.sources.map(([id,name,url])=><a key={id} href={url} target="_blank" rel="noreferrer"><Icon name="link" size={13}/><span>{name||new URL(url).hostname}</span>
            <small>{new URL(url).hostname}</small><Icon name="external" size={12}/></a>)}
        </>}</article>;
    })}
  </section>;
}

export function TextEditor({close,editor}:{close:()=>void;editor:()=>void}){
  const {note,notify}=useStudio();
  const [base]=useState(note);
  const [title,name]=useState(base.title),[body,change]=useState(base.body);
  const [saving,toggle]=useState(false),[issue,warn]=useState(''),[confirm,leave]=useState(false);
  const dirty=title!==base.title||body!==base.body;
  const cancel=()=>dirty&&!confirm?leave(true):close();
  async function save(deep=false){
    if(saving)return;
    toggle(true);
    try{
      if(dirty)await writeStudioText(base,title.trim()||'未命名笔记',body);
      close();if(deep)editor();else if(dirty)notify('已保存正文');
    }catch(e){warn(message(e))}finally{toggle(false)}
  }
  return <ModalDialog aria-label="编辑正文" className="qds-modal qds-writing" onDismiss={cancel} busy={saving} initialFocus="textarea">
    <header><strong>编辑正文</strong><DialogCloseButton label="关闭编辑" onClick={cancel}/></header>
    <input aria-label="标题" value={title} onChange={e=>name(e.target.value)}/>
    <textarea aria-label="正文内容" value={body} onChange={e=>{change(e.target.value);leave(false)}}/>
    {issue&&<p role="alert">{issue}</p>}
    {dirty&&note.projectTripPlan&&<p className="qds-meta">手动编辑后正文独立保存。日程、地图和手册仍同步更新。</p>}
    <footer><button type="button" className="qds-action" onClick={()=>void save(true)}>{dirty?'保存并打开完整编辑器':'完整编辑器'}</button>
      <button type="button" className="qds-text" onClick={cancel}>{confirm?'放弃修改':'取消'}</button>
      <button type="button" className="qr-primary-action" disabled={saving} onClick={()=>void save()}>保存</button></footer>
  </ModalDialog>;
}
export function ExportDocument({close}:{close:()=>void}){
  const {note,plan}=useStudio();
  function save(format:'csv'|'html'|'md'){
    const body=exportStudio(note,format);
    const href=URL.createObjectURL(new Blob([body],{type:'text/'+(format==='md'?'markdown':format)+';charset=utf-8'}));
    const a=document.createElement('a');a.download=(note.title||'笔记').replace(/[\\/:*?"<>|]/g,'_').slice(0,90)+'.'+format;
    a.href=href;a.click();setTimeout(()=>URL.revokeObjectURL(href),45000);close();
  }
  return <ModalDialog className="qds-modal qds-export" aria-label="导出笔记" onDismiss={close} dismissOnBackdrop>
    <header><strong>导出笔记</strong><DialogCloseButton label="关闭" onClick={close}/></header>
    <button type="button" onClick={()=>save('html')}><Icon name="box" size={18}/>网页手册 · HTML <small>实景照片与地图链接需联网</small></button>
    {plan&&<button type="button" onClick={()=>save('csv')}><Icon name="table" size={18}/>逐日行程表 · CSV <small>可用 Excel 编辑</small></button>}
    <button type="button" onClick={()=>save('md')}><Icon name="pencil" size={18}/>正文 · Markdown</button>
  </ModalDialog>;
}
