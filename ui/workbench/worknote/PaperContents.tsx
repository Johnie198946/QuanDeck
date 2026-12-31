import {useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {SailingToc} from '../../../src/components/ui/SailingToc';
import {I} from './common';
import type {Block} from './model';

type Props={headers:Block[];go:(id:string)=>void;title?:string};

// Photos, fonts and long paragraphs can change height. Read only the log n
// headings needed to locate the top band of the visible manuscript.
function currentSection(box:HTMLElement,headers:Block[],target?:string){
  const bounds=box.getBoundingClientRect();
  if(box.scrollTop>10&&box.scrollTop+box.clientHeight>=box.scrollHeight-3){
    // Several short final sections can share the same scroll limit. Honour
    // a deliberate jump until the reader scrolls away from that position.
    const heading=target&&document.getElementById('b'+target);
    const y=heading?heading.getBoundingClientRect().top:undefined;
    if(y!==undefined&&y>=bounds.top&&y<bounds.bottom)return target;
    return headers.at(-1)?.id;
  }
  let lo=0,hi=headers.length;
  while(lo<hi){
    const mid=Math.floor((lo+hi)/2);
    const heading=document.getElementById('b'+headers[mid].id);
    if(heading&&heading.getBoundingClientRect().top<bounds.top+110)lo=mid+1;
    else hi=mid;
  }
  return headers[lo-1]?.id;
}

export function PaperContents({headers,go,title}:Props){
  const rail=useRef<HTMLElement>(null);
  const target=useRef<string>(undefined);
  const [tracking,track]=useState<string>();
  const entries=useMemo(()=>{
    const first=headers.reduce((level,h)=>Math.min(level,h.level||2),6);
    const rows=headers.map(h=>({title:h.text||'未命名小节',level:(h.level||2)-first+Number(!!title)}));
    return title?[{title,level:0},...rows]:rows;
  },[headers,title]);
  const locate=useEffectEvent((box:HTMLElement,finished=false)=>{
    if(finished&&target.current){
      track(currentSection(box,headers,target.current));
      target.current=undefined;
    }else if(!finished&&!target.current)track(currentSection(box,headers));
  });
  // The compact chooser is mounted only on demand. Its starting selection
  // uses the same position as the side rail, and includes a way to the top.
  useLayoutEffect(()=>{
    if(!title)return;
    const box=document.querySelector<HTMLElement>('.qd-writing .paperArea .pageScroll');
    if(box)track(currentSection(box,headers));
  },[title,headers]);
  useEffect(()=>{
    const nav=rail.current,box=nav?.parentElement;
    if(!nav||!box)return;
    const update=()=>locate(box);
    const release=()=>{target.current=undefined};
    const end=()=>locate(box,true);
    box.addEventListener('scrollend',end);
    box.addEventListener('wheel',release,{passive:true});
    box.addEventListener('pointerdown',release);
    const resize=new ResizeObserver(([entry])=>{
      if(!entry.contentRect.width){box.removeEventListener('scroll',update);return}
      box.addEventListener('scroll',update,{passive:true});
      update();
    });
    resize.observe(nav);
    return ()=>{
      resize.disconnect();
      box.removeEventListener('scroll',update);
      box.removeEventListener('scrollend',end);
      box.removeEventListener('wheel',release);
      box.removeEventListener('pointerdown',release);
    };
  },[title]);
  const offset=Number(!!title);
  const active=Math.max(0,headers.findIndex(h=>h.id===tracking)+offset);
  const contents=<SailingToc entries={entries} active={active} choose={i=>{
    const id=headers[i-offset]?.id??'title';
    target.current=id;
    track(id);
    go(id);
  }}/>;
  if(title)return <div className="workContents">{contents}</div>;
  return <nav ref={rail} className="railToc" aria-label="小节导航">
    <button type="button" className="tocTop" onClick={()=>{target.current=undefined;go('title')}}>
      <I n="toc" size={16}/><span>文档目录</span>
    </button>
    {contents}
  </nav>;
}
