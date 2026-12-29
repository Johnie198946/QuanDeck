import {useId,useLayoutEffect,useRef,useState} from 'react';
import {ConfirmDialog} from '../../../src/components/ui/ConfirmDialog';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {editStudio} from '../../../src/data/studioStore';
import {followScope,followSummary,followState,visibleFollows,locateTarget,type FollowCommand,type NoteFollow,type FollowReview} from '../../../src/data/noteFollow';
import {workQuoteSelection} from '../../../src/data/workPaper';
import type {OpenStart,Controls} from './FollowContext';
import {AddMaterial} from '../studio/AddMaterial';
import {I} from './common';
import {FollowDialog,FollowMark} from './FollowDialog';
import {useFollowing} from './FollowContext';
import {dateLabel,enableFollow,followHost,followMessage,FollowSetupDialog,type FollowStart} from './FollowSetup';

type Row={note:KnowledgeNote;f:NoteFollow};
type Act=(action:Exclude<FollowCommand['action'],'create'|'edit'>,rows?:number[])=>void;
type Flush=()=>Promise<KnowledgeNote|undefined>;
function sorted(notes:KnowledgeNote[]){
 const rank=(f:NoteFollow)=>f.review?0:f.error?1:f.ended?4:f.paused?3:2;
 return notes.filter(n=>!n.archivedAt).flatMap(note=>(note.agentFollows??[]).map(f=>({note,f})))
   .sort((a,b)=>rank(a.f)-rank(b.f)||b.f.created-a.f.created);
}
function badge(list:NoteFollow[]){
 const reviews=list.filter(f=>f.review).length,errors=list.filter(f=>f.error&&!f.paused).length;
 const active=list.filter(f=>!f.paused&&!f.ended).length;
 return {label:reviews?'待确认 '+reviews:errors?'需处理 '+errors:active?'跟进中 '+active:'已暂停 '+list.length,attention:!!(reviews||errors)};
}
export function FollowStatus({note,open}:{note:KnowledgeNote;open:()=>void}){
 const list=visibleFollows(note);
 const controls=useFollowing();
 if(!list.length&&note.agentFollows?.length)return <button type="button" className="qf-badge" aria-haspopup="dialog"
   title="查看历史或新建跟进" onClick={open}><FollowMark size={16}/>跟进记录</button>;
 if(!list.length)return controls?<button type="button" className="qf-badge" data-new disabled={controls.disabled}
   onClick={()=>controls.start()} title="让 Agent 按条件或每周跟进这篇笔记" aria-haspopup="dialog">
    <FollowMark size={16}/>跟进</button>:null;
 const {label,attention}=badge(list);
 return <button type="button" className="qf-badge" data-attention={attention} aria-haspopup="dialog" title="管理笔记跟进" onClick={open}>
   <FollowMark size={16}/><span key={label}>{label}</span>
 </button>;
}
function Review({note,f,r,run,busy,issue,footer}:{footer:HTMLElement|null;note:KnowledgeNote;f:NoteFollow;r:FollowReview;run:Act;busy:boolean;issue:string}){
 const [selected,pick]=useState(r.edits.map(e=>e.row));
 let columns:string[]=[],moved=false;
 try{const loc=locateTarget(note,f.target);columns=loc.matrix?.cells?.[0]??[];moved=loc.stamp!==r.target}catch{moved=true}
 return <>
   <div className="qf-summary"><p>{r.summary}</p>
    {r.edits.length>1&&<button type="button" disabled={busy||moved} onClick={()=>pick(selected.length===r.edits.length?[]:r.edits.map(e=>e.row))}>{selected.length===r.edits.length?'取消全选':'全选'}</button>}
   </div>
   {r.edits.map((e,index)=>{
     const checked=selected.includes(e.row);
     const name=e.row?'第 '+e.row+' 行 · '+e.before[0]:e.before.length?'替换选段':'追加到文末';
     return <section className="qf-edit" key={e.row} data-picked={checked} style={{animationDelay:Math.min(index,5)*36+"ms"}}>
       <label className="qf-choice"><input type="checkbox" checked={checked} disabled={busy||moved} aria-label={'采纳'+name}
         onChange={()=>pick(checked?selected.filter(n=>n!==e.row):[...selected,e.row])}/><strong>{e.row?e.before[0]||name:name}</strong>{e.row>0&&!!e.before[0]&&<small>第 {e.row} 行</small>}</label>
       {e.after.map((value,i)=>value===e.before[i]?null:<div key={i} className="qf-diff">
        {e.row>0&&<small>{columns[i]||'第 '+(i+1)+' 列'}</small>}
        {e.before[i]&&<><del>{e.before[i]}</del><I n="arrow-right" size={15}/></>}
        <ins>{value}</ins>
       </div>)}
       {e.proof.map((proof,i)=><blockquote key={i}><small><I n="link" size={13}/>{proof.label}</small>“{proof.quote}”</blockquote>)}
     </section>;
   })}
   {!!r.uncertain.length&&<div className="qf-unsure"><strong><I n="alert" size={15}/>依据不足，保留原文</strong>{r.uncertain.map((s,i)=><p key={i}>{s}</p>)}</div>}
   {moved&&<p role="alert">原文已有改动，不能直接采纳这次建议。</p>}
   {footer&&createPortal(<div className="qf-line qf-actions">
    <button type="button" disabled={busy} onClick={()=>run('dismiss')}>{r.edits.length?'暂不修改':'知道了'}</button>
    {!f.paused&&!f.ended&&(moved||issue||!r.edits.length)&&<button type="button" onClick={()=>run('refresh')} disabled={busy}>重新核对</button>}
    {!!r.edits.length&&<button type="button" className="primary" disabled={busy||!selected.length||moved} onClick={()=>run('accept',selected)}><I n="check" size={16}/>采纳 <span key={selected.length}>{selected.length}</span> 处</button>}
   </div>,footer)}
 </>;
}
function FollowSignal({f,ending}:{f:NoteFollow;ending:boolean}){
 const state=useRef<HTMLSpanElement>(null);
 const done=!!f.ended&&!f.review;
 useLayoutEffect(()=>{
   if(ending&&done)state.current?.closest('h2')?.focus({preventScroll:true});
 },[ending,done]);
 const label=done?(ending?'跟进已结束':f.reason||'已结束'):ending?'正在结束…':followState(f);
 const phase=done?'done':ending?'working':f.review?'attention':f.paused?'paused':
   f.error?'attention':f.running||f.manual?'working':'active';
 const hint=done?dateLabel(f.ended!):ending?'':f.review?dateLabel(f.review.at):
   f.paused||f.error||f.running||f.manual?'':f.trigger.kind==='weekly'&&f.next?'下次 '+dateLabel(f.next):
   f.trigger.kind==='condition'?f.trigger.keywords:'等待新材料';
 return <span className="qf-follow-state" role="status" data-phase={phase} ref={state}>
   <span className="qf-dial" key={phase} aria-hidden="true">
     {done?<I n="check" size={18}/>:phase==='paused'?<I n="pause" size={15}/>:phase==='attention'?<I n={f.error?'alert':'check-square'} size={16}/>:<i/>}
   </span>
   <strong key={label}>{label}</strong>
   {hint&&<small title={hint}>{hint}</small>}
 </span>;
}

