import type {NoteReceipt} from '../noteReceipts';
import {noteTextSplices} from '../noteTextEdits';
import {receiptNarrative} from '../receiptNarrative';
import {resultContent} from '../resultExcerpt';
import {hasSecret} from '../chat/privacy';
import {safeDiscussionUrl} from '../discussion';
import {markdownFileReferences} from '../projectFilePath';
import {resultPictures,withoutFileLists,type WorkDocument} from './noteResultFiles';
import {clockTime,plain,tableView,type Check,type Stop,type TableView} from './taskPreviewTables';

type Source={url:string;label:string;host:string};
type Section={title:string};
type Changes={kind:'edits';before:string;after:string;changes:ReturnType<typeof noteTextSplices>};
export type TaskView=TableView|Changes|{kind:'gallery';pictures:WorkDocument[]}
  |{kind:'sources';sources:Source[];evidence:string[]}|{kind:'outline';sections:Section[]};
export type TaskPreview={lead:string;view:TaskView};
export type PreviewInput={body:string;files?:WorkDocument[];original?:string;links?:{label:string;url:string}[]};

function readableLines(text:string){
  let fence='';
  return text.split(/\r?\n/u).map(line=>{
    const mark=line.match(/^ {0,3}(\x60{3,}|~{3,})/u)?.[1];
    if(mark){
      if(!fence)fence=mark;
      else if(mark.startsWith(fence))fence='';
      return '';
    }
    if(fence||/^(?: {4}|\t| *[>]| *<| *\[\[qd:)/u.test(line))return '';
    if(/^\s*\x60[^\x60]*\x60\s*$/u.test(line))return '';
    return line.trim();
  });
}

function sourcesOf(text:string,links:PreviewInput['links']){
  const sources=new Map<string,Source>();
  function add(candidate:string,label:string){
    const url=safeDiscussionUrl(candidate);
    if(!url||hasSecret(url)||hasSecret(label)||sources.has(url))return;
    const parsed=new URL(url);
    if([...parsed.searchParams.keys()].some(k=>/key|token|signature|^sig$|secret|auth|password|^x-amz-/iu.test(k)))return;
    const host=parsed.hostname.replace(/^www\./u,'');
    sources.set(url,{url,host,label:!label||label.includes('://')?host:plain(label)});
  }
  for(const link of links??[])add(link.url,link.label);
  for(const link of markdownFileReferences(text))if(!link.image)add(link.address,link.label);
  for(const m of text.matchAll(/<((?:https?):\/\/[^<>\s]+)>/giu))add(m[1],'');
  return [...sources.values()];
}

// Compare only an explicitly paired revision or an edit of this exact receipt.
// A new task round may answer a different question altogether.
function revision(lines:string[],after:string,original?:string):Changes|undefined{
  let before=original;
  if(!before){
    const rows=lines.filter(Boolean).map(line=>plain(line.replace(/^#{1,6}\s+/u,'')));
    const part=(i:number)=>{
      const value=rows[i].replace(/^[^：:]+[：:]?\s*/u,'');
      return value?{value,end:i}:{value:rows[i+1],end:i+1};
    };
    const from=rows.findIndex(s=>/^(?:原文|原稿|上一稿|修改前)(?:[：:]|$)/u.test(s));
    const to=rows.findIndex(s=>/^(?:改为|修改后|建议稿|修订稿|本次建议|新稿)(?:[：:]|$)/u.test(s));
    if(from<0||to<=from||part(from).end!==to-1)return;
    before=part(from).value;
    after=part(to).value;
  }
  if(!before||!after||before===after||Math.max(before.length,after.length)>1200)return;
  const changes=noteTextSplices(before,after);
  // Treat a time such as 09:45 as one change, not two unrelated digits.
  for(let i=changes.length-1;i>0;i--){
    const a=changes[i-1],b=changes[i];
    const between=after.slice(a.offset+a.after.length,b.offset);
    if(!/^[\d.:：/-]{0,2}$/u.test(between))continue;
    a.before+=between+b.before;
    a.after+=between+b.after;
    changes.splice(i,1);
  }
  if(changes.length&&changes.length<=18)return {kind:'edits',before,after,changes};
}

function checklist(lines:string[]):TaskView|undefined{
  const items:Check[]=[];
  for(const line of lines){
    const match=line.match(/^[-*+]\s+\[([ xX])\]\s+(.+)/u);
    if(match)items.push({done:match[1]!==' ',name:plain(match[2])});
  }
  if(items.length)return {kind:'checks',items,source:'回复清单'};
}

function itinerary(lines:string[]):TaskView|undefined{
  const stops:Stop[]=[];
  for(const line of lines){
    const row=plain(line).match(/^(?:[-•]\s*)?(\d{1,2}[:：]\d{2})\s+([^，,。·｜|]{1,20})(?:\s*[，,。·｜|]\s*(.*))?$/u);
    if(row&&clockTime.test(row[1]))stops.push({time:row[1],name:row[2].trim(),detail:row[3]??''});
  }
  if(stops.length>=3)return {kind:'route',stops};
}

function reading(lines:string[],links:PreviewInput['links']){
  const sections:Section[]=[],paragraphs:string[]=[];
  for(const line of lines){
    if(!line||line.includes('|')||/^!\[/.test(line))continue;
    const heading=line.match(/^#{1,6}\s+(.+)/u);
    if(heading){sections.push({title:plain(heading[1])});continue}
    if(line.includes('](')&&!line.replace(/!?\[[^\]]*\]\([^)]+\)/gu,'').replace(/[·\s，,、。|—*+-]/gu,''))continue;
    if(/^[-*+]\s+\[[ xX]\]\s+/u.test(line)||/^\x60.+\x60$/u.test(line))continue;
    const p=plain(line).replace(/^(?:[-•+]\s+|\d+[.)、]\s*)/u,'').replace(/<?https?:\/\/\S+>?/giu,'').trim();
    if(p.length<4||/^[-=—]+$/u.test(p))continue;
    paragraphs.push(p);
  }
  const fact=paragraphs.find(s=>/^(?:一句话(?:结论|概括)?|结论|核心结论|摘要)[：:]\s*./u.test(s));
  const lead=(fact??paragraphs[0]??sections[0]?.title??'').split(/(?<=[。！？])\s*/u)[0];
  const sources=sourcesOf(lines.join('\n'),links);
  const titles=new Set(sources.map(s=>s.label));
  const evidence=paragraphs.filter(p=>!p.startsWith(lead)&&p.length>=8&&
    !/^(?:来源|参考|链接)[：:]/u.test(p)&&!titles.has(p));
  const view:TaskView|undefined=sources.length&&lead?{kind:'sources',sources,evidence:evidence.slice(0,3)}:
    sections.length>=2?{kind:'outline',sections}:undefined;
  return {lead,view};
}

/** Read-only, deterministic and bounded. The UI never asks an agent to
 * classify work, reads files here, or promotes a goal into a result. */
export function taskPreview({body,files,original,links}:PreviewInput,runId?:string):TaskPreview|undefined{
  // Oversized documents stay in the reader. A partial list, graph or count
  // cut off at a character budget would be misleading.
  if(body.length>80000)return;
  const {body:text,chart}=resultContent(body);
  const visible=withoutFileLists(text,files);
  const lines=readableLines(visible);
  const pictures=original!==undefined?[]:resultPictures(files,lines.join('\n'),runId);
  const {lead,view:article}=reading(lines,links);
  if(original!==undefined){
    const change=revision(lines,text,original);
    if(change)return {lead:'',view:change};
  }
  if(pictures.length)return {lead,view:{kind:'gallery',pictures}};
  if(chart&&chart.labels.length>=2&&chart.series.every(s=>s.values.every(n=>Math.abs(n)<=Number.MAX_SAFE_INTEGER)))return {lead,view:{kind:'chart',chart,unit:''}};
  const view=tableView(lines,lines.filter(l=>!l.includes('|')).map(plain).join('\n'))??
    (original===undefined?revision(lines,text):undefined)??checklist(lines)??itinerary(lines)??article;
  if(view)return {lead,view};
}

export function receiptPreview(receipt:NoteReceipt,body:string,files?:WorkDocument[],edited=false){
  if(receipt.silent||receipt.replyTurn?.discarded||receipt.itemId)return;
  const original=edited?receiptNarrative(receipt.entry?.record.text??receipt.text).body:undefined;
  const runId=receipt.replyTurn?.runId??receipt.entry?.runId;
  return taskPreview({body,files,original,links:edited?undefined:receipt.entry?.record.links},edited?undefined:runId);
}
