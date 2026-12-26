import {useState} from 'react';
import {workPreparation,type WorkTarget} from '../../../src/data/projections/workWriting';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {currentProduction,productionLabels,productionStep,type ArchivedCopy} from '../../../src/data/workProduction';
import {approveCopy,reopenCopy,saveProductionBrief} from '../../../src/data/workProductionStore';
import type {ChatDraft} from './Chat';
import {I,Modal} from './common';
import {ProductionFields} from './ProductionFields';
import {message} from './Projects';
import {ArchivedPreview} from './ArchivedPreview';

type Props={
  note:KnowledgeNote;tasks:WorkTarget[];project?:string;disabled:boolean;pending:boolean;working:boolean;changedInputs:boolean;
  flush:()=>Promise<KnowledgeNote>;changed:(note:KnowledgeNote)=>void;
  ask:(d:ChatDraft)=>void;preview:(note:KnowledgeNote)=>void;showReview:()=>void;
};
export function ProductionBar({note,tasks,project,disabled,pending,working,changedInputs,flush,changed,ask,preview,showReview}:Props){
  const {toast}=useWorkdeck();
  const info=note.studio!.work!,plan=currentProduction(info)!;
  const step=pending?'review':productionStep(note)!;
  const {running,replies}=workPreparation(tasks);
  const readiness=running?running+' 项仍在准备，可先起草':replies?replies+' 条建议待确认，可在任务中查看':'分工与材料准备好后起草';
  const [dialog,show]=useState<'needs'|'files'|'history'>();
  const [archive,setArchive]=useState<ArchivedCopy>();
  const [brief,edit]=useState(plan.brief);
  const [busy,wait]=useState(false);
  const blocked=busy||disabled;
  const editions=plan.editions?.filter(e=>e.scope===plan.scope)||[];
  const reviewing=step==='preview'||step==='archived';
  const history=[...plan.feedback||[]].reverse();
  const stale=step==='stale';
  const action=async(run:(saved:KnowledgeNote)=>Promise<void>)=>{
    if(blocked)return;
    wait(true);
    try{await run(await flush())}catch(e){toast(message(e),'error')}finally{wait(false)}
  };
  const close=()=>{if(!busy)show(undefined)};
  const revise=()=>void action(async saved=>changed(await reopenCopy(saved)));
  function primary(){
    if(step==='review'){showReview();return}
    if(stale){void action(async saved=>{changed(await reopenCopy(saved));show('history')});return}
    if(step==='prepare'){
      const request=info.intake?.origin?.request||note.studio!.seed;
      ask({action:plan.brief.edition,lens:plan.brief.lens,text:request});return;
    }
    void action(async saved=>{
      if(reviewing){
        if(productionStep(saved)!==step)throw Error('刚刚修改了正文，请重新确认这一版。');
        if(step==='archived')setArchive(editions.find(e=>e.approvalId===plan.approval?.id));
        else preview(saved);
        return;
      }
      const approved=await approveCopy(saved,project);changed(approved);preview(approved);
    });
  }
  return <div className="qd-production" aria-label="材料进度">
    <div className="qd-production-steps">
      <button type="button" disabled={blocked||reviewing||pending||stale} onClick={()=>{edit(plan.brief);show('needs')}}><I n="check" size={13}/>需求</button>
      <I n="chevron-right" size={12}/><strong>{working?'等待回复':productionLabels[step]}</strong>
      {step!=='archived'&&<small>{changedInputs?working?'新材料将在下一轮使用':'有更新，本稿依据发送时的材料':working?'可先离开，稍后从首页回来':step==='prepare'?readiness:step==='edit'?'可直接修改或选词批注':step==='preview'?'可在成品上批注':stale?'批注保留在上一版':'采纳前保留原文'}</small>}
    </div>
    <span className="grow"/>
    {!!history.length&&<button type="button" disabled={busy} onClick={()=>show('history')}>批注记录</button>}
    {!!editions.length&&<button type="button" onClick={()=>show('files')}><I n="history" size={14}/>归档 {editions.length}</button>}
    {step==='edit'&&<button type="button" disabled={blocked} onClick={()=>ask({action:'talk',guided:true,decision:{reuse:false},
      text:'请按当前材料需求审阅文案，优先列出最影响交付的补证、删改或澄清建议，每条附简短理由。最多五条，先给意见。'})}>请 Agent 审稿</button>}
    {reviewing&&<button type="button" disabled={blocked} onClick={revise}>继续修改</button>}
    <button type="button" disabled={blocked||step==='sync'} className="primary" onClick={primary}>
      {stale?'查看旧版批注':step==='prepare'?'起草文案':step==='review'?'查看建议':reviewing?'查看成品':'确认文案并预览'}<I n="chevron-right" size={14}/>
    </button>
    {dialog==='needs'&&<Modal title="材料需求" onClose={close} foot={<>
      <button disabled={busy} onClick={close}>取消</button><button disabled={busy} className="primary"
        onClick={()=>void action(async saved=>{changed(await saveProductionBrief(saved,brief));show(undefined)})}>保存需求</button>
    </>}><fieldset className="qd-arrange" disabled={busy}><ProductionFields value={brief} change={edit} choose={!info.edition}/></fieldset></Modal>}
    {dialog==='files'&&<Modal title="归档版本" onClose={close}>
      {[...editions].reverse().map(e=><div key={e.approvalId} className="qd-tracking-task">
        <button className="qd-tracking-row" type="button" onClick={()=>{show(undefined);setArchive(e)}}>
          <I n="document"/><span><strong>{e.file.name}</strong><small>{new Date(e.at).toLocaleString()} · 关联 {e.tasks.length} 项任务</small></span>
          <I n="chevron-right"/>
        </button>
      </div>)}
    </Modal>}
    {archive&&<ArchivedPreview noteId={note.id} archive={archive} close={()=>setArchive(undefined)}/>}
    {dialog==='history'&&<Modal title="成品批注记录" onClose={close}>
      {history.map(h=><section key={h.approvalId} className="qd-tracking-task">
        <small>文案第 {h.revision} 版 · {new Date(h.at).toLocaleString()}</small>
        {h.marks.map(m=><p key={m.id}>「{m.quote}」 · {m.comment}</p>)}
        {step==='edit'&&<button type="button" disabled={blocked} onClick={()=>{
          show(undefined);ask({action:'talk',decision:{reuse:false},feedback:h.approvalId,
            text:'请根据这一轮成品批注，核对最新文案，列出仍需要修改的地方并说明原因。'});
        }}>请 Agent 核对当前文案</button>}
      </section>)}
    </Modal>}
  </div>;
}
