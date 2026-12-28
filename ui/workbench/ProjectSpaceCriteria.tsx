import { useId, useRef, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { blankNote } from '../../src/components/knowledge/noteDraft';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { analysisNoteId } from './projectAnalysisNotes';
import { useBriefChange } from './TaskBriefGuard';

const tones = { blue:'蓝色', green:'绿色', amber:'橙色', violet:'紫色' } as const;
type Tone = keyof typeof tones;
type Tag = { text:string; tone:Tone };
type Card = { title:string; summary:string; detail:string; tags:Tag[]; version:number };
type CriteriaNote = KnowledgeNote & { projectCriteriaCards?:Record<string,Card> };
const limit = (value:string,length:number) => Array.from(value).slice(0,length).join('');

function Criterion({index,text,entry,projectId,projectName}:{index:number;text:string;entry:string;projectId:string;projectName:string}) {
  const {library}=useKnowledgeLibrary();
  const note=library.notes.find(row=>row.id===analysisNoteId(projectId) && !row.archivedAt) as CriteriaNote|undefined;
  const saved=note?.projectCriteriaCards?.[entry];
  const card=saved ?? {title:text,summary:'',detail:'',tags:[],version:0};
  const detailsId=useId();
  const edit=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false),[draft,setDraft]=useState<Card>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const dirty=!!draft && (draft.title!==card.title || draft.summary!==card.summary ||
    draft.detail!==card.detail || JSON.stringify(draft.tags)!==JSON.stringify(card.tags));
  const escape=useBriefChange('验收项 '+(index+1),dirty,busy);
  function finishEditing() {
    setDraft(undefined);
    setError('');
    requestAnimationFrame(()=>edit.current?.focus());
  }
  async function save() {
    if(!draft || busy || !draft.title.trim())return;
    setBusy(true);setError('');
    try {
      await mutateKnowledge(library=>{
        const ownerId=analysisNoteId(projectId);
        let owner=library.notes.find(row=>row.id===ownerId) as CriteriaNote|undefined;
        if(owner?.archivedAt || library.deletedNoteIds?.includes(ownerId))throw Error('项目分析笔记已移除。');
        if(!owner){ owner={...blankNote(ownerId),title:projectName+' · 项目分析'};library.notes.push(owner); }
        const cards=owner.projectCriteriaCards??{};
        if((cards[entry]?.version??0)!==draft.version)throw Error('这张卡片已更新，请重新打开编辑。');
        owner.projectCriteriaCards={...cards,[entry]:{...draft,title:draft.title.trim(),summary:draft.summary.trim(),
          tags:draft.tags.filter(tag=>tag.text.trim()).map(tag=>({...tag,text:tag.text.trim()})),version:draft.version+1}};
      });
      finishEditing();
    } catch(reason) { setError(reason instanceof Error ? reason.message : '卡片保存失败。'); }
    finally {setBusy(false);}
  }
  return <li className="qps-criterion">
    <button type="button" className="qps-criterion-row" aria-expanded={open} aria-controls={detailsId} onClick={()=>setOpen(!open)}>
      <span className="qps-criterion-number" aria-hidden="true">{String(index+1).padStart(2,'0')}</span><span><span className="qps-criterion-title">{card.title}</span>{card.summary && <small>{card.summary}</small>}</span>
      <Icon name="chevron-down" size={15}/>
    </button>
    <div className="qps-criterion-expanded" id={detailsId} hidden={!open}>
      <div className="qps-criterion-copy">
        {draft ? <form onKeyDown={event=>{
          if(event.key!=='Escape' || event.defaultPrevented || event.nativeEvent.isComposing)return;
          event.preventDefault();event.stopPropagation();
          if(!busy)escape(finishEditing);
        }} onSubmit={event=>{event.preventDefault();void save();}}>
          <label>卡片标题<input autoFocus required value={draft.title} maxLength={2000} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
          <label>简短描述<input value={draft.summary} onChange={e=>setDraft({...draft,summary:limit(e.target.value,20)})}/></label>
          <label>细节说明<textarea rows={3} maxLength={2000} value={draft.detail} onChange={e=>setDraft({...draft,detail:e.target.value})}/></label>
          {draft.tags.map((tag,index)=><div className="qps-criterion-tag-edit" key={index}>
            <input aria-label={'标签 '+(index+1)} placeholder="标签文字" maxLength={12} value={tag.text} onChange={e=>setDraft({...draft,tags:draft.tags.map((t,i)=>i===index?{...t,text:e.target.value}:t)})}/>
            <select aria-label={'标签颜色 '+(index+1)} value={tag.tone} onChange={e=>setDraft({...draft,tags:draft.tags.map((t,i)=>i===index?{...t,tone:e.target.value as Tone}:t)})}>
              {Object.entries(tones).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            </select>
            <button type="button" className="qd-icon-btn" aria-label={'移除标签 '+(index+1)} onClick={()=>setDraft({...draft,tags:draft.tags.filter((_,i)=>i!==index)})}><Icon name="close" size={14}/></button>
          </div>)}
          <div className="qps-criterion-actions">
            <button type="button" className="qd-btn ghost" disabled={draft.tags.length>=6 || busy} onClick={()=>setDraft({...draft,tags:[...draft.tags,{text:'',tone:'blue'}]})}><Icon name="plus" size={13}/>添加标签</button>
            <button type="button" className="qd-btn ghost" disabled={busy} onClick={finishEditing}>取消</button>
            <button className="qd-btn primary" disabled={busy} type="submit">{busy?'保存中…':'保存'}</button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form> : <>
          {card.title.trim()!==text.trim() && <p className="qps-criterion-original"><strong>原始标准</strong>{text}</p>}
          {card.detail && <p>{card.detail}</p>}
          {!!card.tags.length && <ul className="qps-criterion-tags" aria-label="验收重点">{card.tags.map((tag,index)=><li key={index} data-tone={tag.tone}>{tag.text}</li>)}</ul>}
          <button type="button" ref={edit} className="qps-criterion-edit" aria-label="编辑验收卡片" onClick={()=>setDraft(card)}>
            <Icon name="pencil" size={14}/>{saved?'编辑说明和标签':'补充说明和标签'}
          </button>
        </>}
      </div>
    </div>
  </li>;
}

export function ProjectSpaceCriteria({criteria,scope,projectId,projectName}:{criteria:string[];scope:string;projectId:string;projectName:string}) {
  return criteria.length ? <ol className="qps-criteria-cards">{[...new Set(criteria)].map((text,index)=>{
    const key=JSON.stringify([scope,text]);
    return <Criterion key={key} index={index} entry={key} text={text} projectId={projectId} projectName={projectName}/>;
  })}</ol> : <p className="qps-task-empty">尚未记录验收标准。</p>;
}
