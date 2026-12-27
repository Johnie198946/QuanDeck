import {useMemo,useRef,useState,type ReactNode} from 'react';
import {materialKinds,materialNames,needsMask,excerptLabel,type MaterialKind,type PreparedMaterials,type PreparationExcerpt} from '../../../src/data/taskPreparation';
import {preparationSections} from '../../../src/data/taskExcerpts';
import {clean} from '../../../src/data/chat/privacy';
import {I} from './common';
import './prepare-task.css';

const hint={idea:'希望保留的判断、角度或想法',method:'希望怎么分析，采用什么步骤或口径',data:'数字、出处、链接或需要核实的事实'};

type Edit={value:PreparedMaterials;change:(patch:Partial<PreparedMaterials>)=>void};
type Picks=Edit&{kind:MaterialKind;choices:PreparationExcerpt[]};
export function ExcerptPicker({kind,choices,value,change}:Picks){
  const [query,filter]=useState(''),[chapter,pickChapter]=useState('');
  const current=new Map(choices.map((row,i)=>[row.key,i+1]));
  const selected=new Map(value.excerpts.map(v=>[v.key,v.kind]));
  const sections=useMemo(()=>preparationSections(choices),[choices]);
  const scope=sections.find(s=>s.key===chapter);
  const matching=(scope?.rows??choices).filter(row=>(row.source+' '+row.text).toLowerCase().includes(query.trim().toLowerCase()));
  const additions=matching.filter(v=>!selected.has(v.key)&&(scope||v.source==='正文'));
  function remove(key:string){change({excerpts:value.excerpts.filter(v=>v.key!==key)})}
  return <>
      <label className="find"><I n="search" size={15}/><input aria-label="搜索正文和素材" placeholder="搜索正文和素材" value={query} onChange={e=>filter(e.target.value)}/></label>
      {choices.some(row=>row.source==='正文')&&<div className="qprep-chapter">
        {sections.length>0?<select aria-label="按章节取材" value={chapter} onChange={e=>{pickChapter(e.target.value);filter('')}}>
          <option value="">全部章节和素材</option>
          {sections.map((s,i)=><option value={s.key} key={s.key}>{i+1}. {'　'.repeat(Math.min(s.level-1,2))}{s.title}</option>)}
        </select>:<small className="grow">仅选正文，不含待办和附加素材</small>}
        <button type="button" disabled={!additions.length} onClick={()=>change({
          excerpts:[...value.excerpts,...additions.map(row=>({...row,kind}))]
        })}>{!additions.length?'无新增':(query?'加入匹配段落':scope?'加入本节':'加入全部正文')+' · '+additions.length}</button>
      </div>}
      <div className="qprep-options" key={chapter+query}>
        {!matching.length&&<p className="helper">{query?'没有匹配的段落。':'还没有正文或素材，可以先手写材料。'}</p>}
        {matching.map(v=>{
          const marked=selected.get(v.key);
          return <button key={v.key} type="button" aria-pressed={!!marked}
            onClick={()=>marked?remove(v.key):change({excerpts:[...value.excerpts,{...v,kind}]})}>
            <small>{marked?materialNames[marked]:v.source==='正文'?'第 '+current.get(v.key)+' 段':v.source}<I n={marked?'check':'plus'} size={15}/></small>
            <span>{v.text}</span>
          </button>;
        })}
      </div>
  </>;
}

export function PreparationFields({value,change,invalid,busy,source,extra,defaultKind='idea'}:Edit&{
  invalid:Set<string>;busy:boolean;source:(kind:MaterialKind)=>ReactNode;extra?:ReactNode;defaultKind?:MaterialKind;
}){
  const [kind,select]=useState<MaterialKind>(defaultKind);
  const written=useRef<HTMLTextAreaElement>(null);
  function remove(key:string){change({excerpts:value.excerpts.filter(v=>v.key!==key)})}
  function rewrite(item:PreparedMaterials['excerpts'][number],text=item.text){
    select(item.kind);
    change({[item.kind]:[value[item.kind],text].filter(Boolean).join('\n\n'),excerpts:value.excerpts.filter(v=>v.key!==item.key)});
    requestAnimationFrame(()=>written.current?.focus());
  }
  return <fieldset disabled={busy}>
    <div className="qprep-columns">
      <section aria-label="整理任务材料">
        <div className="seg" role="group" aria-label="材料分类" data-segment-control="">
          {materialKinds.map(k=>{
            const size=value.excerpts.filter(x=>x.kind===k).length+Number(!!value[k].trim());
            return <button type="button" key={k} aria-pressed={k===kind} onClick={()=>select(k)}>
              {materialNames[k]}{size?' · '+size:''}</button>;
          })}
        </div>
        <textarea ref={written} rows={3} aria-label={materialNames[kind]} placeholder={hint[kind]} value={value[kind]} onChange={e=>change({[kind]:e.target.value})}/>
        <div className="qprep-stack">
          {extra}
          {!extra&&!value.excerpts.length&&<p className="helper">可以只写目标。选中正文或素材，加入当前分类。</p>}
          {value.excerpts.map(v=><div key={v.key} className="qprep-cut">
            <div><button type="button" onClick={()=>select(v.kind)}>{materialNames[v.kind]}</button>
              <small data-stale={invalid.has(v.key)||undefined}>{!invalid.has(v.key)?excerptLabel(v)+(v.masked?' · 已脱敏':''):'原文已变化，请重选'}</small>
              <button type="button" onClick={()=>rewrite(v)} aria-label={'转为可编辑材料 '+v.text.slice(0,30)} title="移入输入框，修改后作为手写材料使用"><I n="pencil" size={13}/>改写</button>
              <button type="button" className="icon" aria-label={'移除摘录 '+v.text.slice(0,30)} onClick={()=>remove(v.key)}><I n="close" size={14}/></button>
            </div>
            {needsMask(v)&&<button type="button" className="qprep-mask" onClick={()=>rewrite(v,clean(v.text))}
              title="隐去疑似凭据和本机路径后移入输入框，笔记原文不变">转为脱敏文本</button>}
            <p>{v.text}</p>
          </div>)}
        </div>
      </section>
      <section aria-label="从笔记取材">{source(kind)}</section>
    </div>
  </fieldset>;
}
