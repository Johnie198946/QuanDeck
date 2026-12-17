import type {ReceiptPlace} from '../../../src/data/maps/receiptPlaces';
import {useLayoutEffect,useMemo,useState,type RefObject} from 'react';
import type {GoogleNoteRoute} from '../../../src/data/noteMap';
import {mapRequest} from '../../../src/data/maps/documentMapRoutes';

type Card={node:HTMLElement;key:string;route:GoogleNoteRoute;stays?:ReceiptPlace[]};

// Only the main text drives the adjacent map. The same receipt may also be
// mounted in a portal for comments, in a dialog or in an agenda preview.
export function useReadingRoute(host:RefObject<HTMLElement|null>,noteId:string){
  const [focus,setFocus]=useState<Card & {noteId:string}>();
  const tracker=useMemo(()=>{
    const cards=new Map<Element,Card>();
    const visible=new Set<Element>();
    let current:Card|undefined,observer:IntersectionObserver|undefined,timer:number|undefined;
    function choose(){
      const pane=host.current?.getBoundingClientRect();
      if(!pane||document.hidden)return;
      let score=0,next:Card|undefined;
      for(const node of visible){
        const card=cards.get(node);
        if(!card || !node.isConnected)continue;
        const rect=node.getBoundingClientRect();
        const top=Math.max(pane.top,rect.top,0),bottom=Math.min(pane.bottom,rect.bottom,innerHeight);
        if(bottom-top<Math.min(rect.height*.22,60))continue;
        const value=bottom-top+(current===card?24:0);
        if(value>score){score=value;next=card;}
      }
      if(next!==current){
        current=next;
        setFocus(next && {...next,noteId});
      }
    }
    function queue(){
      window.clearTimeout(timer);
      timer=window.setTimeout(choose,130);
    }
    function watch(node:HTMLElement,route:GoogleNoteRoute,stays?:ReceiptPlace[]){
      if(!host.current?.contains(node) || node.closest('dialog'))return;
      cards.set(node,{node,route,stays,key:mapRequest(route)});
      observer??=new IntersectionObserver(entries=>{
        for(const entry of entries){
          if(entry.isIntersecting && cards.has(entry.target))visible.add(entry.target);
          else visible.delete(entry.target);
        }
        queue();
      },{threshold:[0,.1,.25,.4,.5,.6,.75,.9,1]});
      observer.observe(node);
      return ()=>{
        observer?.unobserve(node);cards.delete(node);visible.delete(node);
        if(current?.node===node)queue();
      };
    }
    function clear(){
      observer?.disconnect();observer=undefined;
      window.clearTimeout(timer);cards.clear();visible.clear();current=undefined;
    }
    return {watch,clear,queue};
  },[host,noteId]);
  useLayoutEffect(()=>{
    document.addEventListener('visibilitychange',tracker.queue);
    return ()=>{tracker.clear();document.removeEventListener('visibilitychange',tracker.queue);};
  },[tracker]);
  return {watch:tracker.watch,active:focus?.noteId===noteId?focus:undefined};
}
