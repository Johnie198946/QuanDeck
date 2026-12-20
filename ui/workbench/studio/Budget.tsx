import {DailyBudget} from './DailyBudget';
import {useState} from 'react';
import type {TripTable} from '../../../src/data/studioTable';
import {Icon} from '../../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {optionalCosts,stayCaution,stayReferences,expenseType,money,priceBasis,sumExpenses,categoryTotals} from '../../../src/data/studioBudget';
import {daySubject,travelDay,type Expense} from '../../../src/data/travelStudio';
import {useStudio} from './context';

export function BudgetButton({detail=false}:{detail?:boolean}){
  const {ledger:report,budget}=useStudio();
  return <button type="button" className={detail?'qds-summary-link':'qds-text'} onClick={budget}>
    <Icon name="table" size={14}/>费用{detail&&report.totals.length>0?' · '+report.prices.length+' 笔':''}
    <Icon name="chevron-right" size={12}/>
  </button>;
}

function RailPass({pass:p}:{pass:TripTable['ledger']['passes'][number]}){
  const [start,select]=useState(p.start);
  const chosen=p.windows.find(w=>w.start===start)||p;
  const gap=chosen.difference;
  const [limit,set]=useState(0);
  return <details className="qds-pass">
    <summary><b>{p.name}{!/(日|天|day)/i.test(p.name)&&' · '+p.length+' 日'}</b><span>{chosen.start.slice(5)} 至 {chosen.end.slice(5)}</span>
      <strong>{gap===0?'持平':(gap<0?'通票少付 ':'单买少付 ')+p.currency+' '+Math.abs(gap).toLocaleString()}</strong>
      <Icon name="chevron-down" size={13}/></summary>
    <p>单买 {p.single.toLocaleString()} · 通票 {p.cost.toLocaleString()} 加另付 {chosen.extra.toLocaleString()}，共 {chosen.withPass.toLocaleString()} {p.currency}</p>
    <p>{p.detail} <a href={p.source} target="_blank" rel="noreferrer">运营方 ↗</a></p>
    <div className="qds-pass-table" role="group" aria-label={p.name+' 启用日试算'}>
      <div><span>启用日</span><span>覆盖票价</span><span>另付</span><span>总额</span><span>比单买</span></div>
      {p.windows.map(w=><button type="button" key={w.start} onClick={()=>select(w.start)} aria-pressed={w.start===chosen.start}>
        <span>{w.start.slice(5)}{w.start===p.start&&<small>最低</small>}</span>
        <span>{w.covered.toLocaleString()}</span><span>{w.extra.toLocaleString()}</span><b>{w.withPass.toLocaleString()}</b>
        <span>{w.ratio>0?'+':''}{(100*w.ratio).toFixed(1)}%</span>
      </button>)}
    </div>
    {gap>0&&<div className="qds-flex-fare">
      <span>愿为临时改线多付</span>{[0,10,20].map(v=><button key={v} type="button" aria-pressed={limit===v} onClick={()=>set(v)}>{v}%</button>)}
      <small role="status">{chosen.ratio<=limit/100?'差额在可接受范围内':'差额超过所选范围'}</small>
    </div>}
    <details><summary>逐段核对　{chosen.count} 段覆盖 · {p.details.length-chosen.count} 段另付</summary>
      {p.details.map(r=><p key={r.key}>{r.day.slice(5)}　{r.label}　{r.low.toLocaleString()}　{r.eligible&&r.day>=chosen.start&&r.day<=chosen.end?'覆盖':'另付'}</p>)}
    </details>
  </details>;
}