function Entry({row,open,busy,issue,run,add,visit,footer,edit,inlineStatus,ending,stop}:{
 row:Row;open?:()=>void;busy:boolean;issue:string;run:Act;add:()=>void;visit?:()=>void;
 edit:()=>void;footer:HTMLElement|null;inlineStatus:boolean;ending:boolean;stop:()=>void;
}){
 const {f,note}=row,t=f.trigger;
 const [more,expand]=useState(false);
 const toggle=useRef<HTMLButtonElement>(null),details=useId();
 const done=!!f.ended&&!f.review;
 const canUndo=f.applied&&!f.running&&!f.review&&f.applied.revision===note.revision;
 const ready=!f.paused&&!f.running&&!f.review&&!f.error&&!f.manual;
 const title=note.title.trim()||'未命名笔记';
 const subject=f.target.kind==='note'?title:f.target.kind==='quote'?'「'+f.label+'」':f.label;
 const summary=[visit&&subject!==title&&subject,f.goal!==subject&&(!visit||f.goal!==title)&&f.goal].filter(Boolean).join(' · ');
 return <article className="qf-entry" data-expanded={more}
   onKeyDown={event=>{
     if(event.key==='Escape'&&more&&!event.nativeEvent.isComposing){
       event.preventDefault();expand(false);toggle.current?.focus();
     }
   }}>
  {inlineStatus&&<FollowSignal f={f} ending={ending}/>}
  <h3>{visit?<button type="button" className="qf-link" disabled={busy} onClick={visit} title={title}>
    <span>{title}</span><I n="diagonal-arrow" size={16}/></button>:<span title={subject}>{subject}</span>}</h3>
  {summary&&<p className="qf-goal" title={summary}>{summary}</p>}
  {!!f.error&&<p role="alert">{f.error}</p>}
  {f.review&&!open&&<Review footer={footer} note={note} f={f} r={f.review} key={f.review.id} run={run} busy={busy} issue={issue}/>}
  {!f.review&&f.last&&<p className="qf-follow-receipt" key={f.last.at}>
    <I n={f.error?'alert':'check-circle'} size={15}/><span>{f.last.text}</span><small>{dateLabel(f.last.at)}</small>
  </p>}
  {issue&&<p role="alert">{issue}</p>}
  {done?canUndo&&<div className="qf-finished">
    <button type="button" disabled={busy} onClick={()=>run('undo')}><I n="undo2" size={14}/>撤销采纳</button>
  </div>:<fieldset disabled={busy||ending} className="qf-tools">
    {!f.ended&&<button type="button" className="qf-stop" onClick={stop}><i aria-hidden="true"/>{ending?'正在结束…':'结束跟进'}</button>}
    <span className="grow"/>
    <button type="button" className="qf-more" ref={toggle} aria-label="更多操作" title={more?'收起操作':'更多操作'} aria-expanded={more}
      aria-controls={details} onClick={()=>expand(!more)}><I n="options" size={18}/></button>
    {f.review?open&&<button type="button" className="primary" onClick={open}>查看建议{f.review.edits.length?' · '+f.review.edits.length+' 处':''}</button>:
     f.paused?<button type="button" className="primary" onClick={()=>run('resume')}><I n="play" size={15}/>继续跟进</button>:
     f.error?<button type="button" className="primary" onClick={()=>run('retry')}><I n="refresh" size={15}/>重试</button>:
     ready?<button type="button" className="primary" onClick={add}><I n="plus" size={16}/>补充材料</button>:null}
    <div id={details} className="qf-extra" hidden={!more}>
      <p>{f.label} · {followSummary(t)}{t.kind==='weekly'&&t.project?'（含所属项目进展）':''} · {f.agent.name}{f.until&&' · 截至 '+f.until}</p>
      {canUndo&&<button type="button" onClick={()=>run('undo')}><I n="undo2" size={14}/>撤销采纳</button>}
      {!f.ended&&<>
        {ready&&t.kind!=='condition'&&<button type="button" onClick={()=>{expand(false);run('check')}}><I n="refresh" size={14}/>{t.kind==='weekly'?'现在起草':'核对现有材料'}</button>}
        {!f.running&&!f.review&&<button type="button" onClick={edit}><I n="pencil" size={14}/>修改跟进</button>}
        {(!f.paused||f.review)&&<button type="button" onClick={()=>{expand(false);run(f.paused?'resume':'pause')}}><I n={f.paused?'play':'pause'} size={14}/>{f.paused?'继续跟进':'暂停'}</button>}
      </>}
    </div>
  </fieldset>}
 </article>;
}

