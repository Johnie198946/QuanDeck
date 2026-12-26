import {useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import type {useReadingDetail} from '../../../ui/workbench/ReadingDetailContext';
import {atlasNoteMap} from '../../data/maps/confirmedRoute';
import {commentMapRoutes} from '../../data/maps/documentMapRoutes';
import {isUnreadReceipt} from '../../data/noteReceipts';
import {locateRevisionQuote} from '../../data/noteRevision';
import {resolveNoteRange} from './noteSelectionRange';
import {noteCommentIcon} from './NoteCommentKind';
import {Icon} from '../ui/Icon';
import './note-comment-track.css';

type Reading=NonNullable<ReturnType<typeof useReadingDetail>>;
type Pin={id:string;ids:string[];x:number;y:number};
type Choice={ids:string[];source:HTMLElement};
const label={task:'任务',manual:'批注',question:'回答',idea:'想法'};

export function NoteCommentTrack({sheet,indexed,body,reading}:{
  sheet:RefObject<HTMLElement|null>;indexed:boolean;body:string;reading:Reading;
}){
  const {work,setCommentRoutes}=reading;
  const {index,note}=work;
  const active=work.active?work.turn:undefined;
  const activeId=active?.id;
  const markers=useMemo(()=>index.threads.map(t=>active&&t===work.thread?active:t.latest),[index,active,work.thread]);
  const [pins,setPins]=useState<Pin[]>([]);
  const [choice,choose]=useState<Choice>();
  const ranges=useRef(new Map<string,Range>());
  const buttonRefs=useRef(new Map<string,HTMLButtonElement>());
  function open(id:string,source:HTMLElement){
    choose(undefined);
    const item=index.byId.get(id);
    if(!item)return;
    if(work.active&&work.thread===item&&active?.id===id)work.collapse();
    else reading.open({kind:'work',id},source);
  }
  function activate(id:string,el:HTMLElement){
    const pin=pins.find(p=>p.ids.includes(id));
    const source=pin&&buttonRefs.current.get(pin.ids[0])||el;
    if(pin&&pin.ids.length>1)choose(choice?.source===source?undefined:{source,ids:pin.ids});
    else open(index.byId.get(id)?.latest.id??id,source);
  }
  const selectRef=useRef(activate);
  useLayoutEffect(()=>{selectRef.current=activate;});
  useEffect(()=>{
    if(!indexed || !markers.some(item=>item.adopted || item.selection)){
      ranges.current.clear();
      setPins(previous=>previous.length?[]:previous);
      return;
    }
    const root=sheet.current,editor=root?.querySelector<HTMLElement>('.qd-writer-content'),seed=root?.querySelector<HTMLElement>('[data-note-source]');
    if(!root || !editor || !seed)return;
    let frame=0,dirty=true;
    const paints=['qn-comment-range','qn-task-range','qn-comment-active','qn-task-active'];
    const inline=new Map<string,Range>();
    function measure(){
      if(!editor || !root || !seed || !root.offsetWidth)return;
      if(dirty){
        dirty=false;
        ranges.current.clear();
        inline.clear();
        const colors:Range[][]=paints.map(()=>[]);
        for(const item of markers){
          const selection=item.adopted ?? item.selection;
          if(!selection||locateRevisionQuote(body,selection)===undefined)continue;
          const range=resolveNoteRange(editor,seed,body,selection);
          if(!range)continue;
          ranges.current.set(item.id,range);
          if(item.adopted||item.answer?.insertedIntoBodyAt||selection.quote.includes('\n')||selection.quote.length>72)continue;
          inline.set(item.id,range);
          const paint=(item.id===activeId ? 2 : 0)+(item.receipt ? 1 : 0);
          colors[paint].push(range);
        }
        if(typeof Highlight==='function')colors.forEach((list,i)=>{
          const h=new Highlight(...list);h.priority=5+i;CSS.highlights.set(paints[i],h);
        });
      }
      const bounds=root.getBoundingClientRect(), ed=editor.getBoundingClientRect();
      const scale=bounds.width/root.offsetWidth || 1, points:Pin[]=[];
      // Align the right edge so a multi-turn count cannot clip the check mark.
      const rail=Math.min(ed.right+28,bounds.right-6,(root.closest('.qr-reading-main')?.getBoundingClientRect().right ?? Infinity)-6);
      for(const [id,range] of ranges.current){
        const rect=Array.from(range.getClientRects()).find(r=>r.width && r.height);
        if(!rect)continue;
        const y=Math.round(((rect.top+rect.bottom)/2-bounds.top)/scale);
        const next=points.find(p=>Math.abs(p.y-y)<19);
        if(next){next.ids.push(id);if(id===activeId)next.id=id;}
        else points.push({id,ids:[id],y,x:Math.round((rail-bounds.left)/scale)});
      }
      setPins(prev=>prev.length===points.length && prev.every((p,i)=>{
        const point=points[i];
        return p.id===point.id && p.x===point.x && p.y===point.y &&
          p.ids.length===point.ids.length && p.ids.every((id,j)=>id===point.ids[j]);
      }) ? prev : points);
    }
    const queue=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure();});};
    const resize=new ResizeObserver(queue);resize.observe(editor);resize.observe(root);
    const mutation=new MutationObserver(()=>{dirty=true;queue();});
    mutation.observe(editor,{childList:true,characterData:true,subtree:true});
    mutation.observe(seed,{childList:true,characterData:true,subtree:true});
    const select=(e:MouseEvent)=>{
      if(e.button || !window.getSelection()?.isCollapsed || (e.target as Element)?.closest('a,button,input,[contenteditable=false]'))return;
      for(const [id,range] of inline){
        if([...range.getClientRects()].some(r=>e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom)){
          selectRef.current(id,editor);break;
        }
      }
    };
    editor.addEventListener('click',select);
    editor.addEventListener('scroll',queue,true);
    measure();
    return ()=>{resize.disconnect();mutation.disconnect();cancelAnimationFrame(frame);
      editor.removeEventListener('click',select);editor.removeEventListener('scroll',queue,true);
      paints.forEach(name=>globalThis.CSS?.highlights?.delete(name));};
  },[sheet,body,indexed,markers,activeId]);


  useLayoutEffect(()=>{
    if(!work.active)return;
    const authored=(active?.receipt?.travelCards??active?.answer?.travelCards)?.flatMap(card=>
      card.kind==='route'&&card.provider!=='amap'?[{title:card.title,route:atlasNoteMap(card)}]:[]);
    setCommentRoutes(authored?.length?authored:active?commentMapRoutes(active.text,body,active.selection):[]);
  },[active,work.active,body,setCommentRoutes]);
  const unread=(id:string)=>{
    const receipt=index.byId.get(id)?.latest.receipt;
    return !!receipt&&isUnreadReceipt(receipt,note.readReceiptIds);
  };
  return <div className="qn-comment-pins" aria-label="原文关联">
    {pins.map(pin=>{
      const current=!!activeId&&pin.ids.includes(activeId);
      const id=current?activeId:pin.ids.find(unread)??pin.id;
      const thread=index.byId.get(id);
      if(!thread)return null;
      const kind=thread.kind,multiple=pin.ids.length>1;
      const title=multiple?'查看这段的 '+pin.ids.length+' 项记录':'查看'+label[kind]+' · '+thread.title;
      return <button type="button" key={index.byId.get(pin.ids[0])?.key??pin.ids[0]} className="qn-comment-pin" data-comment-id={id}
        ref={node=>{if(node)buttonRefs.current.set(pin.ids[0],node);else buttonRefs.current.delete(pin.ids[0]);}}
        data-new={pin.ids.some(unread)} data-comment-kind={kind} data-selected={current}
        data-result-kind={kind==='task'?'task':kind==='manual'?undefined:'answer'}
        title={title} aria-label={title} aria-haspopup={multiple?'menu':undefined}
        aria-expanded={multiple?choice?.ids===pin.ids:current} aria-controls={work.panelId}
        style={{left:pin.x,top:pin.y}} onClick={e=>activate(id,e.currentTarget)}>
        <Icon name={noteCommentIcon(kind==='manual'?undefined:kind)} size={13}/>
        {multiple&&<small>{pin.ids.length}</small>}
      </button>;
    })}
    {choice&&<PassageChoices choice={choice} reading={reading} dismiss={()=>choose(undefined)} open={open}/>}
  </div>;
}

