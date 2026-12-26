import {describeChange,reviewText,type DocumentChange,type DocumentLine} from './documentRevisions';

// Parse whole quantities. A date, a grouped amount or a rate must not yield a
// second hit for its last digits. A match is a lead, never a replacement rule.
const measurable=/(?<![\dA-Za-z_])(?:(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]|\d{4}[-/]\d{1,2}[-/]\d{1,2}|[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:[-.:/]\d+)*(?:\s*(?:万元|亿元|万美元|亿美元|美元|日元|欧元|人民币|元|小时|分钟|秒|万人次|万人|人次|人天|人日|人|家|名|个百分点|个|项|天|日|周|月|年|场|笔|组|台|件|份|套|单|页|公里|千克|%|万次|万|亿|次|GB|TB|ms|kg|km|USD|JPY))?)(?![\dA-Za-z_])/gi;
function measures(text:string){
  const normalized=text.replace(/[０-９％，：．－／]/g,v=>String.fromCharCode(v.charCodeAt(0)-0xfee0));
  return Array.from(normalized.matchAll(measurable),m=>{
    const value=m[0].replace(/[\s,]/g,'').toUpperCase()
      .replace(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/,'$1年$2月$3日')
      .replace(/^(\d{4}年)?0?(\d{1,2})月0?(\d{1,2})[日号]$/,'$1$2月$3日')
      .replace(/^(\d):(\d\d)$/,'0$1:$2');
    return {at:m.index,end:m.index+m[0].length,value};
  });
}


// Compare the nearest label first, then the column and the section. Distinct
// known dimensions rule out a match. Missing labels do not imply equality.
const metric=/转化率|退款率|点击率|复购率|留存率|流失率|增长率|毛利率|利润率|到场率|完成率|出勤率|通过率|渗透率|占比|预算|成本|支出|收入|营收|销售额|利润|单价|报名|到场|样本|曝光|点击|验收|发售|上线|截止|交付|开幕|闭幕|conversion rate|refund rate|revenue|cost|budget/gi;
// An unfamiliar rate may still disambiguate two otherwise equal percentages.
const namedRate=/[\u4e00-\u9fff]{2}(?:率|(?<!季|年|月|周)度)/g;
const subject=/(?:投放|场地|推广|宣传|设备|采购|人力|差旅|物料|渠道|营销)(?=.{0,3}(?:预算|成本|支出|收入))|[\u4e00-\u9fff]{2,4}(?:场(?!地)|分部|分站|门店)|[东西南北]区/g;
const period=/去年|今年|明年|上月|本月|下月|上周|本周|下周|上季度|本季度|下季度|第[一二三四]季度|Q[1-4]|\d{4}年|\d{1,2}月/gi;
const basis=/目标|计划|预计|实际|已到场|已完成|已发生|预测|预估|实际值|预计值|历史值/g;
function dimension(pattern:RegExp,label:string){
  return label.match(pattern)?.at(-1)?.toLowerCase();
}
function scope(row:Pick<DocumentLine,'text'|'section'|'columns'>,at:number,end:number){
  const {text,section,columns}=row;
  const prefix=text.slice(Math.max(0,at-42),at).split(/[，,。;；\n、|！？]/).at(-1)!;
  const suffix=text.slice(end,end+14).split(/[，,。;；\n、|！？\d]/)[0];
  // Both the first cell and the column can carry the metric or time period.
  const cells=columns?text.slice(0,at).replace(/^\|/,'').split('|'):[];
  const column=columns?.[cells.length-1]??'';
  const rowLabel=cells.length>1?cells[0]:'';
  const label=section+' '+rowLabel+' '+column+' '+prefix;
  const rate=/[%％]/.test(text.slice(at,end));
  const identify=(s:string)=>dimension(metric,s)??(rate?dimension(namedRate,s):undefined);
  const tag=identify(prefix)??identify(suffix)??identify(label);
  const mode=dimension(basis,label);
  return [tag==='营收'?'收入':tag,dimension(subject,label),dimension(period,label),
    mode?.replace(/^(?:计划|目标|预计值?|预测|预估)$/,'计划').replace(/^(?:已到场|实际值?|已完成|已发生)$/,'实际')];
}
type Scope=ReturnType<typeof scope>;
function compatible(a:Scope,b:Scope){
  return !a.some((value,i)=>value&&b[i]&&value!==b[i]);
}
type Row=Pick<DocumentLine,'section'|'text'|'columns'>;
type ReferenceChange={ref:{text:string};latest?:{text:string}};

