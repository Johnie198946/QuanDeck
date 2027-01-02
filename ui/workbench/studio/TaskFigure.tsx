import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import type {TaskPreview,TaskView} from '../../../src/data/projections/taskPreview';
import {useFigureValue,type FigureMemory} from './useFigureValue';
import {OutcomeSwitch} from '../OutcomeSwitch';
import {Gallery,Headline,Pager,Seating,Trend,type Visual} from './TaskPreviewGraphics';
import './task-figure.css';

export function figureLabel(v:TaskView):{name:string;icon:IconName;tag:string;action:string}{
  switch(v.kind){
    case 'seats':return {name:'场地对比',icon:'table',tag:v.people+' 人',action:'试排座位'};
    case 'compare':return {name:'逐项对比',icon:'table',tag:v.items.length+' 项',action:'查看对比'};
    case 'checks':return {name:v.source,icon:'check-square',tag:v.items.filter(i=>i.done).length+' / '+v.items.length,action:'查看清单'};
    case 'route':return {name:'行程顺序',icon:'map',tag:v.stops.length+' 站',action:'逐站查看'};
    case 'chart':return {name:'数据分析',icon:'chart',tag:v.chart.labels.length+' 组',action:'查看数据'};
    case 'edits':return {name:'文字对照',icon:'pencil',tag:v.changes.length+' 处',action:'核对改动'};
    case 'gallery':return {name:'图片',icon:'picture',tag:v.pictures.length+' 张',action:'放大查看'};
    case 'sources':return {name:'资料摘录',icon:'link',tag:v.sources.length+' 条',action:'查看依据'};
    case 'outline':return {name:'内容提要',icon:'document',tag:v.sections.length+' 节',action:'阅读全文'};
  }
}

function Compare({view:{items,left,right},full,memory}:Visual<'compare'>){
  const [at,pick]=useFigureValue(memory,'item',0);
  const index=Math.min(at,items.length-1);
  const item=items[index];
  return <>
    <div className="qtf-measure">
      {full&&items.length>1&&items.every(r=>r.name)?
        <select className="qtf-pick" value={index} onChange={e=>pick(Number(e.currentTarget.value))} aria-label="选择对比项">
          {items.map((r,i)=><option value={i} key={i}>{r.name}</option>)}
        </select>:<Headline>{item.name||<>{left} <em>对比</em> {right}</>}</Headline>}
      {full&&<Pager count={items.length} index={index} select={pick} unit="项"/>}
    </div>
    <div className="qtf-pair" key={index}>
      <div><small>{left}</small><span>{item.left}</span></div><Icon name="arrow-right" size={16}/>
      <div><small>{right}</small><span>{item.right}</span></div>
    </div>
    {item.note&&<div className="qtf-caption">{item.note}</div>}
  </>;
}

function Reminder({memory,items}:{memory:FigureMemory;items:string[]}){
  const field=useRef<HTMLTextAreaElement>(null);
  const [text,update]=useFigureValue(memory,'reminder',undefined);
  return <details className="qtf-reminder" onToggle={e=>{
    if(!e.currentTarget.open)return;
    field.current?.focus();
    field.current?.select();
  }}>
    <summary><Icon name="pencil" size={14}/>{text?'查看提醒草稿':'起草提醒'}</summary>
    <textarea rows={3} aria-label="提醒草稿" ref={field}
      value={text??('请帮忙确认以下事项的进展。\n'+items.map(name=>'· '+name).join('\n'))}
      onChange={e=>update(e.target.value)}/>
    <small>仅在本次阅读中保留，关闭后清空。不会发送。</small>
  </details>;
}

function Checks({view:{items},lead,full,memory}:Visual<'checks'>){
  const pending=items.filter(i=>!i.done),n=pending.length;
  const [all,toggle]=useFigureValue(memory,'all',false);
  const shown=n&&!all?pending:items;
  return <>
    <Headline>{lead||(!n?'清单已全部完成':<>还有 <em>{n} 项</em>待办</>)}</Headline>
    <div className="qtf-progress" data-ratio={items.length>24||undefined} role="img" aria-label={'清单已完成 '+(items.length-n)+' 项，共 '+items.length+' 项'}>
      {items.length<=24?items.map((item,i)=><i key={i} style={{'--n':i} as CSSProperties} data-done={item.done||undefined}/>)
        :<i data-done style={{maxWidth:(items.length-n)/items.length*100+'%'}}/>}
    </div>
    <ul className="qtf-checks">{(full?shown:shown.slice(0,3)).map(({name,done,detail},i)=><li key={i} data-done={done||undefined}>
      <Icon name={done?'check-circle':'clock'} size={14}/><span>{name}</span>{detail&&<small>{detail}</small>}
    </li>)}</ul>
    {full&&n>0&&memory&&<Reminder memory={memory} items={pending.map(item=>item.name)}/>}
    {full&&n>0&&n<items.length&&<button type="button" className="qtf-minor" onClick={()=>toggle(!all)}>
      {all?'只看未完成':'查看全部 '+items.length+' 项'}<Icon name={all?'chevron-down':'chevron-right'} size={13}/>
    </button>}
  </>;
}

