// All six glyphs are local artwork. The engine only dispatches a selection.
const actions=[
  {
    "key": "mail",
    "label": "Mail",
    "color": "#0762ca",
    "shape": "<rect x=\"6\" y=\"14\" width=\"88\" height=\"72\" rx=\"24\"/><path d=\"M27 38 50 53 73 38\" fill=\"none\" stroke=\"var(--rm-color)\" stroke-width=\"11\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"
  },
  {
    "key": "photos",
    "label": "Photos",
    "color": "#0b9db3",
    "shape": "<rect x=\"16\" y=\"16\" width=\"68\" height=\"68\" rx=\"16\" fill=\"none\" stroke=\"white\" stroke-width=\"11\"/><circle cx=\"36\" cy=\"36\" r=\"6.5\"/><path d=\"M18 71 30 55Q35 49 40 55L63 83H20ZM50 52 61 34Q66 27 72 34L82 49V80H73Z\"/>"
  },
  {
    "key": "notifications",
    "label": "Notifications",
    "color": "#e00001",
    "shape": "<g transform=\"translate(0 5) scale(1 .9)\"><circle cx=\"50\" cy=\"20\" r=\"8\"/><path d=\"M27 47Q27 24 50 24T73 47V61L80 72Q84 79 75 79H25Q16 79 20 72L27 61Z\"/><path d=\"M38 84H62Q59 95 50 95T38 84Z\"/></g>"
  },
  {
    "key": "messages",
    "label": "Messages",
    "color": "#0bac2d",
    "shape": "<path d=\"M50 6C24 6 6 23 6 46C6 59 11 69 19 76L14 89Q12 94 20 91L36 86Q43 88 50 88C76 88 94 71 94 46C94 22 76 6 50 6Z\"/>"
  },
  {
    "key": "calendar",
    "label": "Calendar",
    "color": "#d90022",
    "shape": "<rect x=\"14\" y=\"15\" width=\"72\" height=\"70\" rx=\"19\" fill=\"none\" stroke=\"white\" stroke-width=\"9\"/><path d=\"M17 34V28Q17 17 30 17H70Q83 17 83 28V34Z\"/><circle cx=\"44\" cy=\"44\" r=\"3.8\"/><circle cx=\"56\" cy=\"44\" r=\"3.8\"/><circle cx=\"68\" cy=\"44\" r=\"3.8\"/><circle cx=\"32\" cy=\"56\" r=\"3.8\"/><circle cx=\"44\" cy=\"56\" r=\"3.8\"/><circle cx=\"56\" cy=\"56\" r=\"3.8\"/><circle cx=\"68\" cy=\"56\" r=\"3.8\"/><circle cx=\"32\" cy=\"68\" r=\"3.8\"/><circle cx=\"44\" cy=\"68\" r=\"3.8\"/><circle cx=\"56\" cy=\"68\" r=\"3.8\"/>"
  },
  {
    "key": "compose",
    "label": "Compose",
    "color": "#c79606",
    "shape": "<g transform=\"translate(5 5) scale(.9)\"><path d=\"m59 16 6-6Q74 2 82 10L88 16Q96 24 87 33L82 38Z\"/><path d=\"M53 22 76 45 38 83Q35 86 31 86L14 88Q10 88 11 83L13 66Q13 63 16 60Z\"/></g>"
  }
];
const css=`
:host{display:block;isolation:isolate;max-width:100%;contain:layout paint;color-scheme:dark;background:#000}
.frame,.stage{display:grid;place-items:center;position:relative;overflow:hidden;width:100%;height:100%;background:#000}
.stage{position:absolute;width:960px;height:960px;left:50%;top:50%;transform:translate(-50%,-50%) scale(var(--scale,0))}
button{appearance:none;display:grid;place-items:center;position:absolute;left:391px;top:391px;width:178px;height:178px;padding:0;border:0;border-radius:50%;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
button:focus-visible{outline:5px solid white;outline-offset:9px}
.hub{z-index:1;background:#fff}
.hub:focus-visible{outline-color:#8c9cff}
.hub:hover{background:#ededed}
.hub:active{background:#e4e4e4}
.cross{display:block;position:relative;width:60px;height:60px}
.cross:before,.cross:after{content:'';position:absolute;left:0;top:24px;width:60px;height:12px;background:#030403;border-radius:7px}
.cross:after{transform:rotate(90deg)}
.action{visibility:hidden;opacity:0;background:var(--rm-color);box-shadow:inset 0 1px 1.5px #ffffff4d,inset 0 0 0 1.5px #ffffff1f}
.action svg{width:100px;height:100px;fill:white}
.live{position:absolute;clip-path:inset(50%);width:1px;height:1px;white-space:nowrap;overflow:hidden}
`;
const smooth=v=>{const u=Math.min(1,Math.max(0,v));return u*u*(3-2*u)};
function spring(value,target,dt,instant){
  if(!instant){
    for(let n=0;n<3;n++){
      value.velocity+=((target-value.position)*(target?250:300)-value.velocity*(target?18:30))*dt/3;
      value.position+=value.velocity*dt/3;
    }
    if(Math.abs(target-value.position)>=.0001||Math.abs(value.velocity)>=.002)return false;
  }
  value.position=target;value.velocity=0;return true;
}
let sequence=0;
export function mountRadial(container,initial={}){
 const doc=container.ownerDocument,win=doc.defaultView;
 const host=doc.createElement('div'),root=host.attachShadow({mode:'open'});
 const id='radial-menu-'+(++sequence);
 const abort=new win.AbortController(),signal=abort.signal;
 const listen=(el,type,cb)=>el.addEventListener(type,cb,{signal});
 const emit=(type,detail)=>host.dispatchEvent(new win.CustomEvent(type,{detail,bubbles:true,composed:true}));
 // This is a constant template, never a user or model supplied HTML string.
 root.innerHTML=`<style>${css}</style><div class="frame"><div class="stage">
  <button class="hub" type="button" aria-expanded="false" aria-haspopup="menu" aria-label="Open actions" aria-controls="${id}"><span class="cross"></span></button>
  <div role="menu" aria-label="Quick actions" id="${id}" inert>${actions.map(v=>`<button type="button" class="action" role="menuitem" aria-label="${v.label}" data-key="${v.key}" style="--rm-color:${v.color}" inert tabindex="-1"><svg viewBox="0 0 100 100" aria-hidden="true">${v.shape}</svg></button>`).join('')}</div>
  <span class="live" aria-live="polite"></span></div></div>`;
 container.append(host);
 const stage=root.querySelector('.stage'),hub=root.querySelector('.hub'),cross=root.querySelector('.cross'),menu=root.getElementById(id);
 const live=root.querySelector('.live'),media=win.matchMedia('(prefers-reduced-motion: reduce)');
 const spin={position:0,velocity:0};
 let settings={},opened=false,raf=0,previous=0,pending=-1,focusIndex=0,ready=0,disposed=false,running=false;
 const items=Array.from(menu.children,(el,i)=>({
   el,angle:(i-1.5)*Math.PI/3,position:0,velocity:0,opacity:0,blur:24,fromOpacity:0,fromBlur:24,elapsed:0,delay:0
 }));
 function resize(){
   const k=Math.min(host.clientWidth,host.clientHeight)/960;
   stage.style.setProperty('--scale',String(k));
 }
 const resizeObserver=new win.ResizeObserver(resize);
 resizeObserver.observe(host);
 function focusItem(){
   if(!opened||pending<0||items[pending].el.inert)return;
   items[focusIndex].el.tabIndex=-1;
   focusIndex=pending;pending=-1;
   const button=items[focusIndex].el;
   button.tabIndex=0;button.focus({preventScroll:true});
 }
 function paint(v,i){
   const el=v.el,r=451-227*v.position;
   el.style.transform='translate('+Math.cos(v.angle)*r+'px,'+Math.sin(v.angle)*r+'px)';
   el.style.filter=v.blur<.01?'none':'blur('+v.blur+'px)';
   el.style.opacity=String(v.opacity);
   el.style.visibility=v.opacity<=.001?'hidden':'visible';
   const off=!opened||v.opacity<.95;
   if(el.inert!==off)el.inert=off;
   el.tabIndex=off||focusIndex!==i?-1:0;
   el.style.pointerEvents=off?'none':'auto';
 }
 function draw(dt,instant){
   const target=Number(opened);
   let done=spring(spin,target,dt,instant);
   cross.style.transform='rotate('+(45*spin.position)+'deg)';
   items.forEach((v,i)=>{
     v.elapsed+=dt;
     const t=v.elapsed-v.delay;
     if(!instant&&t<0){done=false;return}
     done=spring(v,target,Math.min(dt,Math.max(t,0)),instant)&&done;
     v.opacity=instant?target:v.fromOpacity+(target-v.fromOpacity)*smooth(t/.1);
     v.blur=instant?24*(1-target):v.fromBlur+((opened?0:24)-v.fromBlur)*smooth(t/(opened?.15:.13));
     if(!instant&&t<.15)done=false;
     paint(v,i);
   });
   focusItem();
   if(done&&running){running=false;emit('radial-menu-settled',{opened})}
   return done;
 }
 function tick(time){
    raf=0;
    if(disposed)return;
    const dt=Math.min(.032,Math.max(0,(time-previous)/1000));previous=time;
    if(!draw(dt,false)&&!disposed&&!raf)raf=win.requestAnimationFrame(tick);
 }
 const reduced=()=>settings.reducedMotion??media.matches;
 function reduce(){
   if(reduced()&&running){
     win.cancelAnimationFrame(raf);raf=0;draw(0,true);
   }
 }
 function setOpen(next,focus=-1){
   if(disposed)return;
   pending=next&&Number.isInteger(focus)&&focus>=0&&focus<items.length?focus:-1;
   if(next===opened){focusItem();return}
   opened=next;
   const reverse=running;
   running=true;
   if(opened)focusIndex=0;
   menu.inert=!opened;
   hub.setAttribute('aria-expanded',String(opened));
   hub.setAttribute('aria-label',opened?'Close actions':'Open actions');
   items.forEach((v,i)=>{
     v.elapsed=0;v.fromOpacity=v.opacity;v.fromBlur=v.blur;
     v.delay=reverse?0:opened?i*.05:(5-i)*.025;
     paint(v,i);
   });
   emit('radial-menu-change',{opened});
   if(disposed)return;
   if(reduced())reduce();
   else if(!raf){previous=win.performance.now();raf=win.requestAnimationFrame(tick)}
 }
 const back=()=>{setOpen(false);hub.focus({preventScroll:true})};
 listen(hub,'click',e=>setOpen(!opened,e.detail===0?0:-1));
 listen(stage,'keydown',e=>{
   const k=e.key,forward=k==='ArrowRight'||k==='ArrowDown',reverse=k==='ArrowLeft'||k==='ArrowUp';
   if(k==='Escape'&&opened){e.preventDefault();e.stopPropagation();back();return}
   if(forward||reverse||opened&&(k==='End'||k==='Home')){
     e.preventDefault();e.stopPropagation();
     const i=pending!==-1?pending:items.findIndex(v=>v.el===e.target);
     const next=k==='Home'?0:k==='End'?5:i<0?(forward?0:5):(i+(forward?1:5))%6;
     setOpen(true,next);
   }
 });
 listen(root,'focusout',e=>{if(!root.contains(e.relatedTarget))setOpen(false)});
 listen(root,'click',e=>{if(!e.target.closest('button'))setOpen(false)});
 items.forEach(({el},i)=>listen(el,'click',()=>{
   if(!opened||el.inert)return;
   const action=actions[i].key;
   host.dataset.selection=action;live.textContent=el.getAttribute('aria-label');
   emit('radial-menu-action',{action});
   // The embedding app may already have moved focus into its next tool.
   if(!disposed&&opened)back();
 }));
 listen(media,'change',reduce);
 function update(options={}){
   if(disposed)return;
   settings={...options};
   const h=settings.height;
   host.style.height=typeof h==='number'?Math.max(1,h)+'px':h||'auto';
   host.style.aspectRatio=h==null?'1':'auto';
   items.forEach(({el},i)=>{
     const custom=options.labels?.[actions[i].key];
     el.setAttribute('aria-label',custom||actions[i].label);
     if(custom)el.title=custom;else el.removeAttribute('title');
   });
   resize();reduce();
 }
 cross.style.transform='rotate(0deg)';
 items.forEach(paint);
 update(initial);
 ready=win.requestAnimationFrame(()=>{resize();ready=win.requestAnimationFrame(()=>{ready=0;emit('radial-menu-ready',{})})});
 return {host,update,setOpen,focus:()=>hub.focus({preventScroll:true}),destroy(){
   if(disposed)return;
   disposed=true;abort.abort();resizeObserver.disconnect();
   win.cancelAnimationFrame(raf);win.cancelAnimationFrame(ready);host.remove();
 }};
}