function CostLead({p,dates}:{p:Expense;dates?:string}){
  return <div className="qds-cost-open">
    <b>{expenseType[p.category]} · {p.label}</b>
    <small>{dates?dates+'　':''}待询价</small>
    {p.lead&&<p>{p.lead} {p.leadUrl&&<a href={p.leadUrl} target="_blank" rel="noreferrer">参考 ↗</a>}</p>}
  </div>;
}
function PendingCosts({items}:{items:Expense[]}){
  const [filter,choose]=useState<Expense['category']>();
  const categories=(Object.keys(expenseType) as Expense['category'][]).flatMap(id=>{
    const count=items.filter(v=>v.category===id).length;
    return count?[{id,label:expenseType[id]+' '+count}]:[];
  });
  const groups=new Map<string,Expense[]>();
  for(const p of items){
    if(filter&&p.category!==filter)continue;
    const key=JSON.stringify([p.category,p.label,p.lead,p.leadUrl]);
    const rows=groups.get(key)||[];
    rows.push(p);groups.set(key,rows);
  }
  return <details className="qds-unknown-fees">
    <summary>待询价 · {items.length} 项　<small>{categories.map(c=>c.label).join('　')}</small></summary>
    {categories.length>1&&<div className="qds-pills qds-ledger-filter" role="group" aria-label="按费用类型筛选">
      <button type="button" aria-pressed={!filter} onClick={()=>choose(undefined)}>全部</button>
      {categories.map(c=><button type="button" key={c.id} aria-pressed={filter===c.id} onClick={()=>choose(c.id)}>{c.label}</button>)}
    </div>}
    {Array.from(groups.values()).sort((a,b)=>Number(!!b[0].lead)-Number(!!a[0].lead)).map(group=>{
      const first=group[0];
      return <CostLead key={first.key} p={first} dates={Array.from(new Set(group.map(p=>p.day.slice(5)))).join('、')}/>;
    })}
  </details>;
}
export function Budget({close}:{close:()=>void}){
  const {plan,ledger,ask,busy}=useStudio();
  const {prices,missing,totals,passes,railCount,datedRails,allRails,stale}=ledger;
  const references=stayReferences(missing);
  return <ModalDialog className="qds-modal qds-budget" onDismiss={close} aria-label="行程费用" dismissOnBackdrop>
    <header><strong>行程费用</strong><DialogCloseButton onClick={close} label="关闭"/></header>
    <div className="qds-dialog-scroll">
      <h3>{prices.some(p=>!p.source)?'费用小计 · 含自填':missing.length?'已有报价小计':'参考价小计'}</h3>
      <div className="qds-totals">
        {totals.map(row=>{
          const condition=optionalCosts(prices,row);
          return <div key={row.unit+row.currency}>
          <small>{priceBasis[row.unit]} · {row.count} 笔{condition?' · 含备用':''}</small><strong>{money(row)}</strong>
          {condition&&<p className="qds-scenario">{condition}</p>}
          {categoryTotals(prices,row).map(t=><div className="qds-total-line" key={t.category}>
            <span>{expenseType[t.category]} · {t.count} 笔</span><span>{money(t)}</span>
          </div>)}
        </div>})}
      </div>
      <p className="qds-meta">{stale?'日期已改，原报价不再计入。':prices.length?
        (allRails?'铁路 '+railCount+' / '+allRails+' 段有票价，其中 '+datedRails+' 段按日期查得。':'')+'待询价不计入。每人、每间和每车分开小计。':
        '还没有与本次日期和路线匹配的报价。'}</p>
      {!!references.length&&<section className="qds-room-estimates">
        <h3>住宿试算</h3>
        {references.map(r=><div key={r.title}>
          <a href={r.url} target="_blank" rel="noreferrer">{r.title} ↗</a>
          <div><small>{r.calculation}</small><strong>{r.amount}</strong></div>
        </div>)}
        <small>{stayCaution}</small>
      </section>}
      <DailyBudget/>
      {!!missing.length&&<PendingCosts items={missing}/>}
      {passes.length>0&&<><h3>单买与连续通票</h3>
        <p className="qds-meta">按已查单程低价比较所有连续日期。未确认覆盖的车段另付，未报价、席别升级及联票优惠不计。</p>
        {passes.map(p=><RailPass key={p.name+p.length} pass={p}/>)}</>}
      {(prices.length>0||missing.length>0)&&<h3>按天查看</h3>}
      {plan?.days.map((d,i)=>{
        const rows=prices.filter(r=>r.i===i);
        const pending=missing.filter(r=>r.i===i);
        if(!rows.length&&!pending.length)return null;
        return <details className="qds-cost-day" key={d.id}>
          <summary><span>{travelDay(plan.schedule?.startDate,i).slice(5)}　{daySubject(d.title,travelDay(plan.schedule?.startDate,i))}</span>
            <small>{sumExpenses(rows).map(x=>money(x)+' / '+priceBasis[x.unit]).join(' · ')}
              {!!pending.length&&<em>{pending.length} 项待询</em>}</small><Icon name="chevron-down" size={13}/></summary>
          {rows.map(r=><a key={r.key} href={r.source||undefined} target="_blank" rel="noreferrer">
            <span><b>{expenseType[r.category]} · {r.label}</b><small>{r.note}</small></span><strong>{money(r)}<small>{priceBasis[r.unit]} · {r.source?'来源 ↗':'自填'}</small></strong>
          </a>)}
          {pending.map(r=><CostLead key={r.key} p={r}/>)}</details>;
      })}
    </div>
    <footer><button type="button" className="qds-action" onClick={close}>返回</button>
      <button type="button" className="qr-primary-action" disabled={busy} onClick={()=>{close();ask('plan','沿用当前行程和日期，复核待询项目、每晚住宿价格和单人车费，比较适用的连续通票。给我一版可核对的新稿。')}}>请 Agent 复核费用</button>
    </footer>
  </ModalDialog>;
}
