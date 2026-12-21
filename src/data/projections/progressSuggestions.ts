import type {AgendaEntry} from '../agendaSchedule';
import type {KnowledgeNote} from '../knowledgeNotes';
import {scheduleDate} from '../scheduleOccurrence';
import {dateInZone,timeInZone} from '../timeline';
import type {Snapshot} from '../types';
import type {WorkScope} from '../workNote';
import {progressByTask,taskForTodo} from './projectProgress';
import {previousWritingWeek} from './writingWeek';
import {progressOccurrences,type Occurrence} from './progressTargets';
import {inScope,pathFor,writingDirectory,type WorkDirectory,type WorkTarget} from './workWriting';
import {visibleWork} from './visibleWork';
import {continuationSignal,continuationSubject} from '../progressSemantics';
import {continuingProgress,type ContinuityClock} from './progressContinuity';

type Destination={task:WorkTarget;agenda?:never}|{agenda:AgendaEntry;task?:never};
export type ProgressChoice=Destination&{
  key:string;label:string;title:string;detail:string;last?:string;
  subject:string;history:string;
  recent?:{at:number;text:string;scope?:WorkScope};
  reason?:string;evidenceText?:string;
};

const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().trim();
// Dates, job titles and routine reporting language are not subject identities.
// Keep boundaries so that removing words cannot splice a new name together.
function topics(text:string){
  return normalize(text)
    .replace(/(?:上|本|下)?(?:周|星期|礼拜)[一二三四五六日天]|(?:今|明|后|昨)天|上午|下午|晚上|周末|老板|领导|客户|同事|对方|现场调研|到现场|开会|会议|项目|任务|进展|日程|待办|时间|安排|确认|通知|准备|最后|目前|已经|预计|需要|完成|提交|跟进|汇报|反馈|核对|复核|整理|联系|同步|但是|可以|我们|他们|一下|这个|那个/gu,' ')
    .replace(/[^\p{L}\p{N}]+/gu,' ');
}

const generic=/^(?:科技|有限|公司|集团|现场|效果|材料|方案|问题|设计|进度|计划|正常|明年|延期|其他|the|and|for|with|will|has|are|was)$/u;
function wordsOf(text:string){
  const distinct=new Set<string>();
  for(const word of topics(text.slice(0,2000)).match(/\p{Script=Han}{2,}|[a-z][a-z0-9]{2,}/gu)??[]){
    if(/^[a-z]/.test(word)){distinct.add(word);continue}
    const chars=Array.from(word);
    for(let i=1;i<chars.length;i++)distinct.add(chars[i-1]+chars[i]);
  }
  return [...distinct].filter(word=>!generic.test(word));
}

// Scan each title and history once. Index the first UTF-16 unit to avoid
// allocating a substring at every position in unrelated notes. Latin words
// must match a whole token, so "lab" cannot match "collaboration".
function matchWords(words:string[]){
  const wanted=new Set(words),starts=new Uint8Array(65536);
  const latin=/^[a-z]/;
  const hasLatin=words.some(word=>latin.test(word));
  for(const word of words)if(!latin.test(word))starts[word.charCodeAt(0)]=1;
  return (value:string)=>{
    const hits=new Set<string>();
    let score=0;
    for(let i=0;i+1<value.length;i++){
      if(!starts[value.charCodeAt(i)])continue;
      const second=i+(value.codePointAt(i)!>0xffff?2:1);
      const word=value.slice(i,second+(value.codePointAt(second)!>0xffff?2:1));
      if(wanted.has(word)&&!hits.has(word)){hits.add(word);score++}
    }
    if(hasLatin)for(const word of value.match(/[a-z][a-z0-9]{2,}/gu)??[]){
      if(wanted.has(word)&&!hits.has(word)){hits.add(word);score+=2}
    }
    return {hits,score};
  };
}

const excerpt=(points:{text:string}[])=>points.slice(-3).map(v=>v.text.slice(0,240)).join(' ');
function choice(target:Destination,detail:string,points:{text:string;at:string;nextStep?:string}[],alias='',scope?:WorkScope):ProgressChoice{
  const item=target.task??target.agenda;
  const point=points.at(-1);
  const label=target.task?pathFor(target.task):item.title+' · '+detail;
  // Pronoun-only follow-ups don't need a keyword index. Normalize at most
  // once per record and only if a named search actually reads the field.
  let subject:string|undefined,history:string|undefined;
  return {...target,key:item.key,label,title:item.title,detail,last:point?.text,
    recent:point&&{at:Date.parse(point.at),text:[point.text.slice(-240),point.nextStep].filter(Boolean).join('。'),scope:target.task?.owner??scope},
    get subject(){return subject??=topics(item.title+' '+alias)},
    get history(){return history??=topics(excerpt(points))}};
}

