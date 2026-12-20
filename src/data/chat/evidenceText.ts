import type {Citation} from './catalog';
import {clamp} from './privacy';

/** A clipped note is untrusted Markdown. A number inside a quotation must not become a Chat citation. */
export function plain(text:string){
  return text.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/https?:\/\/\S+/gi,'')
    .replace(/\[本机文件\]|\[记录编号\]|\[选段批注\]/g,'').replace(/\[(\d+)\]/g,'（$1）')
    .replace(/[*#~|>]/g,'').replace(/[\x60_]{2,}/g,'').replace(/\s+/g,' ').trim();
}
export function short(text:string,size:number){
  const t=plain(text);
  if(t.length<=size)return t;
  const last=Math.max(t.lastIndexOf('。',size),t.lastIndexOf('！',size),t.lastIndexOf('？',size));
  return last>=size*.30?t.slice(0,last+1):clamp(t,size);
}
export function insight(r:Citation,size=110){
  const raw=plain(r.excerpt).replace(/^(?:记录进展|任务进展|公开回复|个人待办完成|日程待办已完成|笔记(?:变化|修订)|我的要求|手动结束，未验收|任务完成|验收通过|已提交|完成说明|我的判断|确认决定|任务变动|工作受阻)(?: · |$)/,'')
    .replace(/^(?:可以。|好的[，。]|笔记待办已完成(?: · 完成说明 )?)/,'')
    .replace(/^.*?(?:核心判断|核心观点|核心结论|关键结论|结论先行)[：:]\s*/,'')
    .replace(/^(?:一、)?研究目的与范围\s*/,'');
  if(!raw||raw===plain(r.title)||/^(?:打开|查看|已完成|已勾选|已验收|已标记|已通过|已完成任务|任务已标记完成|手动结束任务，未验收|如上|OK|已移除|移除了原文)[。！]?$/i.test(raw))return '';
  return short(raw,size);
}
export function citation(rows:Citation[]){
  return (...items:(Citation|undefined)[])=>[...new Set(items.flatMap(r=>r&&rows.includes(r)?['['+(rows.indexOf(r)+1)+']']:[]))].join(' ');
}
export const label=(r:Citation,size=72)=>short(r.title,size);
export const section=(title:string,rows:string[])=>rows.length?'### '+title+'\n'+rows.map(s=>'- '+s).join('\n'):'';
export const paragraphs=(items:(string|false|undefined)[])=>items.filter(Boolean).join('\n\n');
export function distinct<T>(rows:T[],key:(row:T)=>string|undefined){
  const seen=new Set<string|undefined>();
  return rows.filter(r=>{const value=key(r);if(seen.has(value))return false;seen.add(value);return true});
}
