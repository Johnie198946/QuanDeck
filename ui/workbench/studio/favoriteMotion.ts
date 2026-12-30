import {useSyncExternalStore} from 'react';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import './favorite-motion.css';

// Keep the original grid cell under the heart for the pulse. The saved
// flag itself changes immediately and a second click can still undo it.
const observers=new Set<()=>void>();
let leaving=new Set<string>();
const snapshotKeys=()=>leaving;
function subscribe(notify:()=>void){
  observers.add(notify);
  return ()=>{observers.delete(notify)};
}
function hold(key:string,enabled:boolean){
  if(leaving.has(key)===enabled)return;
  leaving=new Set(leaving);
  if(enabled)leaving.add(key);else leaving.delete(key);
  for(const notify of observers)notify();
}
export function useGridFavorites(noteId:string,keys:string[]){
  const pending=useSyncExternalStore(subscribe,snapshotKeys);
  return new Set(keys.filter(id=>!pending.has(noteId+'|'+id)));
}

// Paint only a temporary, inert thumbnail after leaving the grid.
const active=new Map<string,()=>void>();
const center=(box:DOMRect)=>({x:box.left+box.width/2,y:box.top+box.height/2});
function position(node:HTMLElement,x:number,y:number){
  Object.assign(node.style,{left:x+'px',top:y+'px'});
}
function part(parent:HTMLElement,className:string){
  const node=document.createElement('span');
  node.className=className;
  parent.append(node);
  return node;
}
function snapshot(visual:Element|undefined|null){
  const source=visual?.querySelector<HTMLImageElement>('img[data-ready]');
  if(!source?.naturalWidth||!source.naturalHeight)return;
  const frame=document.createElement('canvas');
  frame.width=208;frame.height=132;
  const pen=frame.getContext('2d');
  if(!pen)return;
  const scale=Math.max(frame.width/source.naturalWidth,frame.height/source.naturalHeight);
  const w=source.naturalWidth*scale,h=source.naturalHeight*scale;
  // No pixel readback, second download or persistent image copy.
  pen.drawImage(source,(frame.width-w)/2,(frame.height-h)/2,w,h);
  return frame;
}

export function favoriteMotion(button:HTMLButtonElement,key:string,name:string,adding:boolean){
  active.get(key)?.();
  const pane=document.getElementById('qds-article');
  const icon=button.querySelector('svg');
  if(!adding||!pane||!icon||effectsReduced()||!button.animate)return;
  const view=pane.dataset.view,dialog=button.closest('dialog');
  const start=center(button.getBoundingClientRect());
  const visual=button.closest('.qds-tile,.qds-suggestion,.qds-map-card,.qds-place-sheet')?.querySelector('.qds-visual,.qds-gallery');
  const from=visual?.getBoundingClientRect();
  const origin=from?.width&&from.width<540?center(from):start;
  const preview=snapshot(visual);
  const heart=icon.cloneNode(true) as SVGSVGElement;
  heart.querySelector('path')?.setAttribute('fill','currentColor');
  const layer=document.createElement('div');
  layer.className='qds-favorite-motion';
  layer.setAttribute('aria-hidden','true');
  layer.inert=true;
  (dialog||document.body).append(layer);
  const pulse=part(layer,'qds-favorite-pop');
  pulse.append(heart);
  position(pulse,start.x,start.y);
  const abort=new AbortController();
  const signal=abort.signal;
  const stop=()=>{
    if(signal.aborted)return;
    abort.abort();
    hold(key,false);
    layer.remove();
    active.delete(key);
  };
  active.set(key,stop);
  const valid=()=>!signal.aborted&&layer.isConnected&&pane.isConnected&&view===pane.dataset.view&&
    (!dialog||dialog.open)&&!effectsReduced();
  const play=(node:HTMLElement,frames:Keyframe[],duration:number,easing='ease-out')=>
    node.animate(frames,{duration,easing,fill:'forwards'}).finished.catch(()=>undefined);
  const navigation=new MutationObserver(()=>{if(!valid())stop()});
  navigation.observe(pane,{attributes:true,attributeFilter:['data-view']});
  signal.addEventListener('abort',()=>navigation.disconnect(),{once:true});
  window.addEventListener('resize',stop,{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()},{signal});
  dialog?.addEventListener('close',stop,{signal});
  const tile=button.closest('.qds-ideas .qds-tile');
  if(tile)hold(key,true);
  const pop=play(pulse,[
    {transform:'scale(.75)'},{transform:'scale(1.42) rotate(-9deg)',offset:.46},
    {transform:'scale(.95) rotate(4deg)',offset:.8},{transform:'scale(1)'}
  ],236);
  const fly=async()=>{
    await pop;
    if(!valid())return;
    if(tile){
      pulse.remove();
      hold(key,false);
    }else void play(pulse,[{opacity:1},{opacity:0}],120);
    await new Promise(requestAnimationFrame);
    if(!valid())return;
    const frame=pane.getBoundingClientRect();
    const area=frame.width?frame:document.documentElement.getBoundingClientRect();
    const heading=pane.querySelector<HTMLElement>('[data-favorite-target]');
    const box=heading?.getBoundingClientRect();
    let target:HTMLElement,goal;
    if(!dialog&&heading&&box?.width&&box.top>=area.top&&box.bottom<=area.bottom){
      goal=center(box);
      target=part(layer,'qds-favorite-land');
      position(target,goal.x,goal.y);
    }else{
      // Scrolled past the list, first save, or another tab. Keep the
      // reading position and show where the card went, within the pane.
      const boundary=dialog?.getBoundingClientRect()??area;
      const below=!dialog&&box?.width&&box.top>=area.bottom;
      target=part(layer,'qds-favorite-receiver');
      target.append(heart.cloneNode(true),'想去');
      const x=box?.width?Math.min(boundary.right-62,Math.max(boundary.left+62,center(box).x)):boundary.right-62;
      goal={x,y:below?Math.min(innerHeight,boundary.bottom)-36:Math.max(0,boundary.top)+36};
      position(target,goal.x,goal.y);
      void play(target,[{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'scale(1)'}],135);
    }
    const card=part(layer,'qds-favorite-card');
    card.append(preview??heart.cloneNode(true));
    const title=part(card,'qds-favorite-title');
    title.textContent=name;
    position(card,origin.x,origin.y);
    const dx=goal.x-origin.x,dy=goal.y-origin.y;
    const lift=Math.min(72,Math.max(0,Math.min(origin.y,goal.y)-55),Math.hypot(dx,dy)*.23);
    const frames=[0,.15,.32,.5,.68,.85,1].map(t=>({
      offset:t,opacity:t===1?0:t===0?.45:1,
      transform:'translate('+dx*t+'px,'+(dy*t-4*lift*t*(1-t))+'px) '+
        'rotate('+Math.sign(dx)*Math.sin(t*Math.PI)*7+'deg) scale('+(1.08-.95*t*t)+')'
    }));
    await play(card,frames,510,'cubic-bezier(.33,0,.35,1)');
    if(!valid())return;
    await play(target,[{transform:'scale(1)'},{transform:'scale(1.16)',offset:.34},
      {transform:'scale(1)',opacity:1,offset:.65},{opacity:0}],235);
  };
  // Native writes can fail or stall. A pulse never reports a successful
  // save on its own, and a cancelled save cannot launch a later flight.
  const timer=window.setTimeout(stop,3000);
  signal.addEventListener('abort',()=>window.clearTimeout(timer),{once:true});
  return {stop,land:()=>{
    window.clearTimeout(timer);
    void fly().then(stop,stop);
  }};
}