function Route({view:{stops},lead,full,memory}:Visual<'route'>){
  const [at,pick]=useFigureValue(memory,'item',0);
  const active=Math.min(at,stops.length-1);
  const start=full?Math.max(0,Math.min(active-1,stops.length-4)):0;
  const part=stops.slice(start,start+4);
  const w=part.length*100;
  const path=part.slice(1).map((_,i)=>'q50 '+(i%2?36:-36)+' 100 0').join(' ');
  const buttons=part.map((s,i)=>{
    const copy=<><b>{s.name}</b><time>{s.time}</time></>;
    return full?<button type="button" aria-pressed={active===i+start} key={i+start} onClick={()=>pick(i+start)}>{copy}</button>:
      <span key={i}>{copy}</span>;
  });
  return <>
    <Headline>{lead||<>{stops[0].name} 到 <em>{stops.at(-1)!.name}</em></>}</Headline>
    <div className="qtf-route">
      <svg className={part.length===2?'qtf-short':undefined} viewBox={'0 0 '+w+' 91'} aria-hidden="true">
        <path d={'M50 66 '+path} stroke="var(--qd-blue-mist)" fill="none" strokeWidth="5"/>
        <path className="qtf-road" pathLength={1} d={'M50 66 '+path} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/>
        {part.map((_,i)=><g key={i} transform={'translate('+(i*100+50)+' 66)'} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
          <g fill="var(--qr-selected)" strokeLinecap="round">
            {i+start===0?<path d="M-24 -23H24M-16 -23V-33A16 16 0 0 1 16 -33V-23H9V-33A9 9 0 0 0 -9 -33V-23ZM0 -49V-62L14 -58L0 -54"/>:
              i+start===stops.length-1?<path d="M-22 -23H22M-15 -23V-41H15V-23ZM-22 -41L0 -57L22 -41ZM0 -23V-34H7V-23M-9 -35H-5V-31H-9Z"/>:
              <path d="M-18 -29H18M-10 -29V-46M-16 -46a6 10 0 1 0 12 0a6 10 0 1 0 -12 0M8 -29V-39M2 -42a6 6 0 1 0 12 0a6 6 0 1 0 -12 0"/>}
          </g>
          <circle r="12" fill="var(--qr-selected)" stroke="none"/>
          <circle r="5.8" fill={full&&active===i+start?'currentColor':'var(--qr-surface)'} strokeWidth="3"/>
        </g>)}
      </svg>
      <div>{buttons}</div>
    </div>
    {full&&<div className="qtf-measure">
      <span key={active} className="qtf-stop">{stops[active].detail||stops[active].name}</span>
      <Pager count={stops.length} index={active} select={pick} unit="站"/>
    </div>}
    {!full&&stops.length>part.length&&<div className="qtf-caption">前 {part.length} 站，共 {stops.length} 站</div>}
  </>;
}

const versions=[{id:'diff',label:'对照'},{id:'before',label:'原稿'},{id:'after',label:'新稿'}] as const;

function Changes({view:{before,after,changes},lead,full,memory}:Visual<'edits'>){
  const [version,pick]=useFigureValue(memory,'version','diff');
  let pos=full?0:Math.max(0,changes[0].offset-16);
  const offset=pos;
  const pieces:ReactNode[]=[];
  for(const change of changes){
    pieces.push(after.slice(pos,change.offset));
    if(change.before)pieces.push(<del key={'minus'+pos}>{change.before}</del>);
    if(change.after)pieces.push(<ins key={'plus'+pos}>{change.after}</ins>);
    pos=change.offset+change.after.length;
  }
  pieces.push(after.slice(pos));
  return <>
    <Headline>{lead&&!/^(原文|原稿|上一稿|修改前)[：:]/u.test(lead)?lead:<>文字有 <em>{changes.length} 处</em>调整</>}</Headline>
    <div className="qtf-diff" key={version}>{offset?'…':''}{version==='before'?before:version==='after'?after:pieces}</div>
    {full&&<OutcomeSwitch label="查看版本" options={versions} value={version} onChange={pick}/>}
  </>;
}

