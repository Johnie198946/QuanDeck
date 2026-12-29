import {memo, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {NoteOption,useNoteTrigger} from './NoteOptions';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {SailingToc,type ContentsEntry} from '../../src/components/ui/SailingToc';
import {readingIndex} from '../../src/components/ui/sailingPath';
import {useReducedEffects} from '../../src/components/ui/useReducedEffects';
import type {TripPlan} from '../../src/data/tripPlan';
import {dayHeading,daySubject,travelDay} from '../../src/data/travelStudio';
import './document-contents.css';

type Section = ContentsEntry & {node:HTMLElement; day?:number};
const text = (node:Element|null) => node?.textContent?.replace(/\s+/g,' ').trim() || '';

// Only index authored prose and actual itinerary sections. A source card,
// progress preview, map popup or code sample must never create a chapter.
function sectionsFor(article:HTMLElement,plan?:TripPlan):Section[] {
  const prose=article.matches('.qd-writer-content')?article:article.querySelector<HTMLElement>(':scope > .qd-result-prose');
  if (prose && (!plan||!article.querySelector(':scope > :is(.qds-chapter,.qds-guide-day)'))) {
    let nodes=Array.from(prose.querySelectorAll<HTMLElement>(':scope > :is(h1,h2,h3,h4,h5,h6)')).filter(n=>text(n));
    if (nodes[0]?.tagName==='H1'&&text(nodes[0])===text(article.querySelector('.qds-paper-head h1'))) nodes=nodes.slice(1);
    if (nodes.length>=2) {
      const highest=Math.min(...nodes.map(n=>Number(n.tagName[1])));
      return nodes.map(node=>({node, title:text(node), level:Number(node.tagName[1])-highest}));
    }
    const paragraphs=Array.from(prose.querySelectorAll<HTMLElement>(':scope > p, :scope > div[data-note-line]:not([contenteditable=false],[data-note-result-tray])')).filter(p=>text(p));
    const labeled=paragraphs.filter(p=>p.firstElementChild?.tagName==='STRONG');
    if (labeled.length>=2) return labeled.map(node=>({node,title:text(node.firstElementChild),level:0}));
    if (paragraphs.length<3) return [];
    return paragraphs.map(node=>{
      const words=Array.from(text(node));
      return {node,title:words.slice(0,28).join('')+(words.length>28?'…':''),level:0};
    });
  }
  if (!plan) return [];
  const chapters=Array.from(article.querySelectorAll<HTMLElement>(':scope > :is(.qds-chapter,.qds-guide-day)'));
  const result:Section[]=[];
  for (const [day,node] of chapters.entries()) {
    const d=plan.days[day];
    if(!d) continue;
    const date=dayHeading({...d,title:''},day,plan.schedule?.startDate);
    const name=text(node.querySelector('.qds-paper-input'))||daySubject(d.title,travelDay(plan.schedule?.startDate,day));
    result.push({node,day,caption:name?date:undefined,title:name||date,level:0});
  }
  const check=article.querySelector<HTMLElement>(':scope > .qds-checks');
  if (check) result.push({node:check,title:text(check.querySelector('h2')),level:0});
  if(prose){
    for(const node of prose.querySelectorAll<HTMLElement>(':scope > :is(h1,h2,h3,h4,h5,h6)')){
      if(text(node))result.push({node,title:text(node),level:Number(node.tagName[1])-1});
    }
  }
  return result;
}

const findArticle = (box:HTMLElement) => box.querySelector<HTMLElement>(':scope > .qds-doc, :scope > .qd-note-edit .qd-writer-content');
const clearance = (article:HTMLElement) => (article.querySelector<HTMLElement>('.qds-shelf')?.offsetHeight || 0)+18;
const offset = (node:HTMLElement,box:HTMLElement) =>
  node.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop;

type ContentsProps = {
  reader:RefObject<HTMLDivElement|null>;
  writer?:'split'|'focus';
  indexed?:boolean;
  plan?:TripPlan;
  visitDay?:(day:number)=>void;
};
export const DocumentContents=memo(function DocumentContents({reader,writer,indexed=true,plan,visitDay}:ContentsProps) {
  const [sections,setSections]=useState<Section[]>([]);
  const [spacious,setSpacious]=useState(false);
  const wide=spacious&&writer!=='split';
  const [pinned,pin]=useState(true);
  const [popup,show]=useState(false);
  const [active,mark]=useState(0);
  const panel=useRef<HTMLElement>(null);
  const trigger=useNoteTrigger();
  const jump=useRef(0);
  const intended=useRef<Section|null>(null);
  const reduced=useReducedEffects();
  const id=useId();
  const expanded=wide?pinned:popup;
  const available=sections.length>=2;

  useEffect(()=>{
    const box=reader.current;
    const parent=box?.parentElement;
    if(!box||!parent)return;
    const measure=()=>{
      setSpacious(parent.clientWidth>=(plan?1216:850));
      if(!parent.clientWidth)show(false);
    };
    measure();
    const watch=new ResizeObserver(measure);
    watch.observe(parent);
    return ()=>{watch.disconnect();cancelAnimationFrame(jump.current)};
  },[reader,plan]);

  useLayoutEffect(()=>{show(false)},[wide,available]);

  useEffect(()=>{
    const container=reader.current;
    // The writer already refreshes its source index on pause or selection.
    // Reuse that boundary instead of scanning every paragraph on each input.
    if(!container||!indexed)return;
    let frame=0;
    const read=()=>{
      frame=0;
      const article=findArticle(container);
      const list=article?sectionsFor(article,plan):[];
      setSections(old=>old.length===list.length && old.every(({node,title,level,caption},i)=>
        node===list[i].node && title===list[i].title && level===list[i].level && caption===list[i].caption)?old:list);
    };
    read();
    const watch=new MutationObserver(changes=>{
      if(frame || !changes.some(change=>{
        const node=change.target instanceof Element?change.target:change.target.parentElement;
        return node===container||node?.matches('.qds-doc')||node?.closest('.qd-result-prose,.qds-paper-head,.qds-section-head')||
          (node?.closest('.qd-writer-content')&&!node.closest('[contenteditable=false],[data-note-result-tray]'));
      }))return;
      frame=requestAnimationFrame(read);
    });
    watch.observe(container,{childList:true,subtree:true,characterData:true});
    return ()=>{watch.disconnect();cancelAnimationFrame(frame)};
  },[reader,plan,indexed]);

  useLayoutEffect(()=>{
    const box=reader.current, article=box&&findArticle(box);
    if(!box||!article||!sections.length)return;
    let offsets:number[]=[], width=0;
    let anchor:{index:number;gap:number}|undefined;
    const update=()=>{
      if (!box.clientWidth) return;
      const index=readingIndex(offsets,box.scrollTop,box.scrollHeight-box.clientHeight);
      const gap=box.scrollTop-offsets[index];
      // A width change can wrap multiple paragraphs above a just-visited
      // heading. Keep its top clear of the sticky toolbar, without displacing
      // a reader who has already scrolled into the middle of a paragraph.
      anchor=Math.abs(gap)<=2 ? {index,gap} : undefined;
      if (!intended.current) mark(index);
    };
    const measure=()=>{
      if(!box.clientWidth)return;
      const top=box.getBoundingClientRect().top+clearance(article)-box.scrollTop;
      offsets=sections.map(s=>s.node.getBoundingClientRect().top-top);
      if (anchor&&width!==box.clientWidth&&width&&!box.contains(document.activeElement)) {
        box.scrollTop=offsets[anchor.index]+anchor.gap;
      }
      width=box.clientWidth;
      update();
    };
    const manual=()=>{intended.current=null};
    const finished=()=>{intended.current=null};
    measure();
    const resize=new ResizeObserver(measure);
    resize.observe(box);
    resize.observe(article);
    const events=new AbortController();
    const options={passive:true,signal:events.signal};
    box.addEventListener('scroll',update,options);
    box.addEventListener('scrollend',finished,options);
    for(const type of ['wheel','touchstart','keydown','pointerdown'])box.addEventListener(type,manual,options);
    return ()=>{events.abort();resize.disconnect();manual()};
  },[reader,sections]);

  useEffect(()=>{
    if(wide||!popup||!available)return;
    const events=new AbortController();
    const outside=(event:Event)=>{
      const target=event.target as Node;
      if (!panel.current?.contains(target)&&!trigger.current?.contains(target))show(false);
    };
    const options={signal:events.signal,capture:true};
    document.addEventListener('pointerdown',outside,options);
    document.addEventListener('focusin',outside,options);
    document.addEventListener('keydown',event=>{
      if(event.key!=='Escape')return;
      event.preventDefault();
      event.stopPropagation();
      show(false);
      trigger.current?.focus({preventScroll:true});
    },options);
    panel.current?.querySelector<HTMLElement>('[aria-current]')?.focus({preventScroll:true});
    return ()=>events.abort();
  },[popup,wide,available]);

  const parent=reader.current?.parentElement;
  if (!parent || !available)return null;

  function choose(index:number) {
    const entry=sections[index];
    if(entry?.day!==undefined)visitDay?.(entry.day);
    if (!wide) {
      show(false);
      trigger.current?.focus({preventScroll:true});
    }
    mark(Math.max(index,0));
    cancelAnimationFrame(jump.current);
    // Allow a folded day to open and the sticky toolbar to settle first.
    jump.current=requestAnimationFrame(()=>{
      const box=reader.current,article=box&&findArticle(box);
      if(!box||!article||entry&&!box.contains(entry.node))return;
      const top=entry?offset(entry.node,box)-clearance(article):0;
      intended.current=entry||null;
      box.scrollTo({top:Math.max(0,top),behavior:reduced?'instant':'smooth'});
    });
  }
  return <>
    <NoteOption className="qds-contents-button" trigger={trigger}
      onMouseDown={event=>{if((document.activeElement as HTMLElement)?.isContentEditable)event.preventDefault()}}
      onSelectTool={()=>wide?pin(!pinned):show(!popup)} aria-label="文档目录" aria-expanded={expanded}
      title={expanded?'收起目录':'展开目录'} aria-controls={expanded?id:undefined}>
      <Icon name="list-bullets" size={16}/><span>目录</span>
    </NoteOption>
    {expanded&&createPortal(<nav aria-label="文档目录" id={id} ref={panel} className="qds-contents" data-floating={!wide||undefined}>
      <header><strong>目录</strong>
        <button type="button" title="回到开头" aria-label="回到开头" onClick={()=>choose(-1)}><Icon name="arrow-right" size={15}/></button>
        <button type="button" title="收起目录" aria-label="收起目录" onClick={()=>{
          if(wide)pin(false);else show(false);
          trigger.current?.focus({preventScroll:true});
        }}><Icon name="close" size={15}/></button>
      </header>
      <SailingToc entries={sections} active={Math.min(active,sections.length-1)} choose={choose}/>
    </nav>,parent)}
  </>;
});
