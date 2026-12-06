import './note-text-drop.css';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduced';
function box(className:string) {
  const el=document.createElement('div');
  el.className=className;
  el.setAttribute('aria-hidden','true');
  document.body.append(el);
  return el;
}
function at(el:HTMLElement,x:number,y:number) {
  el.style.left=x+'px';
  el.style.top=y+'px';
}
function animate(el:HTMLElement,frames:Keyframe[],duration:number) {
  const animation=el.animate(frames,{duration,easing:'ease-in-out',fill:'both'});
  animation.finished.catch(()=>{}).finally(()=>el.remove());
}
function highlight(name:string, range?:Range) {
  if(typeof Highlight==='undefined')return;
  if(range)CSS.highlights.set(name,new Highlight(range));
  else CSS.highlights.delete(name);
}
export function dropVisual(source:Range,x:number,y:number) {
  const orb=box('qn-drop-orb'), label=box('qn-drop-hint'), caret=box('qn-drop-caret');
  if(!reduced()){
    // Use the selected words for the transition without cloning interactive content.
    const rect=source.getBoundingClientRect();
    const text=box('qn-drop-fold');
    text.textContent=source.toString();
    at(text,rect.left,rect.top);
    Object.assign(text.style,{width:rect.width+'px',maxHeight:rect.height+'px',
      font:getComputedStyle(source.startContainer.parentElement!).font});
    animate(text,[{transform:'translate(0,0) scale(1)',opacity:1},
      {transform:'translate('+(x-rect.left)+'px,'+(y-rect.top)+'px) scale(.025)',opacity:0}],340);
  }
  return {
    move(x:number,y:number,tip:string, point?:Range, replace?:Range) {
      at(orb,x,y);at(label,Math.min(x+15,innerWidth-186),Math.min(y+18,innerHeight-36));
      label.textContent=tip;
      caret.hidden=!point || !!replace;
      if(point && !replace) {
        const rect=point.getBoundingClientRect();
        if(rect.height){at(caret,rect.left-1,rect.top);caret.style.height=rect.height+'px';} else caret.hidden=true;
      }
      orb.toggleAttribute('data-replace',!!replace);
      highlight('qn-drop-replace',replace);
    },
    close(){orb.remove();label.remove();caret.remove();highlight('qn-drop-replace');}
  };
}

// Animate copies of the two adjacent glyphs. The editable DOM, selection
// offsets and undo manager stay untouched throughout the transition.
function makeRoom(point:Range) {
  const text=point.startContainer;
  if(!(text instanceof Text) || !text.parentElement)return;
  const style=getComputedStyle(text.parentElement);
  const split=point.startOffset;
  const left=[...text.data.slice(0,split)].at(-1),right=[...text.data.slice(split)][0];
  for(const [glyph,dir] of [[left,-1],[right,1]] as const) {
    if(!glyph?.trim())continue;
    const r=point.cloneRange();
    r.setStart(text,dir<0?split-glyph.length:split);
    r.setEnd(text,dir<0?split:split+glyph.length);
    const rect=r.getBoundingClientRect();
    if(!rect.width)continue;
    const copy=box('qn-drop-letter');copy.textContent=glyph;
    at(copy,rect.left,rect.top);
    Object.assign(copy.style,{font:style.font,fontSize:style.fontSize,color:style.color,lineHeight:rect.height+'px',backgroundColor:'var(--qr-surface,white)'});
    animate(copy,[{transform:'translateX(0)'},{transform:'translateX('+(dir*5)+'px)',offset:.5},{transform:'translateX(0)',opacity:0}],240);
  }
}
export function landText(point:Range,x:number,y:number,replace:boolean) {
  if(reduced())return;
  const rect=point.getBoundingClientRect();
  const px=rect.height?rect.left:x,py=rect.height?rect.bottom:y;
  // The first phase grows and falls, then the drop flattens and the two waves expand.
  // Start the landing on pointerup, independently of the asynchronous note save.
  if(!replace)makeRoom(point);
  for(const dx of replace?[-11,11]:[0]){
    const drop=box('qn-drop-landing');at(drop,px,py);
    animate(drop,[
      {transform:`translate(calc(-50% + ${dx}px),-54px) scale(.83,.9)`,opacity:.94},
      {transform:`translate(calc(-50% + ${dx*.35}px),-26px) scale(.78,1.22)`,offset:.47},
      {transform:'translate(-50%,-8px) scale(1.32,.52)',offset:.67,opacity:1},
      {transform:'translate(-50%,-6px) scale(1.65,.26)',opacity:0}
    ],480);
  }
  for (const onset of [.32,.50]) {
    const ripple=box('qn-drop-ripple');at(ripple,px,py);
    animate(ripple,[
      {transform:'translate(-50%,-50%) scale(.16,.08)',opacity:0},
      {transform:'translate(-50%,-50%) scale(.22,.14)',opacity:0,offset:onset},
      {transform:'translate(-50%,-50%) scale(.52,.35)',opacity:.93,offset:onset+.08},
      {transform:'translate(-50%,-50%) scale(1.7,.9)',opacity:0}
    ],820);
  }
}
export function revealDrop(range:Range) {
  if(reduced())return;
  for(const rect of Array.from(range.getClientRects()).filter(r=>r.width && r.height && r.top<innerHeight && r.bottom>0).slice(0,32)){
    const glow=box('qn-drop-rewrite');
    at(glow,rect.left,rect.top);glow.style.width=rect.width+'px';glow.style.height=rect.height+'px';
    animate(glow,[{backgroundPosition:'100% 0',opacity:.8},{backgroundPosition:'0% 0',opacity:0}],720);
  }
}