function PassageChoices({choice,reading,dismiss,open}:{
  choice:Choice;reading:Reading;dismiss:()=>void;open:(id:string,source:HTMLElement)=>void
}){
  const menu=useRef<HTMLDivElement>(null);
  const {ids,source}=choice;
  const {work}=reading;
  useLayoutEffect(()=>{
    const el=menu.current;
    if(!el||!source.isConnected){dismiss();return;}
    function position(){
      if(!el)return;
      const anchor=source.getBoundingClientRect();
      el.style.left=Math.max(8,Math.min(anchor.right-el.offsetWidth,innerWidth-el.offsetWidth-8))+'px';
      el.style.top=Math.max(8,Math.min(anchor.bottom+6,innerHeight-el.offsetHeight-8))+'px';
    }
    function outside(e:Event){
      if(!el?.contains(e.target as Node)&&!source.contains(e.target as Node))dismiss();
    }
    position();
    el.querySelector('button')?.focus({preventScroll:true});
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('scroll',position,true);
    window.addEventListener('resize',position);
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('scroll',position,true);
      window.removeEventListener('resize',position);
    };
  },[source]);
  return createPortal(<div ref={menu} className="qn-work-choices" role="menu" aria-label="这段原文的记录"
    onBlur={e=>{if(e.relatedTarget&&e.relatedTarget!==source&&!e.currentTarget.contains(e.relatedTarget as Node))dismiss();}}
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();dismiss();source.focus({preventScroll:true});return;}
      const buttons=[...e.currentTarget.querySelectorAll('button')];
      const current=buttons.indexOf(document.activeElement as HTMLButtonElement);
      if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        e.preventDefault();
        buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(current+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();
      }
    }}>
    {ids.map(id=>{
      const item=work.index.byId.get(id);
      if(!item)return null;
      return <button type="button" role="menuitem" key={id} onClick={()=>open(item.latest.id,source)}>
        <Icon name={noteCommentIcon(item.kind==='manual'?undefined:item.kind)} size={15}/>
        <span>{item.title}</span>{item===work.thread&&<Icon name="check" size={15}/>}
      </button>;
    })}
  </div>,document.body);
}
