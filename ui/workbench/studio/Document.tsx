import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {journalPlate} from '../../../src/data/editionPlates';
import {materialLabel} from '../../../src/data/materialLabel';
import {tripChecks} from '../../../src/data/studioConnections';
import {remainingReview} from '../../../src/data/tripReview';
import {BodyEditor} from './BodyEditor';
import {savePastedDraft} from '../../../src/data/notePaste';
import {useDocumentEdits} from './useDocumentEdits';
import {StreamingResponse} from '../../../src/components/ui/ai/StreamingResponse';
import {useEffect,useState,useRef,useMemo} from 'react';
import {AgendaDays,DayNavigation} from './Schedule';
import {budgetFor} from '../../../src/data/studioBudget';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {Icon} from '../../../src/components/ui/Icon';
import {TripOriginals} from './TripOriginals';
import {ChooseReference} from './AddMaterial';
import {documentAppendix,planResult} from '../../../src/data/travelStudio';
import {editStudio,writeStudioText,linkedGuide,saveGuideText,type studioJob} from '../../../src/data/studioStore';
import {guideHeader,draftDayLabel,draftRailLabel,planFromResult,subjectCover,dayHeading,daySubject,travelDay,type StudioResult} from '../../../src/data/travelStudio';
import {loadTripImages,publicationResources} from '../../../src/data/tripPublicationPictures';
import {prepareHandbookCovers} from './handbookCovers';
import {readPublicationGuides,type PublicationGuides} from '../../../src/data/tripPublicationGuides';
import {readGuidePage,readSubjectPortrait} from './VisitGuide';
import {desktopHost} from '../../../src/integration/desktop';
import {saveProjectDocument} from '../../../src/integration/projectDocuments';
import {exportStudio,linkedHandbook} from '../../../src/data/studioExport';
import {journalLayout} from '../../../src/data/travelJournal';
import {Picture} from './Pictures';
import {useStudio,message} from './context';
import {Choices,Mark} from './StudioTools';
import {newTripItem} from '../../../src/data/tripPlan';
import {StudioStatus} from './StudioChat';
import {PaperText} from './PaperText';
import {BudgetButton} from './Budget';
import {TravelStrip} from './TravelStrip';
import {DayTimeline,DayMap,PlanPrompt} from './Journey';

type Job=ReturnType<typeof studioJob>;
function Verification({result}:{result:StudioResult}){
  const {studio,plan}=useStudio();
  const active=plan&&studio.activePlanId===result.requestId;
  const {review,ground}=result;
  const refs=ground?.connections?.filter(v=>v.selected).length??ground?.rail.filter(r=>r.checkedRoute&&r.arr).length??0;
  if(!review)return null;
  const remaining=active?tripChecks(plan,result):remainingReview(result);
  return <details className="qds-audit">
    <summary><Icon name="check-square" size={15}/>{active?'当前行程核对':'原建议核对'}
      <span>{active?'':[refs?refs+' 段铁路有参考时刻':'',review.changed.length?'已调整 '+review.changed.length+' 天':''].filter(Boolean).join(' · ')}</span>
      <b className={remaining.length?'qds-risk':'qds-ok'}>{remaining.length?remaining.length+' 项待核':'已检查安排'}</b>
      <Icon name="chevron-down" size={14}/></summary>
    <div>{!active&&review.reason&&<p>{review.reason}</p>}
      {remaining.map((v,i)=><p key={i}>{v.day?'第 '+v.day+' 天　':''}{v.why}</p>)}
      {!active&&review.changed.length>0&&<p>根据原始建议和可查的时刻表调整了第 {review.changed.join('、')} 天。可在来源中查看初稿的问题。</p>}
      {!!ground?.holidays?.length&&<p>{ground.holidays.map(h=>h.day+' '+h.label).join(' · ')}</p>}
      <p>班次及营业时间以出行当天运营方公告为准。</p></div>
  </details>;
}

