import {markdownRows} from '../markdownRows';
import type {DiscussionChart} from '../discussionPresentation';

export type Stop={time:string;name:string;detail:string};
export type Check={name:string;done:boolean;detail?:string};
type Table={heading:string;header:string[];rows:string[][]};
type Pair={name:string;left:string;right:string;note:string};
type Room={name:string;capacity:number;detail?:string};

export type TableView =
  | {kind:'compare';left:string;right:string;items:Pair[]}
  | {kind:'seats';people:number;rooms:Room[]}
  | {kind:'route';stops:Stop[]}
  | {kind:'chart';chart:DiscussionChart;unit:string}
  | {kind:'checks';items:Check[];source:'回复清单'|'任务分工'};

export function plain(line:string){
  return line.replace(/!?\[([^\]\n]*)\]\([^)]+\)/gu,'$1').replace(/<br\s*\/?>/giu,' ')
    .replace(/\*\*|__|~~|\x60/gu,'').replace(/(^|\s)\*([^*]+)\*(?=\s|$)/gu,'$1$2').replace(/\s+/gu,' ').trim();
}

// Only contiguous, complete GFM tables qualify. A shortened row or a numeric
// column with a missing measurement must never quietly become a zero.
function tables(lines:string[]){
  const result:Table[]=[];
  let heading='';
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(/^#{1,6}\s/u.test(line))heading=plain(line.replace(/^#+\s*/u,''));
    if(!line.includes('|')||!/^[:\s|-]+$/u.test(lines[i+1]??''))continue;
    let end=i+2;
    while(lines[end]?.includes('|'))end++;
    const table=markdownRows(lines.slice(i,end).join('\n'));
    if(!table)continue;
    i=end-1;
    const [header,...rows]=table.map(row=>row.map(plain));
    if(!rows.length||header.length<2||rows.some(r=>r.length!==header.length))continue;
    result.push({header,rows,heading});
  }
  return result;
}

export const clockTime=/^(?:[01]?\d|2[0-3])[:：][0-5]\d$/u;

function route({header,rows}:Table):TableView|undefined{
  const t=header.findIndex(s=>/^(?:时间|到达时间|开始时间|时刻|time)$/iu.test(s));
  const location=header.findIndex(s=>/^(?:地点|位置|站点|目的地|place|stop)$/iu.test(s));
  const place=location>=0?location:header.findIndex(s=>/^(?:行程|活动|环节|安排)$/u.test(s));
  if(t<0||place<0||rows.length<2||!rows.every(row=>clockTime.test(row[t])&&row[place]))return;
  return {kind:'route',stops:rows.map(row=>({time:row[t],name:row[place],
    detail:row.filter((v,i)=>i!==t&&i!==place&&v).join(' · ')}))};
}

function checks({header,rows}:Table):TableView|undefined{
  const state=header.findIndex(h=>/^(?:完成情况|状态|进度)$/u.test(h));
  const item=header.findIndex(h=>/^(?:工作|事项|任务|项目|待办|分工|工作项|任务名称)$/u.test(h));
  if(state<0||item<0||!rows.every(r=>r[item]&&/^(?:已完成|完成|待开始|进行中|未完成|受阻|待确认|待处理)$/u.test(r[state])))return;
  return {kind:'checks',source:'回复清单',items:rows.map(r=>({name:r[item],done:/^已?完成$/u.test(r[state]),
    detail:r.filter((v,i)=>i!==item&&v).join(' · ')}))};
}

function attendance(prose:string){
  const guests=new Set([...prose.matchAll(/(?:报名人数|来宾人数|参会人数|到场人数|预计到场|已报名|现有报名|共需容纳|需要容纳)\s*(?:为|共|[：:])?\s*(\d{1,5})\s*(?:人|名|位)/gu)].map(m=>Number(m[1])));
  if(guests.size===1)return [...guests][0];
}

function seatPlan(rooms:Room[],prose:string):TableView|undefined{
  if(rooms.length<2||rooms.length>4||new Set(rooms.map(r=>r.name)).size!==rooms.length)return;
  const people=attendance(prose);
  if(people)return {kind:'seats',people,rooms};
}

