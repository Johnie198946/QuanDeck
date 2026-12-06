import { useContext, useLayoutEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import { NoteTimetable } from '../discussion/NoteTimetable';
import { parseItinerary } from '../../../ui/workbench/readingPlace';
import { SplitRouteContext } from '../../../ui/workbench/map/SplitRouteContext';
import { mapForLocation } from '../../../ui/workbench/map/documentMapRoutes';
import { NoteAnswerFigure } from './NoteAnswerBody';

export function isAnswerFigure(classes: unknown) {
  return Array.isArray(classes) && classes.some(value =>
    ['language-quandeck-chart','language-quandeck-flow','language-quandeck-route','language-quandeck-route-map'].includes(String(value)));
}

type FigureSlot = { host: HTMLElement; markdown: string; key: number };

// React attaches interactive graphics to the cloned editor surface. The saved
// Markdown and editor selection index always refer to the original fence.
export function NoteWriterFigures({content}: {content:RefObject<HTMLElement|null>}) {
  const split=useContext(SplitRouteContext);
  const [slots,setSlots]=useState<FigureSlot[]>([]);
  useLayoutEffect(()=>{
    const editor=content.current;
    if (!editor) return;
    let last:FigureSlot[]=[];
    let nextKey=0;
    function sync() {
      const next=Array.from(editor!.querySelectorAll<HTMLElement>('[data-note-figure],[data-note-timetable]'), host=>{
        const markdown=host.dataset.noteFigure ?? host.dataset.noteTimetable!;
        return last.find(slot=>slot.host===host && slot.markdown===markdown) ?? {host,markdown,key:++nextKey};
      });
      if(next.length===last.length && next.every((slot,i)=>slot===last[i])) return;
      last=next;
      setSlots(next);
    }
    sync();
    const observer=new MutationObserver(records=>{
      if(records.some(r=>!(r.target instanceof Element && r.target.closest('[data-note-figure],[data-note-timetable]')))) sync();
    });
    observer.observe(editor,{childList:true,subtree:true});
    return ()=>observer.disconnect();
  },[content]);
  return <>{slots.map(({host,markdown,key})=>{
    if (host.hasAttribute('data-note-timetable')) {
      const route=parseItinerary(markdown);
      if (!route) return null;
      const legs=route.stops.slice(1).map((to,i)=>({from:route.stops[i],to,
        mode:route.stops[i].travelMode ?? (route.roadTrip?'driving' as const:'walking' as const)}));
      const map=mapForLocation({itinerary:route});
      return createPortal(<NoteTimetable legs={legs} photo={route.stops.at(-1)?.photo}
        onMap={split && map ? ()=>split.openMap(map,0) : undefined}
        onStop={split && map ? stop=>split.openPlace(stop,map,route.stops.findIndex(point=>point===stop)) : undefined}/>,host,String(key));
    }
    return createPortal(<ReactMarkdown skipHtml components={{pre:NoteAnswerFigure}}>
      {markdown}
    </ReactMarkdown>,host,String(key));
  })}</>;
}