function TextGuide({preview,full}:{preview:TaskPreview;full:boolean}){
  const {view,lead}=preview;
  if(view.kind==='sources')return <>
    <Headline>{lead}</Headline>
    <div className="qtf-excerpts">{view.evidence.slice(0,full?3:2).map((s,i)=><div key={i}>{s}</div>)}</div>
    <div className="qtf-sources">{(full?view.sources:view.sources.slice(0,2)).map(({host,label,url})=>
      <span key={url}><Icon name="link" size={14}/>{full?
        <a href={url} target="_blank" rel="noopener noreferrer" aria-description={host+' · 打开原网页'}>{label}</a>:
        <b>{label}</b>}{label!==host&&<small>{host}</small>}</span>)}</div>
  </>;
  if(view.kind!=='outline')return null;
  return <>
    <Headline>{lead||view.sections[0].title}</Headline>
    <div className="qtf-outline">{view.sections.slice(0,3).map((s,i)=>
      <div key={i}><small>{String(i+1).padStart(2,'0')}</small><span>{s.title}</span></div>)}</div>
  </>;
}

// Map the rail to rendered headings, including repeated titles. Never reserve
// a second block of space above a long document for its table of contents.
function ChapterRail({content}:{content:React.RefObject<HTMLDivElement|null>}){
  const headings=useRef<HTMLElement[]>([]);
  const [titles,setTitles]=useState<string[]>([]);
  const [current,mark]=useState(0);
  const [hover,peek]=useState<number>();
  useEffect(()=>{
    const node=content.current,pane=node?.closest('.qn-reply-body');
    if(!node||!pane)return;
    const track=()=>{
      const edge=pane.getBoundingClientRect().top+32;
      const next=headings.current.findIndex(h=>h.getBoundingClientRect().top>edge);
      mark(Math.max(0,(next<0?headings.current.length:next)-1));
    };
    const refresh=()=>{
      const list=Array.from(node.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))
        .filter(h=>h.getClientRects().length&&h.textContent?.trim());
      headings.current=list;
      setTitles(list.map(h=>h.textContent!.trim()));
      track();
    };
    const changes=new MutationObserver(refresh);
    changes.observe(node,{childList:true,subtree:true});
    pane.addEventListener('scroll',track,{passive:true});
    refresh();
    return ()=>{changes.disconnect();pane.removeEventListener('scroll',track)};
  },[content]);
  if(titles.length<2)return null;
  const step=hover??current;
  return <div className="qtf-rail">
    <div style={{height:Math.min(265,Math.max(64,titles.length*14))}}>
      {Array.from({length:Math.min(26,titles.length)},(_,i)=>
        <i key={i} data-here={Math.round(step*(Math.min(26,titles.length)-1)/(titles.length-1))===i||undefined}/>)}
      <input type="range" aria-label="跳转章节" aria-orientation="vertical" min={0} max={titles.length-1} value={current}
        aria-valuetext={titles[current]} onPointerLeave={()=>peek(undefined)}
        onPointerMove={e=>{
          const b=e.currentTarget.getBoundingClientRect();
          peek(Math.max(0,Math.min(titles.length-1,Math.round((e.clientY-b.top)/b.height*(titles.length-1)))));
        }}
        onChange={e=>{
          const index=e.currentTarget.valueAsNumber;
          headings.current[index]?.scrollIntoView({block:'start',behavior:'instant'});
          mark(index);
        }}/>
      <span style={{top:100*step/(titles.length-1)+'%'}}>{step+1}　{titles[step]}</span>
    </div>
  </div>;
}

// This companion stays outside the editable, selectable receipt. It never
// replaces the source nodes used by quotes, feedback or revision anchors.
export function TaskFigure({preview,content,source,swap,memory}:{
  preview:TaskPreview;content?:React.RefObject<HTMLDivElement|null>;source?:boolean;swap?:()=>void;memory?:FigureMemory;
}){
  const {lead,view}=preview,full=!!content;
  if(content&&view.kind==='outline')return <ChapterRail content={content}/>;
  const props={lead,full,memory};
  return <div className="qtf" data-kind={view.kind} data-full={full||undefined} data-source={source||undefined}>
    {full&&<div className="qtf-kicker">{source?'回复原文':figureLabel(view).name}
      <button type="button" className="qtf-minor" onClick={swap}>
        {source?'返回图解':'查看原文'}<Icon name={source?'chevron-left':'chevron-right'} size={13}/>
      </button>
    </div>}
    {view.kind==='compare'?<Compare view={view} {...props}/>:view.kind==='route'?<Route view={view} {...props}/>:
      view.kind==='seats'?<Seating view={view} {...props}/>:view.kind==='chart'?<Trend view={view} {...props}/>:
      view.kind==='checks'?<Checks view={view} {...props}/>:view.kind==='edits'?<Changes view={view} {...props}/>:
      view.kind==='gallery'?<Gallery view={view} {...props}/>:<TextGuide preview={preview} full={full}/>}
  </div>;
}