function Outline({job,trip}:{job:NonNullable<Job>;trip:boolean}){
  const {studio}=useStudio();
  const {text,outline,stage,preview,photoCount}=job.progress;
  const shape=preview?.shape,days=shape?.days;
  const names=days?.length?days.map(d=>d.name):outline;
  const turn=studio.turns.find(t=>t.id===job.id);
  // The quote reply only includes services without a fare. Count the same
  // accepted quotes and direct railway fares as the final document.
  const prices=useMemo(()=>preview?.shape?.days?.length&&preview.ground?
    budgetFor(planFromResult(preview),preview).prices.length:0,[preview]);
  const stats=[shape?.places.length?shape.places.length+' 处地点':'',shape?.sources.length?shape.sources.length+' 个来源':'',
    draftRailLabel(job.progress),prices?prices+' 笔参考价':'',
    photoCount?photoCount+' 张照片':''].filter(Boolean);
  const activePhotos=stage==='supplement'?job.progress.albumSearch:undefined;
  const thumbnails=activePhotos&&shape?shape.profiles.filter(p=>p.photos.length).slice(0,3):[];
  return <div className="qds-outline" aria-busy="true">
    <div className="qds-draft-progress">
      <StudioStatus job={job} turn={turn}/>
    </div>
    {stats.length>0&&<p className="qds-meta">{stats.join('　·　')}</p>}
    {!!activePhotos?.length&&<div className="qds-photo-step">
      {thumbnails.length>0&&<span aria-hidden="true">{thumbnails.map(p=><span key={p.id}><Picture photos={p.photos} alt=""/></span>)}</span>}
      <small>{job.progress.alternateGallery?'换来源再找':'正在补图'} · {activePhotos.slice(0,2).join('、')}{activePhotos.length>2?'等 '+activePhotos.length+' 处':''}</small>
    </div>}
    {(!trip||!days?.length)&&text&&<StreamingResponse text={text} active={!job.cancelled}/>}
    {names?.length?<ol>{names.map((v,i)=>{
      const d=days?.[i],when=shape?.start&&travelDay(shape.start,i);
      return <li key={i}><span>{i+1}</span>{d?<details><summary>
        {when&&<time>{when.slice(5).replace('-','/')}</time>}<b>{v}</b><small>{d.events.length} 项</small><Icon name="chevron-down" size={13}/>
      </summary>
        {d.events.map(([a,b,,name],k)=><p key={k}><time>{a} – {b}</time>{name}</p>)}</details>:v}</li>;
    })}</ol>:!text&&!job.cancelled&&<div className="qds-skeleton" aria-hidden="true"><b className="qds-wave"/><span className="qds-wave"/><span className="qds-wave"/></div>}
    {trip&&<p className="qds-meta">可以先看草稿或切到其他页面。整理完成后，手册会保存在这篇笔记里。</p>}
  </div>;
}
function shortDate(iso:string){return Number(iso.slice(5,7))+' 月 '+Number(iso.slice(8))+' 日'}
import {PageTools} from './NotePages';
export function Document({job,edit,quote,undo}:{job:Job;edit:(component?:string)=>void;undo?:()=>void;quote:(v:string)=>void}){
  const {note,studio,tab,places,plan,result,go,selectDay,ask,busy,open,dates,day,arrange,addMaterial}=useStudio();
  const content=useRef<HTMLElement>(null);
  const travel=studio.kind==='travel',guide=tab==='guide',ready=!!plan&&(guide||linkedGuide(note));
  const start=plan?.schedule?.startDate;
  const s=result?.shape,{lead,notice:changed,checks}=guideHeader(plan,result);
  const cover=subjectCover(places,studio.seed,plan);
  const [failed,skip]=useState(new Set<string>());
  const hero=cover?.place;
  const scene=cover&&[cover.photo,...cover.place.profile.photos].find(p=>!failed.has(p.url));
  const last=start&&plan&&travelDay(start,plan.days.length-1);
  const range=last&&start?shortDate(start)+' – '+(start.slice(0,7)===last.slice(0,7)?Number(last.slice(8))+' 日':shortDate(last)):'';
  const headline=guide&&plan?plan.title||note.title:note.title;
  const jacket=travel&&!scene&&!!(plan||studio.generated||studio.fromExisting);
  const art=useMemo(()=>jacket?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(journalPlate()):'',[jacket]);
  const linked=linkedGuide(note);
  const tools=useDocumentEdits(linked,undo);
  const [editing,showTools]=useState(false);
  const {selection}=tools;
  const composing=!!job&&!ready&&!studio.manual&&!studio.generated&&!job.progress.planning;
  const firstPlan=composing&&studio.turns.some(t=>t.id===job.id&&t.mode==='plan');
  const preview=firstPlan?job?.progress.preview?.shape:undefined;
  const draftLabel=firstPlan&&job?draftDayLabel(job.progress):'';
  const docHead=<div className="qds-paper-head">
    <div className="qds-meta">
      {firstPlan?<><Mark name="guide" size={14}/>{preview?.area||'旅行手册'}　·　{draftLabel||'草稿'}</>:ready&&plan?<><Icon name="map" size={15}/>{s?.area||'旅行手册'}{guide&&<span>　/　旅行手册</span>}
        {!guide&&<>{start&&<span>·　{shortDate(start)}起</span>}<span>·　{plan.days.length} 天</span><button onClick={dates} type="button">调整</button></>}
      </>:<><Mark name="body" size={14}/>{studio.format||'笔记'}</>}
    </div>
    <h1>{firstPlan?preview?.title||job?.progress.title||'正在规划你的行程':guide?headline||'未命名笔记':<PaperText label="笔记标题" field="title" value={note.title}/>}</h1>
    {guide&&<button type="button" className="qds-date-link" title="修改行程日期" onClick={dates}>{range||'选择出发日期'}</button>}
  </div>;
  if(guide&&!plan)return <PlanPrompt/>;
  function selected(e:{target:EventTarget}){
    if(e.target instanceof Element&&e.target.closest('.qds-shelf,.qds-quote-btn,dialog,.qsentence-card,button,input,textarea'))return;
    if(content.current)tools.select(content.current);
  }
  return <article className="qds-pad qds-doc" data-travel={travel||undefined} ref={content} onMouseUp={selected} onKeyUp={selected}>
    {ready&&hero&&scene&&<button type="button" className="qds-cover qds-visual" onClick={()=>open(hero,scene.url)} aria-label={'查看封面地点 '+hero.name}>
      <Picture wait photos={[scene]} full alt={hero.name} onFail={url=>skip(old=>new Set(old).add(url))}/>{!guide&&<span><Icon name={placeIcon(hero.point.kind||hero.kind,hero.name)} size={13}/>{hero.name}</span>}
    </button>}
    {art&&<div className="qds-cover qds-journal-art"><img src={art} alt=""/><span>封面插画</span></div>}
    {docHead}
    {!guide&&!firstPlan&&<div className="qds-actions qds-shelf" role="toolbar" aria-label="文档工具栏">
      {ready&&<button type="button" className="qds-text" aria-expanded={editing} onClick={()=>showTools(!editing)}>
        <Icon name="pencil" size={14}/>编辑工具<Icon name={editing?'chevron-down':'chevron-right'} size={12}/></button>}
      {(!ready||editing)&&tools.controls}
      {(!ready||editing||tools.undo)&&<button type="button" className="qds-icon" title={tools.caption} aria-label={tools.caption} disabled={busy||!tools.undo} onClick={tools.undo}><Icon name="undo" size={16}/></button>}
      {(!ready||editing)&&<>
      <Choices name="添加组件" trigger={<><Icon name="plus" size={14}/>添加组件</>} options={[
        ...(travel?[{name:'日程安排',icon:'calendar' as const,run:()=>arrange(newTripItem(),day)},{name:'探索地点',icon:'map-pin' as const,run:()=>go('explore')}]:[]),
        {name:'文本段落',icon:'pencil',run:()=>edit('\n\n')},
        {name:'待办清单',icon:'check-square',run:()=>edit('\n\n- [ ] ')},
        {name:'表格',icon:'table',run:()=>edit('\n\n| 项目 | 说明 |\n| --- | --- |\n|  |  |\n')}
      ]}/>
      <button type="button" className="qds-text" onClick={addMaterial}><Icon name="attachment" size={14}/>素材</button>
      </>}
      {plan&&<BudgetButton/>}
      {!travel&&<PageTools/>}
      {(!travel||!ready||editing)&&<button type="button" className={(travel?'qds-icon':'qds-text')+' qds-edit-text'} title="编辑正文" aria-label="编辑正文" onClick={()=>edit()}><Icon name="pencil" size={14}/>{!travel&&'编辑正文'}</button>}
      {ready&&!editing&&<button type="button" className="qds-text qds-edit-text" onClick={()=>go('schedule')}><Icon name="list-bullets" size={14}/>调整行程</button>}
    </div>}
    {tools.dialogs}
    {selection&&<div className="qds-quote-btn">
      {!guide&&tools.selectionButton}
      <button type="button" className="qr-primary-action" onMouseDown={e=>e.preventDefault()} onClick={()=>{
        quote(selection.slice(0,2200));tools.clear();
      }}><Icon name="reply" size={14}/>带选段追问</button>
    </div>}
    {composing?<Outline job={job} trip={firstPlan}/>:
      ready&&plan?<>{changed?<div className="qds-advice"><p>{changed}</p><button type="button" className="qds-action" disabled={busy} onClick={()=>ask('plan','按已选的新日期逐日复核时刻、换乘和预约条件。保留我自己添加或调整过的安排。')}>按新日期复核</button></div>:!guide&&<TravelStrip/>}
      {(lead||(!guide&&linked&&!changed))&&<p className="qds-lead">{!guide&&linked?<PaperText label="行程导语" hint="写一段行程导语…" field="preface" value={lead??''}/>:lead}</p>}
      {guide&&!changed&&<TravelStrip/>}
      {guide?<AgendaDays reading/>:<>
        <DayNavigation view="body" days={plan.days}/>
        {plan.days.map((d,i)=><section className="qds-chapter" key={d.id} id={'qds-chapter-'+d.id}>
          <div className="qds-section-head"><h2>{linked?<>{dayHeading({...d,title:''},i,start)}　<PaperText field={{day:d.id}} hint="添加小标题" source={d.title} value={daySubject(d.title,travelDay(start,i))} label={'第 '+(i+1)+' 天标题'}/></>:dayHeading(d,i,start)}</h2><button type="button" className="qds-text" aria-label={'在第 '+(i+1)+' 天加一站'} onClick={()=>{selectDay(i);arrange(newTripItem(),i)}}>
            <Icon name="plus" size={14}/>加一站</button></div>
          <div className="qds-chapter-grid"><DayMap day={d} index={i} embedded/><DayTimeline day={d} index={i}/></div>
        </section>)}
      </>}
      {!changed&&!!s?.assumptions.length&&<details className="qds-sources"><summary>日期与住宿假设</summary>{s.assumptions.map((v,i)=><p key={i}>{v}</p>)}</details>}
      {!!checks.length&&<section className="qds-checks"><h2>出发前核对</h2>{checks.map((v,i)=><p key={i}>{v}</p>)}</section>}
      {linked&&!!tools.body&&tools.provider(<ResultMarkdown documentBody note={note} text={tools.body}/>)}
    </>:<>
      {note.body!==note.title&&tools.provider(<ResultMarkdown documentBody note={note} text={note.body}/>)}
      {!!plan&&<div className="qds-actions"><button type="button" className="qds-action" onClick={()=>go('guide')}>看最新行程与地图 <Icon name="arrow-right" size={13}/></button></div>}
      {!busy&&!studio.generated&&<div className="qds-empty">
        <button type="button" className="qr-primary-action" onClick={()=>ask(travel?'plan':'write',travel?'请结合我的偏好和想去的地点，给出逐日路线建议，供我挑选。':'按上面的对话整理为完整文档。')}>{travel?'让 Agent 建议日程':'整理成文档'}<Icon name="arrow-right" size={14}/></button>
      </div>}
    </>}
  </article>;
}