// Count by subject as well as value. A new 20% refund rate cannot offset a
// removed 20% conversion rate. Moves within the same context still cancel.
function removedValues(changes:DocumentChange[],refs:ReferenceChange[]){
  const removed=new Map<string,Scope[]>();
  function collect(changed:DocumentChange[]){
    const counts=new Map<string,{value:string;labels:Scope;count:number}>();
    const values=(row:Row)=>measures(row.text).filter(m=>m.value.length>=2)
      .map(({value,at,end})=>({value,labels:scope(row,at,end)}));
    for(const c of changed){
      const before=values(c.source??{text:c.before,section:c.section});
      const after=values(c.target??{text:c.after,section:c.section});
      // Editing the wording around a quantity need not remove it. Offsetting
      // by index alone would, however, miss a reassignment to another metric.
      for(const [items,other,sign] of [[before,after,1],[after,before,-1]] as const){
        for(const [i,{value,labels}] of items.entries()){
          if(value===other[i]?.value&&compatible(labels,other[i].labels))continue;
          const key=[value,...labels].join('|');
          const item=counts.get(key)??{value,labels,count:0};
          item.count+=sign;
          counts.set(key,item);
        }
      }
    }
    for(const {value,labels,count} of counts.values())if(count>0){
      const items=removed.get(value)??[];
      items.push(labels);
      removed.set(value,items);
    }
  }
  collect(changes);
  for(const {ref,latest} of refs)if(latest)
    collect([{before:reviewText(ref.text),after:reviewText(latest.text),section:''}]);
  return removed;
}

const fields=/(?:^|[，；。|])\s*(负责人|主责人|对接人|交付人|活动地点|举办地点|地点|举办地|场地|交付时间|截止时间|发布时间|活动时间|发布范围|适用范围|受众|目标人群|发布渠道|交付方式|交付物|活动形式)\s*(?:为|是|[:：|])\s*([^，。；！？|\n]{1,32})/g;
const decisions=[
  /线上|线下|远程|现场/g,
  /免费|付费|收费/g,
  /允许|禁止|不得|必须|无需|不允许|不需要|需要|可选|强制/g,
  /照常举行|如期举行|按期|提前|延后|延期|推迟|取消|暂停|恢复|终止|停止|不再|继续/g,
  /(?:上线|发布|开幕|审批|交付|签约|验收|付款|发货)(?:之)?[前后]/g,
];
function assertions(text:string){
  return text.replace(/(?:并未|不会|没有|不再|不|未)取消/g,'照常举行')
    .replace(/取消按钮|(?:由|从)[^，；。|]{1,16}(?:改为|调整为|转为|改成)/g,'');
}
function meaning(word:string){
  if(/^(?:不允许|禁止|不得)$/.test(word))return '禁止';
  if(/^(?:无需|不需要)$/.test(word))return '无需';
  if(/^(?:付费|收费)$/.test(word))return '收费';
  if(/^(?:延后|延期|推迟)$/.test(word))return '延期';
  return word;
}
// An isolated modal like 需要 is too broad to use as a search term.
function oldTerm(before:string,word:string){
  if(!/^(?:需要|不需要|必须|无需|不得|允许|禁止|不允许|继续|暂停|取消|停止|不再)$/.test(word))return word;
  const object=before.slice(before.indexOf(word)+word.length).match(/^[\u4e00-\u9fff]{2}/)?.[0];
  return object?word+object:undefined;
}
// Promote changes of premise, not arbitrary edits to a sentence containing
// a keyword. Never interpret a question or a hypothetical as a new decision.
function premise(before:string,after:string){
  if(!before||!after||/[？?]|如果|假如|是否|讨论|考虑|建议|可能|要不要|如需/.test(before+after))return;
  const updated=new Map(Array.from(after.matchAll(fields),m=>[m[1],m[2].trim()]));
  for(const [,label,value] of before.matchAll(fields)){
    const next=updated.get(label),old=value.trim();
    // Quantities, including dates, must pass the dimensional checks below.
    if(next&&old!==next&&!/[0-9０-９]/.test(old))return {label,old};
  }
  const left=assertions(before),right=assertions(after);
  for(const rule of decisions){
    const old=left.match(rule)??[],next=right.match(rule)??[];
    const former=new Set(old.map(meaning)),current=new Set(next.map(meaning));
    const from=old.find(word=>!current.has(meaning(word)));
    const to=next.find(word=>!former.has(meaning(word)));
    if(from&&to)return {label:'执行条件',old:oldTerm(left,from)};
    if(to&&/^(?:不再|延期|推迟|取消|暂停|终止|停止|禁止|不得)$/.test(to)&&
      !/(?:未|没有|并未|不|不要)(?:取消|延期|暂停|停止)|取消按钮/.test(after))return {label:'执行条件'};
  }
}

