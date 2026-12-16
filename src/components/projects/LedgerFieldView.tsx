import {useState} from 'react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {Snapshot} from '../../data/types';
import type {ProjectLedgerEntry,ProjectRegisterTable} from '../../data/projectLedgerTable';
import {fieldBasis,fieldGroups,fieldNames,metricNames,blankMetric,type Metric} from '../../data/ledgerFields';
import {Icon} from '../ui/Icon';

export type SheetProps={
  snapshot:Snapshot;entry?:ProjectLedgerEntry;table:ProjectRegisterTable;
  setPending:(busy:boolean)=>void;setEditing:(dirty:boolean)=>void;pending:boolean;
};
function useLedgerWrite({snapshot,entry,setEditing,setPending,pending}:SheetProps){
  const {api,refreshProjects}=useWorkdeck();
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const task=snapshot.collaboration?.tasks[entry?.key??''];
  async function save(payload:Record<string,unknown>){
    if(pending)return false;
    setPending(true);setError('');setMessage('');
    try{
      if(entry&&!task)throw Error('任务已移除，请返回台账。');
      const result=await api.collaborate({type:'save_ledger_fields',projectId:snapshot.project.id,
        ...(task && {taskId:task.taskId,workItemId:task.workItemId,expectedVersion:task.version}),
        idempotencyKey:crypto.randomUUID(),payload});
      if(!result.ok)throw Error(result.message||'未能保存，请重试。');
      await refreshProjects();
      setEditing(false);setMessage('要点已保存');
      return true;
    }catch(e){setError(e instanceof Error?e.message:'未能保存，请重试。');return false;}
    finally{setPending(false);}
  }
  return {save,clear:()=>{setMessage('');setError('');},notice:error?<p role="alert">{error}</p>:message?<small role="status">{message}</small>:null,
    change:()=>{setEditing(true);setMessage('');setError('');}};
}