export function Sources({append}:{append:(value:string)=>void}){
  const {studio,note,notify}=useStudio();
  const [adding,pick]=useState(false);
  const detach=(id:string)=>void editStudio(note.id,(_,s)=>{s.clips=s.clips.filter(c=>c.id!==id)}).then(
    ()=>notify('已从素材移除'),e=>notify(message(e),true));
  const history=<>
    <div className="qds-section-head"><h3>{studio.kind==='travel'?'对话共享素材':'这篇笔记的素材'}</h3>
      <button type="button" className="qds-text" onClick={()=>pick(true)}><Icon name="plus" size={15}/>引用笔记</button></div>
    {studio.clips.map(c=>{
      const {heading}=materialLabel(c);
      return <div className="qds-citation" key={c.id}>
      <details><summary>{heading}</summary>
        {c.body&&<p>{c.body}</p>}{c.url&&<a href={c.url} rel="noreferrer" target="_blank">打开网页 ↗</a>}
        {c.addedAt&&<small>引用的版本　{new Date(c.addedAt).toLocaleString()}</small>}
        <button type="button" className="qds-text" onClick={()=>append(c.body||c.url)}>加入正文</button>
      </details>
      <button type="button" className="qds-icon" onClick={()=>detach(c.id)} aria-label={'移除素材 '+heading}><Icon name="close" size={14}/></button>
    </div>})}
    {!studio.clips.length&&<p>没有引用其他笔记。</p>}
    {adding&&<ChooseReference close={()=>pick(false)}/>}
    <h3>你写下的原话</h3>
    {!studio.turns.length&&!studio.fromExisting&&<div className="qds-citation"><p>{studio.seed}</p>
      <button type="button" className="qds-text" onClick={()=>append(studio.seed)}><Icon name="plus" size={14}/>加入正文</button></div>}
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
        <div className="qds-citation">
          <time title={new Date(t.at).toLocaleString('zh-CN')}>{new Date(t.at).toLocaleDateString('zh-CN',{month:'long',day:'numeric'})}{!!t.imageCount&&'　附 '+t.imageCount+' 张图'}</time>
          <p>{t.question}</p>
          <button type="button" className="qds-text" onClick={()=>append(t.question)}><Icon name="plus" size={14}/>加入正文</button>
        </div>
        {t.error&&<p>{t.error}</p>}
        {r&&<>
          {r.review&&<Verification result={r}/>}
          <details className="qds-source-look">
            <summary>{r.shape.sources.length?'查阅 '+r.shape.sources.length+' 个来源和回复':'查看回复'}<Icon name="chevron-down" size={14}/></summary>
            <p>{r.shape.answer}</p>
            {!!r.review?.issues.length&&<details className="qds-sources"><summary>初稿的核对记录</summary>{r.review.issues.map((issue,i)=><p key={i}>{issue.day?'第 '+issue.day+' 天 · ':''}{issue.why}</p>)}</details>}
            {r.shape.sources.map(([id,name,url])=><a key={id} href={url} target="_blank" rel="noreferrer"><Icon name="link" size={13}/><span>{name||new URL(url).hostname}</span>
              <small>{new URL(url).hostname}</small><Icon name="external" size={12}/></a>)}
          </details>
        </>}</article>;
    })}
    <small>素材按添加时的版本保存。营业时间、班次与价格请在出发前核实。</small>
  </>;
  return <section className="qds-pad qds-source-list">
    {studio.kind==='travel'?<><TripOriginals/><details className="qds-material-history"><summary>引用笔记与对话来源</summary>{history}</details></>:<><h2>来源与素材</h2>{history}</>}
  </section>;
}