function FollowList({notes,close,create,visit,focus,flush}:{
 notes:KnowledgeNote[];close:()=>void;create?:()=>void;visit?:(id:string)=>void;focus?:string;flush?:Flush;
}){
 const {toast}=useWorkdeck();
 const [selected,show]=useState(focus),[error,warn]=useState<{id:string;text:string}>();
 const [editing,edit]=useState<Row>();
 const [discard,confirm]=useState<Row>(),[ending,end]=useState<string>();
 const [adding,add]=useState<KnowledgeNote>(),[busy,wait]=useState(false),lock=useRef(false);
 const entries=sorted(notes),active=entries.filter(({f})=>!f.ended||f.review);
 const history=entries.filter(({f})=>f.ended&&!f.review);
 // Keep the affected rule on screen through the write and the library refresh,
 // even when the next active rule belongs to a different note.
 const current=entries.find(({f})=>f.id===(ending??selected));
 async function run({note,f}:Row,action:Parameters<Act>[0],rows?:number[]){
   if(lock.current)return;
   lock.current=true;wait(true);warn(undefined);
   if(action==='end')end(f.id);
   try{
     if(flush&&(action==='accept'||action==='undo')){
       const written=await flush();
       if(!written||written.revision!==note.revision)throw Error('正文已更新，请重新核对。');
     }
     await followHost()({action,rows,noteId:note.id,id:f.id,version:f.version,revision:note.revision,scope:followScope(note)});
     if(action==='accept')toast('已采纳 '+rows?.length+' 处，可在跟进中撤销');
   }catch(e){
     if(action==='end')end(undefined);
     warn({id:f.id,text:followMessage(e)});
   }
   finally{wait(false);lock.current=false}
 }
 const [footer,place]=useState<HTMLDivElement|null>(null);
 const single=current??(active.length===1?active[0]:undefined);
 const reviewing=!!single?.f.review;
 if(editing){
   const {note,f}=editing;
   return <FollowSetupDialog note={note} start={{target:f.target,intent:{goal:f.goal,trigger:f.trigger}}} editing={f}
     close={()=>edit(undefined)} save={async setup=>{
       await followHost()({action:'edit',id:f.id,version:f.version,noteId:note.id,revision:note.revision,scope:followScope(note),setup});
       edit(undefined);show(f.id);toast('跟进设置已保存');
     }}/>;
 }
 const item=(r:Row)=><Entry footer={footer} edit={()=>edit(r)} key={r.f.id} row={r} busy={busy} issue={error?.id===r.f.id?error.text:''}
   inlineStatus={single!==r||reviewing} ending={ending===r.f.id}
   stop={()=>r.f.review?confirm(r):void run(r,'end')}
   add={()=>add(r.note)} run={(a,rows)=>void run(r,a,rows)}
   open={!current&&active.length>1?()=>show(r.f.id):undefined}
   visit={visit?()=>{close();visit(r.note.id)}:undefined}/>;
 return createPortal(<div className="qd-writing qfollow">
  <FollowDialog kind={reviewing?'review':'manage'} title={reviewing?'核对修改建议':'笔记跟进'} busy={busy} close={()=>{if(!lock.current)close()}}
    fallbackFocus={visit?'.qhp-projects .qh-home-add':'.qf-badge'}
    heading={!reviewing&&single&&<FollowSignal f={single.f} ending={ending===single.f.id}/>}
    tools={<>
      {current&&entries.length>1&&<button type="button" className="qf-header-action" disabled={busy}
        onClick={()=>{end(undefined);show(undefined)}}><I n="list-bullets" size={16}/>全部跟进</button>}
      {!reviewing&&create&&<button type="button" className="qf-header-action" aria-label="新建跟进" title="新建跟进" disabled={busy} onClick={create}><I n="plus" size={18}/></button>}
    </>}
    foot={reviewing&&<div ref={place}/>}>
    {!current&&!active.length&&<div className="qf-empty"><FollowMark size={30}/><p>目前没有正在跟进的事项。</p></div>}
    {(current?[current]:active).map(item)}
    {!current&&!!history.length&&<details className="qf-history"><summary>已结束 · {history.length}</summary>{history.map(item)}</details>}
  </FollowDialog>
  {discard&&createPortal(<ConfirmDialog title="结束这条跟进？" text="待确认的建议将被丢弃，笔记正文保持不变。"
    destructive="discard" confirmLabel="确认结束" onClose={()=>confirm(undefined)}
    onConfirm={()=>{confirm(undefined);void run(discard,'end')}}/>,document.body)}
  {adding&&<div className="qds-work"><AddMaterial follow existing={adding.studio?.clips??[]} close={()=>add(undefined)} save={clip=>{
   add(undefined);
   void editStudio(adding.id,(n,s)=>{
     if(followScope(n)!==followScope(adding))throw Error('笔记归属已变化，请重新打开。');
     if(!s.clips.some(c=>c.url===clip.url&&c.body===clip.body))s.clips.push(clip);
   }).then(()=>toast('已添加到笔记')).catch(e=>toast(followMessage(e),'error'));
  }}/></div>}
 </div>,document.body);
}
export function useFollowPanel(note:KnowledgeNote,flush:Flush,disabled:boolean){
 const {toast}=useWorkdeck();
 const [setup,configure]=useState<{note:KnowledgeNote;start:FollowStart}>();
 const [panel,present]=useState<{focus?:string}>();
 const opening=useRef(false);
 async function open(seed?:OpenStart){
   if(opening.current||setup||panel&&!seed)return;
   if(!seed){present({});return}
   if(disabled){toast('请先完成当前操作。','error');return}
   opening.current=true;
   try{
     const saved=await flush();
     const latest=(await readKnowledge()).notes.find(n=>n.id===note.id&&!n.archivedAt);
     if(!saved||!latest||latest.revision!==saved.revision||followScope(latest)!==followScope(note))
       throw Error('笔记已有变化，请重新打开。');
     const start:FollowStart={intent:seed.intent,target:seed.target,saved:seed.saved};
     if(seed.quote&&seed.blocks){
       const selection=workQuoteSelection(seed.blocks,seed.quote,latest.body);
       if(!selection)throw Error('选段已改变，请重新选择。');
       start.target={kind:'quote',selection};
     }
     if(start.target){
       const target=start.target,loc=locateTarget(latest,target);
       const existing=visibleFollows(latest).find(f=>{
         if(f.target.kind!==target.kind||f.trigger.kind!=='change')return false;
         try{return locateTarget(latest,f.target).start===loc.start}catch{return false}
       });
       if(existing){present({focus:existing.id});return}
     }
     present(undefined);configure({note:latest,start});
   }catch(e){toast(followMessage(e),'error')}
   finally{opening.current=false}
 }
 const controls:Controls={disabled,start:(seed={})=>void open(seed),manage:()=>void open()};
 const dialog=setup&&setup.note.id===note.id?<FollowSetupDialog {...setup} close={()=>configure(undefined)} save={async value=>{
   const id=await enableFollow(setup.note,value);
   configure(undefined);present({focus:id});toast('已开启跟进');
 }}/>:panel?<FollowList notes={[note]} flush={flush} close={()=>present(undefined)} focus={panel.focus} create={disabled?undefined:()=>controls.start()}/>:null;
 return {controls,dialog};
}
export function FollowCenter({notes,project,visit}:{notes:KnowledgeNote[];project?:string;visit:(id:string)=>void}){
 const [opened,show]=useState(false);
 const scope=notes.filter(n=>n.agentFollows?.length&&(!project||n.studio?.work?.owner?.project===project));
 const active=scope.flatMap(visibleFollows);
 if(!active.length&&!opened)return null;
 const {label,attention}=badge(active);
 const paused=!attention&&active.every(f=>f.paused);
 const description='笔记跟进 '+active.length+'，'+label;
 return <>
   {!!active.length&&<button type="button" className="qf-center" data-attention={attention} data-paused={paused}
     aria-label={description} title={description} onClick={()=>show(true)} aria-haspopup="dialog" aria-expanded={opened}>
    {attention||paused?<I n={attention?'check-square':'pause'} size={15}/>:<FollowMark size={15}/>}
    <span><span className="qf-prefix">笔记</span>跟进</span>
    <small>{active.length}</small>
   </button>}
   {opened&&<FollowList notes={scope} close={()=>show(false)} visit={visit}/>}
 </>;
}