const metricKeys=Object.keys(metricNames) as (keyof Metric)[];
function Metrics({items}:{items:Metric[]}){
  return <div className="ql-metrics">{items.map(row=><article key={row.name}>
    <strong>{row.name}</strong>
    <div>{row.baseline?<>{row.baseline} <Icon name="arrow-right" size={14}/></>:'目标'} {row.target} {row.unit}</div>
    <small>{[row.actual?['实测',row.actual,row.unit].filter(Boolean).join(' '):'尚未实测',row.due,row.evidence].filter(Boolean).join(' · ')}</small>
  </article>)}</div>;
}
export function LedgerFieldView(props:SheetProps){
  const {table,entry,snapshot,pending}=props;
  const {save,notice,change,clear}=useLedgerWrite(props);
  const [inputId,scope]=useState<string>();
  const source=entry?.inputs.find(i=>i.id===inputId);
  const current=table.dimensions.find(r=>r.key===entry?.key&&r.inputId===inputId);
  const [draft,setDraft]=useState<{revision:number;basis:string;supersedesId?:string;values:Record<string,string>;metrics:Metric[]}>();
  const automatic=table.automatic.find(r=>r.key===entry?.key&&r.inputId===inputId);
  const items=automatic?.candidates.filter(c=>c.reference||automatic.conflicts.includes(c.field))??[];
  const versions=table.fieldsHistory.filter(item=>item.key===entry?.key&&item.inputId===inputId);
  function edit(){
    change();setDraft({revision:current?.revision??0,basis:fieldBasis(snapshot,entry?.key,inputId),
      supersedesId:current?.supersedesId,values:{...(current??automatic)?.values},metrics:(current??automatic)?.metrics??[]});
  }
  const names=entry?entry.inputs.map(i=>i.id):[];
  const origin=(id:string)=>names.includes(id)?'输入 '+(names.indexOf(id)+1):
    ({'context':'建项背景','supplement':'建项补充','source':'选段','reference':'建项选段','current-goal':'当前目标','current-background':'当前背景','goal':'任务目标','background':'任务背景'} as Record<string,string>)[id]||'输入';
  const values=draft?.values??current?.values??{};
  const previous=entry?.inputs.slice(0,names.indexOf(inputId??'')).filter(i=>i.dimensions &&
    (!i.dimensions.replacedBy||i.dimensions.replacedBy===current?.id) && source && Date.parse(i.at)<=Date.parse(source.at))??[];
  const versionName=(id:string)=>{
    const v=entry?.inputs.find(i=>i.dimensions?.id===id);
    return v?'输入 '+(names.indexOf(v.id)+1)+' · v'+v.dimensions!.revision:'历史版本';
  };
  const locked=!!current?.replacedBy||!!inputId&&!source || entry?.archived || entry?.state==='closed';
  return <div className="ql-dimensions">
    <div className="qm-ctx-row"><h3>{entry?'任务':'项目'}要点</h3>
      {!draft&&!locked&&<button type="button" className="ql-solid" onClick={edit}><Icon name="pencil" size={14}/>{current?'修订要点':automatic?'核对并编辑':'补充要点'}</button>}</div>
    {!!entry?.inputs.length && <div className="qm-ctx-row ql-field-scope">
      <label htmlFor="ledger-field-scope">记录范围</label>
      <select id="ledger-field-scope" value={inputId??''} disabled={!!draft||pending} onChange={event=>{clear();scope(event.target.value||undefined);}}>
        <option value="">整项任务</option>
        {entry.inputs.map((input,i)=><option key={input.id} value={input.id}>输入 {i+1} · {input.noteId?'笔记选段':'任务补充'}{input.dimensions?' · v'+input.dimensions.revision:''}</option>)}
      </select></div>}
    {source&&<details><summary>原文 · {new Date(source.at).toLocaleString('zh-CN')}</summary><p>{source.text}</p></details>}
    <p className="qm-ctx-muted">{inputId?'本次输入单独登记。默认与之前的补充一起保留。':entry?'用于这项任务及其直接交接。':'母项目与子项目共享。'} 已核对的要点随任务交接。</p>
    {current?.supersedesId && <p>已替代 {versionName(current.supersedesId)} 的整组字段</p>}
    {current?.replacedBy && <p className="ql-warn">已由 {versionName(current.replacedBy)} 替代，历史字段仅供追溯。</p>}
    {!current?.replacedBy && !!current?.stale && <p className="ql-warn">资料或任务要求已有变化。重新核对前，这一版不会参与派发。</p>}
    {automatic&&<>
      {!!automatic.conflicts.length&&<p className="ql-warn">原文有不同说法，已留空待核对。{automatic.conflicts.map(k=>fieldNames.get(k)).join('、')}</p>}
      {!!automatic.metricConflicts.length&&<p className="ql-warn">同名指标有不同数值，已保留原文。{automatic.metricConflicts.join('、')}</p>}
      {!draft&&!!Object.keys(automatic.values).length&&<section><h4>自动整理</h4>
        <dl>{Object.entries(automatic.values).map(([field,value])=><div key={field}>
          <dt>{fieldNames.get(field)}</dt><dd>{value}</dd></div>)}</dl></section>}
      {!draft&&!!automatic.metrics.length&&<section><h4>量化指标</h4><Metrics items={automatic.metrics}/></section>}
    </>}
    {!!items.length && <section><h4>参考原文 · 待核对</h4>
      {items.map((row,i)=><div className="ql-suggestion" key={i}>
        <small>{fieldNames.get(row.field)} · {origin(row.sourceId)}</small><p>{row.value}</p>
        {draft&&<button type="button" disabled={pending||values[row.field]===row.value} onClick={()=>setDraft({...draft,values:{...values,[row.field]:row.value}})}>
          {values[row.field]===row.value?'已填入':values[row.field]?'替换草稿':'填入'}</button>}
      </div>)}</section>}
    {!draft && <>
      <div key={inputId??'scope'}>{notice}</div>
      {current?<><section><h4>已核对字段 · v{current.revision}</h4>
        <dl>{Object.entries(current.values).map(([key,v])=><div key={key}><dt>{fieldNames.get(key)}</dt><dd>{v}</dd></div>)}</dl>
        {!Object.keys(current.values).length && <small>未填写字段。</small>}</section>
        {!!current.metrics.length && <section><h4>量化指标</h4><Metrics items={current.metrics}/></section>}</>:
        !automatic&&<p className="qm-ctx-muted">暂时没有可提取的要点。补充项目背景、限制或验收条件后会自动整理。</p>}
      {versions.length>1&&<details><summary>历史版本 · {versions.length-1}</summary>
        {versions.slice(0,-1).reverse().map(row=><article key={row.id}><b>v{row.revision} · {new Date(row.at).toLocaleString('zh-CN')}</b>
          <dl>{Object.entries(row.values).map(([k,v])=><div key={k}><dt>{fieldNames.get(k)}</dt><dd>{v}</dd></div>)}</dl>
          <Metrics items={row.metrics}/></article>)}</details>}
    </>}
    {draft && <form onSubmit={e=>{e.preventDefault();void save({inputId,basis:draft.basis,expectedRevision:draft.revision,
      values:draft.values,metrics:draft.metrics,supersedesId:draft.supersedesId}).then(ok=>{if(ok)setDraft(undefined);});}}>
      {inputId && (previous.length>0||current?.supersedesId) && <section>
        <div className="qm-ctx-row"><label htmlFor="ledger-replacement">与较早输入的关系</label>
          <select id="ledger-replacement" disabled={pending} value={draft.supersedesId??''}
            onChange={e=>setDraft({...draft,supersedesId:e.target.value||undefined})}>
            <option value="">补充，保留之前的字段</option>
            {previous.map(i=><option key={i.id} value={i.dimensions!.id}>替代 {versionName(i.dimensions!.id)}</option>)}
          </select></div>
        {draft.supersedesId?<><small>旧组的字段与指标将退出后续派发。保留仍适用的值，并填写变更原因。</small>
          {previous.filter(i=>i.dimensions?.id===draft.supersedesId).map(i=><details key={i.id}>
            <summary>查看被替代的字段</summary>
            <dl>{Object.entries(i.dimensions!.values).map(([k,v])=><div key={k}><dt>{fieldNames.get(k)}</dt><dd>{v}</dd></div>)}</dl>
            <Metrics items={i.dimensions!.metrics}/></details>)}</>:
          current?.supersedesId&&<small>保存后恢复旧组的适用资格，请填写变更原因。</small>}
      </section>}
      <section><div className="qm-ctx-row"><h4>量化指标</h4><button className="ql-text" type="button" disabled={pending||draft.metrics.length>=40}
        onClick={()=>setDraft({...draft,metrics:[...draft.metrics,blankMetric()]})}><Icon name="plus" size={13}/>添加指标</button></div>
        {!draft.metrics.length && <small>可添加多项。每项至少填写指标名称和目标值。</small>}
        {draft.metrics.map((metric,index)=><fieldset key={index} disabled={pending} className="ql-metric-editor">
          <legend>指标 {index+1}</legend>
          {metricKeys.map(key=><label key={key}>{metricNames[key]}{(key==='name'||key==='target')&&' *'}
            <input aria-label={metricNames[key]+' '+(index+1)} required={key==='name'||key==='target'} value={metric[key]} maxLength={key==='evidence'?500:120}
              onChange={e=>setDraft({...draft,metrics:draft.metrics.map((value,i)=>i===index?{...value,[key]:e.target.value}:value)})}/></label>)}
          <button type="button" aria-label={'移除指标 '+(index+1)} onClick={()=>setDraft({...draft,metrics:draft.metrics.filter((_,i)=>i!==index)})}>移除</button>
        </fieldset>)}</section>
      {fieldGroups.map(([group,fields],index)=><details key={group} open={entry?index===3:index===0}>
        <summary>{group} <small>{fields.filter(f=>values[f[0]]?.trim()).length} / {fields.length}</small></summary>
        <div className="ql-field-grid">{fields.map(([id,name])=><label key={id}>{name}
          <textarea rows={2} maxLength={1000} value={values[id]??''} disabled={pending}
            onChange={e=>setDraft({...draft,values:{...values,[id]:e.target.value}})}/></label>)}</div>
      </details>)}
      <footer>{notice}<button type="button" disabled={pending} onClick={()=>{props.setEditing(false);setDraft(undefined);}}>取消</button>
        <button className="ql-solid" type="submit" disabled={pending||(!current&&!draft.metrics.length&&!Object.values(values).some(v=>v.trim()))}>核对并保存</button></footer>
    </form>}
  </div>;
}