export function TextEditor({close,append}:{append?:string;close:()=>void}){
  const {note,notify}=useStudio();
  const [base]=useState(note);
  const [images]=useState(()=>new Map<string,File>());
  const structured=linkedGuide(base),source=structured?documentAppendix(base.studio):base.body;
  const originalLead=guideHeader(base.projectTripPlan,base.studio&&planResult(base.studio)).lead;
  const [lead,intro]=useState(originalLead);
  const [title,name]=useState(base.title),[body,change]=useState(source+(append||''));
  const [saving,toggle]=useState(false),[issue,warn]=useState(''),[confirm,leave]=useState(false);
  const dirty=title!==base.title||body!==source||lead!==originalLead;
  const cancel=()=>dirty&&!confirm?leave(true):close();
  async function save(){
    if(saving)return;
    toggle(true);
    try{
      if(dirty)await savePastedDraft(body,images,(text,files)=>structured?
        saveGuideText(base,title,lead,text,files):writeStudioText(base,title.trim()||'未命名笔记',text,false,files));
      close();if(dirty)notify('已保存正文');
    }catch(e){warn(message(e))}finally{toggle(false)}
  }
  return <ModalDialog aria-label="编辑正文" className="qds-modal qds-writing" onDismiss={cancel} busy={saving} initialFocus="textarea">
    <header><strong>编辑正文</strong><DialogCloseButton label="关闭编辑" onClick={cancel}/></header>
    <input aria-label="标题" value={title} onChange={e=>name(e.target.value)}/>
    {structured&&<div className="qds-guide-editor">
      <label>导语<textarea aria-label="导语" value={lead} rows={3} onChange={e=>{intro(e.target.value);leave(false)}}/></label>
      <small>每天的安排在行程卡上调整，保存后会同步到这里。下方是手册末尾的补充内容。</small>
    </div>}
    <BodyEditor body={body} note={base} images={images} disabled={saving} travel={note.studio?.kind==='travel'} append={!!append} change={value=>{change(value);leave(false)}}/>
    {issue&&<p role="alert">{issue}</p>}
    <footer>
      <button type="button" className="qds-text" onClick={cancel}>{confirm?'放弃修改':'取消'}</button>
      <button type="button" className="qr-primary-action" disabled={saving} onClick={()=>void save()}>保存</button></footer>
  </ModalDialog>;
}
export function ExportDocument({close}:{close:()=>void}){
  const {note,plan,notify}=useStudio();
  const load=desktopHost()?.travelPicture,read=desktopHost()?.travelPlaces;
  const resources=useMemo(()=>publicationResources(note),[note]);
  const task=useRef<AbortController|undefined>(undefined);
  const [status,update]=useState('');
  const [online,choose]=useState<typeof resources>();
  const [personal,include]=useState<typeof resources>();
  const canEmbed=!!(load&&resources.urls.length||resources.guides.subjects.size);
  const requests=read?resources.guides.requests.size:0;
  useEffect(()=>{
    update('');
    return ()=>{task.current?.abort();task.current=undefined};
  },[note.id,note.revision]);
  function stop(){
    task.current?.abort();task.current=undefined;
    include(undefined);choose(undefined);update('');
  }
  async function withPhotos(linked=false){
    if(task.current)return;
    const token=new AbortController();
    task.current=token;
    const signal=token.signal;
    const extra=!!requests&&online===resources;
    update('正在准备手册…');
    try{
      const guides=await readPublicationGuides(resources.guides,{signal,readPage:readGuidePage,portrait:readSubjectPortrait,read:extra?read:undefined,
        progress:(done,total)=>update('正在查询吃住行攻略 · '+done+' / '+total)});
      if(signal.aborted)return;
      const pictures=resources.withGuides(guides),count=new Set(pictures.urls).size;
      const covers=personal===resources?await prepareHandbookCovers(note.id,resources.covers,signal):undefined;
      if(signal.aborted)return;
      const images=canEmbed&&(!linked||pictures.previews.size)
        ?await loadTripImages(pictures,load??(async()=>''),signal,linked,(done,total)=>{
          if(!signal.aborted)update('正在准备实景 · '+done+' / '+total);
        },covers?.remaining):undefined;
      if(signal.aborted)return;
      const summary=[];
      if(covers)summary.push('我的地点封面 '+covers.images.size+' / '+resources.covers.size+' 张'+
        (covers.images.size<resources.covers.size?'，其余未能嵌入':''));
      if(images&&!linked){
        const left=count-images.size;
        summary.push('已嵌入 '+images.size+' 张图片'+(left?'，另有 '+left+' 张保留原链接':''));
      }
      if(extra){
        const added=[...guides.values()].filter(g=>g.visit).length;
        summary.push('吃住行攻略已补充 '+added+' / '+requests+' 处'+(added<requests?'，其余保留原卡':''));
      }
      await save('html',images,summary.join(' · '),linked,guides,covers?.images);
    }catch(e){if(!signal.aborted){stop();notify(message(e),true)}}
  }
  async function save(format:'csv'|'html'|'md',images?:Map<string,string>,summary?:string,linked=false,guides?:PublicationGuides,covers?:Map<string,string>){
    try {
      update('正在保存…');
      const signal=task.current?.signal;
      const paper=format==='html'&&(note.studio?.kind==='travel'||note.projectTripPlan)&&journalLayout(note.studio?.journalLayout).id==='field'
        ?await import('./fieldPaper').then(m=>m.fieldPaper).catch(()=>undefined):undefined;
      if(signal?.aborted)return;
      const path=await saveProjectDocument({projectId:note.studio?.work?.owner?.project,title:note.title||'笔记',
        format,text:linked&&images?linkedHandbook(note,images,guides,covers,paper):exportStudio(note,format,images,guides,covers,paper)});
      if(path||summary)notify([summary,path&&'已保存到 '+path].filter(Boolean).join(' · '));
      close();
    }catch(e){stop();notify(message(e),true);}
  }
  return <ModalDialog className="qds-modal qds-export" aria-label="导出笔记" onDismiss={close} dismissOnBackdrop>
    <header><strong>导出笔记</strong><DialogCloseButton label="关闭" onClick={close}/></header>
    {status?<><div className="qds-embed" role="status">{status}</div>
      {status!=='正在保存…'&&<button type="button" onClick={stop}><Icon name="close" size={18}/>取消准备</button>}</>:<>
    {resources.covers.size>0&&<label className="qds-export-guides">
      <input type="checkbox" checked={personal===resources} onChange={e=>include(e.target.checked?resources:undefined)}/>
      <span>附上我的地点封面<small>含 {resources.covers.size} 张照片，分享 HTML 时可见。</small></span>
    </label>}
    {requests>0&&<label className="qds-export-guides">
      <input type="checkbox" checked={online===resources} onChange={e=>choose(e.target.checked?resources:undefined)}/>
      <span>联网补充吃住行攻略<small>仅查询已选的 {requests} 个公开地点，结果只写入 HTML 手册</small></span>
    </label>}
    {canEmbed&&<button type="button" onClick={()=>void withPhotos()}><Icon name="picture" size={18}/>带配图的手册 · HTML <small>离线看图，缺图保留原链接</small></button>}
    <button type="button" onClick={()=>void withPhotos(true)}><Icon name="box" size={18}/>网页手册 · HTML <small>
      {!resources.urls.length&&note.studio?.kind==='travel'?'可离线阅读，打开地图链接需联网':'部分照片和地图需联网'}
    </small></button>
    {plan&&<button type="button" onClick={()=>save('csv')}><Icon name="table" size={18}/>逐日行程表 · CSV <small>可用 Excel 编辑</small></button>}
    <button type="button" onClick={()=>save('md')}><Icon name="pencil" size={18}/>正文 · Markdown
      {!plan&&note.studio?.kind==='travel'&&!!note.studio.favorites.length&&<small>含想去清单</small>}</button></>}
  </ModalDialog>;
}