function roomList(prose:string){
  const rooms=[...prose.matchAll(/(?:^|[。\n、，,；;])\s*([\p{L}0-9]{1,8}(?:厅|会场|教室|会议室))\s*(?:有|共|[：:])?\s*([1-9]\d{0,4})\s*席(?=[。，,；;、\n\s]|$)/gu)]
    .map(m=>({name:m[1],capacity:Number(m[2])}));
  return seatPlan(rooms,prose);
}

function seats({header,rows}:Table,prose:string):TableView|undefined{
  const capacity=header.findIndex(h=>/^(?:座位数?|席位数?|容量|可容纳人数|座位容量)(?:[（(][人席个][）)])?$/u.test(h));
  const name=header.findIndex(h=>/^(?:会场|场地|教室|会议室|展厅|大厅|场馆|方案|地点|厅名)$/u.test(h));
  if(capacity<0||name<0||!rows.every(row=>row[name]&&/^[1-9]\d{0,4}\s*(?:席|人|座|个)?$/u.test(row[capacity])))return;
  return seatPlan(rows.map(row=>{
    const detail=row.flatMap((v,i)=>i!==name&&i!==capacity&&v?[header[i]+' '+v]:[]).join(' · ');
    return {name:row[name],capacity:parseInt(row[capacity],10),...(detail&&{detail})};
  }),prose);
}

function chart({header,rows,heading}:Table):TableView|undefined{
  const [axis,...names]=header;
  if(rows.length<3||rows.length>100||!names.every(Boolean)||names.length>8||
    !/^(?:日期|时间|月份|年份|季度|周次|天数|周期|星期|天|月|年|date|week|month|year|time)$/iu.test(axis))return;
  const labels=rows.map(row=>row[0]);
  if(labels.some(v=>!v)||new Set(labels).size!==rows.length)return;
  const units=new Set<string>();
  const series=names.map((label,i)=>({label,values:rows.map(row=>{
    const value=row[i+1].match(/^([-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|元|万|人|次|名|件|份|个|千|小时|分钟|天|单|台|ms|kg)?$/iu);
    if(!value)return NaN;
    units.add(value[2]??'');
    return Number(value[1].replace(/,/g,''));
  })}));
  if(units.size!==1||series.some(s=>s.values.some(n=>!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER)))return;
  return {kind:'chart',chart:{type:'line',labels,series,title:heading||names[0]},unit:[...units][0]};
}

function compare({header,rows}:Table){
  const pair=header.flatMap((h,i)=>/^(?:原(?:版|文|稿|方案)|旧版|新版|当前版|更新[前后]|修改[前后]|调整[前后]|变更[前后]|优化[前后]|方案\s*[A-Z甲乙丙一二三12]|[vV]?\d+(?:\.\d+)+|[vV]?\d{4}(?!\d)|版本\s*[\dA-Z])/u.test(h)?[i]:[]);
  // “新版变化” is a version column, not a separate explanation.
  const detail=header.findIndex((h,i)=>!pair.includes(i)&&/变化|改动|主要区别|差异|改进|区别|变更|提升点/u.test(h));
  const [l,r]=pair.length===2?pair:detail===3&&/维度|指标|项目|对比项|功能/u.test(header[0])?[1,2]:[];
  if(l===undefined||header[l]===header[r]||!header[l]||!header[r])return;
  if(!rows.every(row=>row[l]&&row[r]))return;
  const name=l>0?0:-1;
  const items=rows.map(row=>({name:row[name]||'',left:row[l],right:row[r],note:row[detail]||''}));
  if(items.length)return {kind:'compare' as const,left:header[l],right:header[r],items};
}

// A reply can start with context and suggestions before the actual comparison.
// Join related sections only when both column headings agree, in source order.
export function tableView(lines:string[],prose:string):TableView|undefined{
  const all=tables(lines);
  const pairs=all.map(compare).filter(p=>p!==undefined);
  const first=pairs[0];
  if(first)return {...first,items:pairs.filter(p=>p.left===first.left&&p.right===first.right).flatMap(p=>p.items)};
  for(const table of all){
    const view=seats(table,prose)??route(table)??checks(table)??chart(table);
    if(view)return view;
  }
  if(!all.length)return roomList(prose);
}
