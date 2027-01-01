import type * as L from 'leaflet';
type Pin={index:number;marker:L.Marker;el:HTMLElement|undefined;point:L.Point};
type Anchor={x:number;y:number;half:number};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));

// Both renderers sit behind the same controls. Share only their rectangles
// in map pixels. A search, a collapsed list or a wrapped card can move the
// available space without resizing the map itself.
export type TripControlBox=[number,number,number,number];
export function watchTripControls(surface:HTMLElement,change:(boxes:TripControlBox[],pending:number[])=>void){
  const atlas=surface.closest('.qds-atlas')??surface.closest('.qd-public-trip');
  if(!atlas)return;
  let previous='';
  let controls:Element[]=[];
  function measure(){
    const base=surface.getBoundingClientRect();
    if(!base.width||!base.height)return;
    const sx=surface.clientWidth/base.width,sy=surface.clientHeight/base.height;
    const boxes:TripControlBox[]=[];
    for(const el of controls){
      const r=el.getBoundingClientRect();
      if(!r.width||!r.height||r.right<=base.left||r.left>=base.right||r.top>=base.bottom||r.bottom<=base.top)continue;
      boxes.push([Math.floor((r.left-base.left)*sx),Math.floor((r.top-base.top)*sy),
        Math.ceil((r.right-base.left)*sx),Math.ceil((r.bottom-base.top)*sy)]);
    }
    const pending=(atlas!.getAttribute('data-pending-stops')||'').split(',').filter(Boolean).map(Number);
    const key=JSON.stringify([boxes,pending]);
    if(key===previous)return;
    previous=key;
    change(boxes,pending);
  }
  const sizes=new ResizeObserver(measure);
  function observe(){
    sizes.disconnect();
    sizes.observe(surface);
    controls=Array.from(atlas!.querySelectorAll(':scope > :is(.qds-map-head,.qds-map-find,.qds-position,.qds-unknown,.qds-map-card),.qr-map-zoom,.qr-map-source,.qd-pending-points,.qtrip-map-gaps'));
    for(const element of controls)sizes.observe(element);
    measure();
  }
  const panels=new MutationObserver(observe);
  panels.observe(atlas,{childList:true,attributes:true,attributeFilter:['data-pending-stops','data-rail']});
  observe();
  return ()=>{sizes.disconnect();panels.disconnect()};
}

// Keep the dot on the geographic point. Only the label is moved. On a wide
// overview dense clusters expand on click at their actual geographic position.
export function groupTripPins(entries:Pin[],view:L.Point,selected:number,overview:boolean,iconsOnly=false){
  const groups:{pin:Pin;size:number;members:number[]}[]=[];
  entries.sort((a,b)=>Number(b.index===selected)-Number(a.index===selected));
  for(const pin of entries){
    if(!pin.el)continue;
    const {point,el}=pin;
    const inside=point.x>=-4&&point.x<=view.x+4&&point.y>=-4&&point.y<=view.y+4;
    const group=inside&&overview?groups.find(g=>g.pin.point.distanceTo(point)<42):undefined;
    const hidden=!inside||!!group;
    if(el.hidden!==hidden)el.hidden=hidden;
    if(group){group.size++;group.members.push(pin.index)}
    else if(inside)groups.push({pin,size:1,members:[pin.index]});
  }
  const names=iconsOnly?new Map(entries.map(e=>[e.index,e.marker.options.title])):undefined;
  for(const {pin:{el,marker,index},size,members} of groups){
    if(!el)continue;
    const ids=members.sort((a,b)=>a-b).join(',');
    if(names){
      const active=index===selected;
      if(el.dataset.current!==String(active)){
        el.dataset.current=String(active);
        el.setAttribute('aria-pressed',String(active));
        marker.setZIndexOffset(active?1500:0);
      }
      if(el.dataset.members===ids)continue;
      el.title=size>1?members.map(i=>names.get(i)).join('、')+'，点按放大':marker.options.title||'';
    }
    el.dataset.members=ids;
    el.dataset.cluster=size>1?String(size):'';
    if(!iconsOnly)el.style.setProperty('--qd-extra','"+'+(size-1)+'"');
    if(!iconsOnly)el.style.setProperty('--qd-count','"'+el.dataset.cluster+'"');
    const order=el.firstElementChild?.getAttribute('data-order');
    el.setAttribute('aria-label',(order?'第 '+order.replace(/·/g,'、')+' 站，':'')+marker.options.title+
      (size>1?'，附近共 '+size+' 处，放大查看':''));
  }
  return groups;
}

export function placeTripLabels(entries:Pin[],view:L.Point,selected:number,overview:boolean,controls:TripControlBox[]){
  const groups=groupTripPins(entries,view,selected,overview),taken:Anchor[]=[];
  const top=Math.min(182,view.y*.28),bottom=view.y-Math.min(142,view.y*.36);
  // One layout read pass, then only transform and style writes during motion.
  const widths=groups.map(({pin})=>{
    const name=pin.el!.querySelector<HTMLElement>('.qr-map-name');
    const price=pin.el!.querySelector<HTMLElement>('.qr-pin-price')?.offsetWidth||0;
    return Math.round(Math.min(188,Math.max(80,(name?.scrollWidth||Array.from(name?.textContent||'').length*13)+52+(price?price+6:0)),view.x*.55)/2);
  });
  for(const [i,{pin:{el,point,marker,index}}] of groups.entries()){
    const active=index===selected;
    const free=(x:number,y:number,h:number)=>x-h>6&&x+h<view.x-6&&y>=top&&y<=bottom&&
      !controls.some(([left,top,right,bottom])=>x+h+8>left&&x-h-8<right&&y+20>top&&y-20<bottom)&&
      !taken.some(b=>Math.abs(x-b.x)<h+b.half+8&&Math.abs(y-b.y)<42);
    let fit:Anchor|undefined;
    for(const half of [widths[i],17]){
      const edge=half+10;
      const x=clamp(point.x,edge,view.x-edge),y=clamp(point.y-21,top,bottom);
      if(free(x,y,half)){fit={x,y,half};break}
      let best=overview?45**2:Infinity;
      const reach=overview?45:Infinity;
      for(let v=Math.max(top,y-reach);v<=Math.min(bottom,y+reach);v+=13)for(let u=Math.max(edge,x-reach);u<=Math.min(view.x-edge,x+reach);u+=15){
        const d=(u-x)**2*1.27+(v-y)**2;
        if(d<best&&free(u,v,half)){best=d;fit={x:u,y:v,half}}
      }
      if(fit)break;
    }
    const spot=fit||{half:17,x:point.x,y:point.y};
    taken.push(spot);
    const dx=Math.round(spot.x-point.x),dy=Math.round(spot.y-point.y);
    if(!el)continue;
    el.dataset.current=String(active);
    el.setAttribute('aria-pressed',String(active));
    el.dataset.dot=String(spot.half===17);
    el.style.setProperty('--qd-size',String(spot.half*2)+'px');
    el.style.setProperty('--qd-dx',dx+'px');el.style.setProperty('--qd-dy',dy+'px');
    el.style.setProperty('--qr-lead-angle',Math.atan2(dy,dx)+'rad');
    el.style.setProperty('--qr-lead-length',Math.hypot(dx,dy)+'px');
    marker.setZIndexOffset(active?1500:0);
  }
}
