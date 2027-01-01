import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {NoteExcerpt} from '../../src/components/knowledge/NoteExcerpt';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import {NoteFormatChoice} from '../../src/components/knowledge/NoteFormatChoice';
import type {NoteFormat} from '../../src/data/noteFormatting';
import {effectsReduced} from '../../src/components/ui/useReducedEffects';
import {planResultAppend,resultParts,resultPositions,resultProposal,excerptSection,excerptRange,type ResultPart} from '../../src/data/noteResultExcerpts';
import {workDocuments,type NoteWorkRow,type WorkText} from '../../src/data/projections/noteWork';
import {readWorkDocument} from '../../src/data/workDocument';
import {useReadingDetail} from './ReadingDetailContext';
import './work-excerpt.css';

import {readableDocument} from '../../src/data/documentText';
import type {Snapshot} from '../../src/data/types';

const pageSize=40;
export function WorkExcerptDialog({snapshot,rows,onClose,pickOnly}:{snapshot:Snapshot;pickOnly?:boolean;rows:NoteWorkRow[];onClose:()=>void}){
  const {work}=useReadingDetail()!;
  // Keep the original note and receipts together until the single save.
  const [note]=useState(()=>({...work.note,body:work.body}));
  const [sources,setSources]=useState<WorkText[]>(()=>rows.map(r=>r.material!));
  const [limits,setLimits]=useState<Record<string,number>>({});
  const [query,search]=useState('');
  const [pending,setPending]=useState('');
  const [error,fail]=useState('');
  const groups=useMemo(()=>sources.map((item,i)=>{
    const row=rows[i],task=snapshot.tasks[row.taskId],merge=task?.parallel?.merge;
    return {item,title:row.heading??row.title,choices:[row.material!,...workDocuments(row)] as WorkText[],parts:resultParts(item.text),
      positions:resultPositions(note,row.anchor),parent:task?.followUp&&rows.find(r=>r.taskId===task.followUp!.taskId)?.title,
      summary:merge&&row.latest?.replyTurn?.sessionId===merge.sessionId
        ?{used:new Set(merge.sources.map(s=>s.memberId)).size,total:task.parallel!.members.length,omitted:merge.omitted}:undefined};
  }),[sources,rows,note,snapshot]);
  const [picked,setPicked]=useState(()=>{
    const {item,parts,positions,title}=groups[0],turn=work.turn?.receipt;
    const current=turn?turn.id===item.sourceId:groups.length===1;
    const selected=new Map<string,number>();
    if(!pickOnly&&current&&parts.length<=pageSize){
      const task=snapshot.tasks[rows[0].taskId];
      for(const [offset,index] of resultProposal(note.body,task?.originalTitle||title,parts,positions))
        selected.set(item.id+':'+offset,index);
    }
    return selected;
  });
  const [format,setFormat]=useState<NoteFormat>(pickOnly?'body':'source');
  const anchor=useRef<{id:string;offset:number}>(undefined);
  const [adjusting,adjust]=useState(!picked.size);
  const projectId=snapshot.project.id;
  const [preview,issue]=useMemo(()=>{
    if(!picked.size)return [] as const;
    const cuts=groups.flatMap(({item,parts,positions})=>{
      const selected=parts.flatMap(part=>{
        const at=picked.get(item.id+':'+part.offset);
        return at===undefined?[]:[{...part,position:positions[at]}];
      });
      return selected.length?[{item,parts:selected,format}]:[];
    });
    try{
      const plan=planResultAppend(note,projectId,cuts,new Map(rows.map(row=>[row.taskId,row.anchor])));
      return [{...plan,cuts}] as const;
    }catch(reason){return [undefined,reason instanceof Error?reason.message:'请重新选段。'] as const;}
  },[groups,picked,rows,note,projectId,format]);
  const changes=preview?.changes??[],busy=!!pending;
  const filter=query.trim().toLowerCase();
  const paper=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const latest=paper.current?.querySelectorAll('ins');
    const last=latest?.[latest.length-1];
    if(!last)return;
    last.scrollIntoView({block:'nearest'});
    if(!effectsReduced())last.animate([{opacity:.48,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:180,easing:'ease-out'});
  },[preview,adjusting]);

  function select(key:string,value?:number){
    const next=new Map(picked);
    if(value===undefined)next.delete(key);else next.set(key,value);
    setPicked(next);fail('');
  }
  function batch(id:string,parts:ResultPart[],checked:boolean){
    const next=new Map(picked);
    for(const part of parts){
      const key=id+':'+part.offset;
      if(checked)next.set(key,next.get(key)??0);else next.delete(key);
    }
    setPicked(next);fail('');
  }
  async function changeSource(index:number,id:string){
    const next=groups[index].choices.find(item=>item.id===id);
    if(!next||busy)return;
    anchor.current=undefined;fail('');setPending(id);
    try{
      const item=next.document?{...next,text:await readWorkDocument(next.document)}:next;
      setPicked(before=>new Map([...before].filter(([key])=>!key.startsWith(sources[index].id+':'))));
      setSources(before=>before.map((source,i)=>index===i?item:source));
      search('');
    }catch(reason){fail(reason instanceof Error?reason.message:'无法读取原件，请重试。');}
    finally{setPending('');}
  }
  async function save(){
    if(busy||!preview?.cuts)return;
    setPending('save');fail('');
    try{
      await work.revisionEdit.appendResult(projectId,preview.cuts,note.body,preview.body);
      onClose();
    }catch(reason){fail(reason instanceof Error?reason.message:'未能合并，请重试。');}
    finally{setPending('');}
  }

  const multiple=(preview?.cuts.length??0)>1;
  const {summary,title}=groups.find(g=>g.item.id===preview?.cuts[0]?.item.id)??groups[0];
  return <ModalDialog className="qn-paper-dialog qn-excerpts" data-picker={pickOnly||undefined} aria-label="合并到笔记"
    onKeyDown={e=>{
      if(busy||e.repeat||e.nativeEvent.isComposing)return;
      if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();void save()}
    }} onDismiss={onClose}
    busy={busy} initialFocus={adjusting?'input[type=checkbox]':'.qn-merge-adjust'} dismissOnBackdrop>
    <header><h2 title={note.title}>{note.title}</h2>
      <NoteFormatChoice value={format} change={setFormat} disabled={busy}/>
      <DialogCloseButton label="关闭合并预览" onClick={onClose} disabled={busy}/></header>
    <div className="qn-merge-info">
      <span title={title}>{multiple?'已选择 '+preview?.cuts.length+' 项任务':title}</span>
      {!multiple&&summary&&<small>已汇总 {summary.used} / {summary.total} 份回复</small>}
      <button type="button" className="qn-merge-adjust" aria-expanded={adjusting} disabled={busy||!picked.size}
        onClick={()=>adjust(!adjusting)}>{adjusting?'收起选段':'调整'}</button>
    </div>
    <div className="qn-merge-body">
      {adjusting&&<div className="qn-excerpt-body">
        {groups.reduce((n,g)=>n+g.parts.length,0)>8&&<label className="qn-excerpt-search"><Icon name="search" size={16}/>
          <input type="search" aria-label="搜索结果段落" value={query} onChange={e=>{anchor.current=undefined;search(e.target.value)}} placeholder="搜索段落" disabled={busy}/></label>}
        {groups.map(({item,title,choices,parts,positions,parent,summary},i)=>{
          const hits=filter?parts.filter(p=>p.text.toLowerCase().includes(filter)):parts;
          const limit=limits[item.id]??pageSize;
          const full=(preview?.cuts.length??0)>=20&&!preview?.cuts.some(c=>c.item.id===item.id);
          return <details key={item.taskId} open={!i||!!filter}>
            <summary title={title}>{title}</summary>
            {parent&&<small>来自任务 · {parent}</small>}
            {summary&&(i!==0||multiple)&&<small>已汇总 {summary.used} / {summary.total} 份回复{summary.omitted.length?'，未取得可用结果的分工未纳入。':''}</small>}
            {choices.length>1&&<label className="qn-excerpt-source">
              <span>{item.document?.name||'任务回复'}</span><Icon name="chevron-down" size={13}/>
              <select aria-label={'选段来源 · '+title} value={item.id} disabled={busy} onChange={e=>void changeSource(i,e.target.value)}>
                {choices.map(option=><option key={option.id} value={option.id}>{option.document?'原件 · '+option.document.name:'任务回复'}</option>)}
              </select>
            </label>}
            {pickOnly&&hits.length>1&&<div className="qn-task-range">
              <span>按住 Shift 连选多段</span>
              <button type="button" disabled={busy||full} onClick={()=>{
                anchor.current=undefined;batch(item.id,hits,!hits.every(p=>picked.has(item.id+':'+p.offset)));
              }}>{hits.every(p=>picked.has(item.id+':'+p.offset))?'取消全选':filter?'全选匹配项':'全选'}</button>
            </div>}
            {hits.slice(0,limit).map((part,index)=>{
              const key=item.id+':'+part.offset,at=picked.get(key);
              const section=pickOnly&&!filter?excerptSection(hits,index):[];
              const selected=section.every(p=>picked.has(item.id+':'+p.offset));
              return <div className="qn-excerpt-row" key={key}>
                <label className="qn-excerpt-part" onMouseDown={e=>{if(e.shiftKey)e.preventDefault()}}>
                  <input type="checkbox" disabled={busy||full} checked={at!==undefined} onChange={e=>{
                    const from=(e.nativeEvent as MouseEvent).shiftKey&&anchor.current?.id===item.id?anchor.current.offset:undefined;
                    const range=excerptRange(hits,index,from);
                    if(range.length===1)anchor.current={id:item.id,offset:part.offset};
                    batch(item.id,range,e.target.checked);
                  }}/>
                  <span className="qn-part-check" aria-hidden="true"><Icon name="check" size={13}/></span>
                  <NoteExcerpt text={part.text} inertLinks/>
                </label>
                {section.length>1&&<button className="qn-task-section" type="button" disabled={busy||full}
                  onClick={()=>{anchor.current=undefined;batch(item.id,section,!selected)}}>{selected?'取消整节':'选整节'}</button>}
                {at!==undefined&&positions.length>1&&<label className="qn-excerpt-source" title={positions[at].label}>
                  <span>{positions[at].quote?'替换':'新增'}</span><Icon name="chevron-down" size={13}/>
                  <select aria-label="写入位置" value={at} disabled={busy} onChange={e=>select(key,Number(e.target.value))}>
                    {positions.map((p,j)=><option key={j} value={j}>{p.label}</option>)}
                  </select>
                </label>}
              </div>;
            })}
            {hits.length>limit&&<button type="button" className="qn-excerpt-more" disabled={busy}
              onClick={()=>setLimits({...limits,[item.id]:limit+pageSize})}>显示更多段落 · 还有 {hits.length-limit} 段</button>}
            {!hits.length&&<p className="qn-excerpt-empty">{parts.length?'没有匹配的段落':'没有可选文字'}</p>}
          </details>;
        })}
      </div>}
      <article ref={paper} className="qn-merge-paper" aria-label="合并预览">
        {changes.map(({at,quote,label,text},i)=>{
          const last=changes[i-1];
          return <div key={at}>
            <NoteExcerpt text={readableDocument(note.body.slice(last?last.at+last.quote.length:0,at))} inertLinks/>
            {quote&&<del>{quote}</del>}
            <ins><small>{quote?'替换原选段':'新增 · '+label}</small><NoteExcerpt text={text} inertLinks/></ins>
          </div>;
        })}
        <NoteExcerpt text={readableDocument(note.body.slice(changes.length?changes.at(-1)!.at+changes.at(-1)!.quote.length:0))} inertLinks/>
      </article>
    </div>
    {(error||issue)&&<p className="qn-excerpt-error" role="alert">{error||issue}</p>}
    <footer>
      <span role="status" aria-live="polite">{pending&&pending!=='save'?'正在读取原件…':
        <span key={picked.size}>{adjusting?(picked.size?'已选 '+picked.size+' 段':'勾选要合并的段落'):'合并预览 · 正文未改动'}</span>}</span>
      <button type="button" disabled={!changes.length||busy} className="qn-excerpt-append" onClick={()=>void save()}>
        {pending==='save'?'正在保存…':changes.length?'合并 '+changes.length+' 处':'合并'}
      </button>
    </footer>
  </ModalDialog>;
}