type Context={directory?:WorkDirectory;calendar?:Occurrence[];now?:number;zone?:string};
/** Same identities as the calendar and writing ledger. A mirrored appointment
 * contributes evidence to its task, never a second delivery destination. */
export function progressSuggestions(notes:KnowledgeNote[],projects:Snapshot[],context:Context={}){
  const {now=Date.now(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone}=context;
  const directory=context.directory??writingDirectory(projects.map(visibleWork),[]);
  const calendar=context.calendar??progressOccurrences(projects,notes,now,zone);
  const choices:ProgressChoice[]=[];
  const linked=new Map<string,AgendaEntry[]>();
  const {from,until}=previousWritingWeek(now,zone);
  const lastWeek=new Set<string>(),keywords=new Map<string,string>();
  const today=dateInZone(now,zone);
  const weekday='日一二三四五六';
  for(const {entry,task,slot} of calendar){
    const written=entry.progress?.filter(p=>!p.source)??[];
    if(written.some(p=>Date.parse(p.at)>=from&&Date.parse(p.at)<until))lastWeek.add(entry.key);
    if(written.length)keywords.set(entry.key,excerpt(written));
    if(entry.done)continue;
    if(task){
      const list=linked.get(task)??[];
      list.push(entry);linked.set(task,list);
      continue;
    }
    const date=scheduleDate(entry,zone);
    const day=date.slice(0,4)===today.slice(0,4)?Number(date.slice(5,7))+'月'+Number(date.slice(8))+'日':date;
    const clock=entry.dayEnd?'全天':timeInZone(entry.at,zone);
    const detail=day+' 周'+weekday[new Date(date).getUTCDay()]+' '+clock+
      (entry.source==='日程待办 · '+date?'':' · '+entry.source);
    choices.push(choice({agenda:entry},detail,written,'',slot.projectId?{project:slot.projectId,sub:slot.subprojectId}:undefined));
  }
  choices.sort((a,b)=>Math.abs(a.agenda!.at-now)-Math.abs(b.agenda!.at-now));
  const lookup=directory.tasks.length?taskForTodo(projects,undefined,notes):undefined;
  const histories=new Map(projects.map(p=>[p.project.id,progressByTask(p,{notes,lookup})]));
  for(const task of directory.tasks){
    const mirrors=linked.get(task.key)??[];
    // Workspaces may include Agent receipts in their visible history. Only
    // manually authored entries can be evidence for a new capture.
    const points=histories.get(task.owner.project)?.get(task.task)?.slice().reverse()??[];
    choices.push(choice({task:{...task,progress:points}},[task.project,task.group].filter(Boolean).join(' / '),points,mirrors.map(m=>m.title).join(' ')));
  }
  return {directory,choices,calendar,lastWeek,keywords};
}

// Only bounded excerpts of explicitly written progress participate. Neither
// the index nor its matches are model context, write commands or saved links.
export function relatedProgress(choices:ProgressChoice[],text:string,owner?:WorkScope,clock?:ContinuityClock){
  const signal=continuationSignal(text);
  const words=wordsOf(signal?continuationSubject(text,signal):text);
  if(!words.length)return signal?continuingProgress(choices,text,signal,owner,clock):[];
  const match=matchWords(words);
  const scores:{choice:ProgressChoice;score:number}[]=[];
  for(const choice of choices){
    if(choice.task?.done)continue;
    const title=match(choice.subject),history=match(choice.history);
    // Two independent overlaps, or a short name present in both sources.
    if(title.score+history.score<2)continue;
    const both=Array.from(title.hits).some(term=>history.hits.has(term));
    const score=title.score*3+Math.min(4,history.score)+Number(both)+Number(!!choice.task&&inScope(choice.task,owner));
    scores.push({choice,score});
  }
  return scores.sort((a,b)=>b.score-a.score).map(v=>v.choice);
}
