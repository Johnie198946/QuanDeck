import {useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {WorkDirectory} from '../../src/data/projections/workWriting';
import type {WorkReference,WorkQuote} from '../../src/data/workNote';
import {changedRefs,currentRefs,documentImpact,revisionQuestion} from '../../src/data/projections/documentImpact';
import {formattedBlock,type Paper} from '../../src/data/workPaper';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import './planning-review.css';

type Props={note:KnowledgeNote;dir?:WorkDirectory;paper?:Paper;busy:boolean;
 flush:()=>Promise<KnowledgeNote|undefined>;refresh?:(refs:WorkReference[])=>Promise<void>;
 ask:(message:string,quote?:WorkQuote)=>void};
export function DocumentImpact({note,dir,paper,busy,flush,refresh,ask}:Props){
  const {toast}=useWorkdeck();
  const [opened,open]=useState<KnowledgeNote>(),[loading,mark]=useState(false);
  const source=opened&&note.revision<opened.revision?opened:note;
  const refs=useMemo(()=>changedRefs(source,dir),[source,dir]);
  const impact=useMemo(()=>opened?documentImpact(source,dir):undefined,[opened,source,dir]);
  const changes=source.changes?.at(-1);
  const changed=refs.length||!!changes?.before&&source.body!==source.studio?.generated?.body;
  const fail=(e:unknown)=>toast(e instanceof Error?e.message:'正文未能保存。','error');
  const show=async()=>{
    if(loading)return;
    mark(true);
    try{open(await flush()||note)}catch(e){fail(e)}finally{mark(false)}
  };
  function review(quote?:WorkQuote){
    if(!impact||busy||loading)return;
    const question=revisionQuestion(source,dir,!!quote);
    open(undefined);
    ask(question,quote);
  }
  return <>
    <button type="button" className="qd-impact-trigger" title="比较改动、引用和可能受影响的位置" aria-haspopup="dialog" onClick={()=>void show()} disabled={loading}>
      <Icon name="search" size={15}/>检查影响{!!changed&&<i aria-hidden="true"/>}
    </button>
    {opened&&impact&&createPortal(<ModalDialog className="qd-change-review" aria-label="检查修改影响" onDismiss={()=>open(undefined)} busy={loading}>
      <header><h2>检查修改影响</h2><DialogCloseButton label="关闭检查" onClick={()=>open(undefined)}/></header>
      <div className="qd-change-body">
        {impact.diff&&<div className="qd-change-row"><strong>最近的正文修改</strong>
          <span>{impact.diff.before||'新增内容'}</span><b>→ {impact.diff.after||'已删除'}</b></div>}
        {refs.map(({ref,latest})=><div className="qd-change-row" key={ref.key}>
          <strong>{ref.title} · {ref.label}</strong>
          <span>引用时　{ref.text}</span>
          <b>{latest?'当前　'+latest.text:'来源已不可用，保留引用时的内容。'}</b>
        </div>)}
        {refs.some(r=>r.latest)&&refresh&&<button type="button" disabled={busy||loading} onClick={async()=>{
          mark(true);
          try{await refresh(currentRefs(source.studio?.work?.refs||[],refs));toast('已更新所选参考，正文保留原样')}
          catch(e){fail(e)}finally{mark(false)}
        }}>更新 {refs.filter(r=>r.latest).length} 条参考</button>}
        {impact.related.map(row=>{
          const matches=paper?.blocks.filter(b=>b.type==='p'&&!formattedBlock(b)&&b.text.length<=3000&&b.text.includes(row.text));
          const target=matches?.length===1?matches[0]:undefined;
          return <div className="qd-change-row" key={row.line}><strong>{row.section} · 仍提及 {row.matches.join('、')}</strong>
            <span>{row.text}</span>
            {target&&<button type="button" disabled={busy||loading} onClick={()=>review({id:target.id,range:target.text,start:0,end:target.text.length,before:target.text})}>只修订这段</button>}
          </div>;
        })}
        {impact.updatedTasks.map(t=><div className="qd-change-row" key={t.key}><strong>{t.project} · {t.title}</strong><span>{t.status}　{t.progress.at(-1)?.text}</span></div>)}
        {!refs.length&&!impact.related.length&&!impact.updatedTasks.length&&<p>未发现重复的旧数值或变化的项目引用。可以让 Agent 再检查结论和后续任务。</p>}
        <p className="qd-change-note">相同数值可能代表不同口径。建议会先显示在对话中，确认后再改正文。</p>
      </div>
      <footer><button type="button" onClick={()=>open(undefined)}>继续编辑</button>
        <button type="button" data-primary disabled={busy||loading||!source.body.trim()} onClick={()=>review()}>让 Agent 复核</button>
      </footer>
    </ModalDialog>,document.body)}
  </>;
}
