import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {type MissingDay,rangeGroup,recordDaily,type RangeInput} from '../../../src/data/dailyCosts';
import {money,expenseType} from '../../../src/data/studioBudget';
import {setStudioPlan} from '../../../src/data/studioStore';
import {useStudio} from './context';
import './daily-budget.css';

function EditRange({row,done}:{row:MissingDay;done:()=>void}){
  const {note,ledger,notify,busy}=useStudio();
  const {line,value}=row;
  const [base]=useState(note);
  const [low,setLow]=useState(value?String(value.low):''),[high,setHigh]=useState(value?String(value.high):'');
  const [currency,setCurrency]=useState(value?.currency||ledger.totals[0]?.currency||'');
  const [unit,setUnit]=useState(value?.unit||(line.category==='stay'?'room':'person'));
  const [batch,apply]=useState(false),[saving,save]=useState(false),[error,warn]=useState('');
  const group=rangeGroup(ledger.daily,row);
  const [to,until]=useState(group.length);
  const [memo,explain]=useState(value?.memo||'');
  const list=batch?group.slice(0,to):[row];
  async function commit(drop=false){
    if(saving||busy)return;
    const min=low.trim(),max=high.trim()||min;
    if(!drop&&![min,max].every(n=>/^\d+(?:\.\d{1,2})?$/.test(n))){warn('请填写金额，最多保留两位小数。');return}
    const input:RangeInput={low:Number(min),high:Number(max),unit,currency,memo:memo.trim()||undefined};
    save(true);warn('');
    try{
      await setStudioPlan(base,plan=>recordDaily(plan,list,drop?undefined:input));
      notify(drop?'已恢复待询价':'已更新 '+list.length+' 项预算');
      done();
    }catch(e){warn(e instanceof Error?e.message:'未能保存预算');save(false)}
  }
  return <div className="qds-day-estimate" aria-label="按日填写预算">
    <b>{line.day} · {expenseType[line.category]}</b>
    <div>{line.label}</div>
    {line.lead&&<small>{line.lead} {line.leadUrl&&<a target="_blank" rel="noreferrer" href={line.leadUrl}>参考 ↗</a>}</small>}
    <div className="qds-range">
      <label>下限<input type="text" inputMode="decimal" value={low} aria-label="预算下限" onChange={e=>setLow(e.target.value)} placeholder="金额"/></label>
      <label>上限<input type="text" inputMode="decimal" value={high} aria-label="预算上限" onChange={e=>setHigh(e.target.value)} placeholder="同下限"/></label>
      <label>币种<input type="text" maxLength={3} aria-label="预算币种" value={currency} onChange={e=>setCurrency(e.target.value.toUpperCase())} placeholder="JPY"/></label>
      <label>单位<select aria-label="预算单位" disabled={line.category!=='stay'} value={unit}
        onChange={e=>setUnit(e.target.value==='room'?'room':'person')}>
        <option value="person">每人</option>{line.category==='stay'&&<option value="room">每间</option>}
      </select></label>
    </div>
    <label>预算依据（选填）<input aria-label="预算依据" type="text" maxLength={140} placeholder="例如，按去年单人含早价估算" value={memo} onChange={e=>explain(e.target.value)}/></label>
    {group.length>1&&<label className="qds-apply-all"><input type="checkbox" aria-label="连续住宿统一填入" checked={batch} onChange={e=>apply(e.target.checked)}/>
      {value?'同时修改后续同价住宿':'连续几晚使用这个预算'}{!batch&&'（最多 '+group.length+' 晚）'}</label>}
    {batch&&group.length>1&&<label>同价入住至
      <select aria-label="连续住宿最后一晚" value={list.length} onChange={e=>until(Number(e.target.value))}>
        {group.slice(1).map((r,i)=><option key={r.line.key} value={i+2}>{r.line.day} 晚 · 共 {i+2} 晚</option>)}
      </select></label>}
    <small>{line.category==='meal'?'仅填当天尚未单列的餐费。':'填写一晚的金额。'}保存后计入自填预算，调整日期或更换地点需重新填写。</small>
    {error&&<p role="alert" className="qds-risk">{error}</p>}
    <div className="qds-edit-range">
      {value&&<button type="button" className="qds-text" disabled={saving||busy} onClick={()=>commit(true)}>{batch?'恢复 '+list.length+' 晚待询价':'恢复待询价'}</button>}
      <button type="button" className="qds-btn" onClick={done} disabled={saving}>取消</button>
      <button type="button" className="qr-primary-action" disabled={saving||busy} onClick={()=>commit()}>{batch?'保存 '+list.length+' 晚预算':'保存预算'}</button>
    </div>
  </div>;
}

export function DailyBudget(){
  const {ledger:{daily},busy}=useStudio();
  const [key,setKey]=useState(''),[open,toggle]=useState(false);
  if(!daily.length)return null;
  const keyOf=({line}:MissingDay)=>line.i+'_'+line.key;
  const row=daily.find(p=>keyOf(p)===key)||daily.find(p=>!p.value)||daily[0];
  return <details className="qds-fill-budget" open={open} onToggle={e=>toggle(e.currentTarget.open)}>
    <summary><Icon name="pencil" size={14}/><b>填写食宿预算</b><small>{daily.filter(p=>p.value).length} / {daily.length} 项</small><Icon name="chevron-down" size={14}/></summary>
    <select aria-label="选择日期与费用" value={keyOf(row)} disabled={busy} onChange={e=>setKey(e.target.value)}>
      {daily.map(p=><option key={keyOf(p)} value={keyOf(p)}>{p.line.day.slice(5)} · {expenseType[p.line.category]} · {p.value?money(p.value):p.line.label.slice(0,28)}</option>)}
    </select>
    {open&&<EditRange key={keyOf(row)+(row.value?'written':'pending')} row={row} done={()=>{setKey('');toggle(false)}}/>}
  </details>;
}