export function impactSignals(changes:DocumentChange[],refs:ReferenceChange[]){
  const removed=removedValues(changes,refs);
  const terms=new Set<string>();
  const edits=changes.map(c=>{
    const change=describeChange(c.before,c.after);
    const signal=premise(change.before,change.after);
    if(signal?.old&&signal.old.length>=2&&terms.size<16)terms.add(signal.old);
    return {section:c.section,...change,...signal&&{premise:signal.label}};
  }).filter(c=>c.before!==c.after);

  function match(row:Row,manuscript=true){
    const hits=new Set<string>(),weak=new Set<string>();
    let first=-1,possible=-1;
    if(removed.size)for(const {value,at,end} of measures(row.text)){
      const candidates=removed.get(value);
      if(!candidates)continue;
      const near=row.text.slice(Math.max(0,at-14),at);
      if(/原(?:计划|定|为|预算)|此前|修改前|调整前|从|由/.test(near)&&
        /^[，,、。\s]*(?:现|已|调整|更新|变更|改|增|降|升|提|变|减)/.test(row.text.slice(end,end+8)))continue;
      const labels=scope(row,at,end);
      for(const prior of candidates){
        if(!compatible(prior,labels))continue;
        if(prior.some((v,i)=>i<2&&v&&v===labels[i])||manuscript&&/摘要|总结|汇总|合计|结论/.test(row.section+row.text.slice(0,16))){
          hits.add(value);
          if(first<0)first=at;
          break;
        }
        weak.add(value);
        if(possible<0)possible=at;
      }
    }
    const numeric=first>=0;
    for(const term of terms){
      let at=row.text.indexOf(term);
      while(at>=0&&/(?:不再|取消|禁止|并非|无需|不是|原定|原负责人|从|由原|取代|非|未|不)\s*$/.test(row.text.slice(Math.max(0,at-8),at)))
        at=row.text.indexOf(term,at+term.length);
      if(at<0)continue;
      if(first<0)first=at;
      hits.add(term);
    }
    if(hits.size)return {at:first,matches:[...hits],uncertain:false,numeric};
    if(weak.size)return {at:possible,matches:[...weak],uncertain:true,numeric:false};
  }
  return {edits,match,hasValues:removed.size>0,active:!!(removed.size||terms.size)};
}
