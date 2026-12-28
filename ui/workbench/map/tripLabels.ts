import type * as L from 'leaflet';
type Pin={index:number;marker:L.Marker;el:HTMLElement|undefined;point:L.Point};
type Anchor={x:number;y:number;half:number};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));

// Keep the dot on the geographic point. Only the label is moved. On a wide
// overview dense clusters expand on click; individual days keep visit numbers.
export function placeTripLabels(entries:Pin[],view:L.Point,selected:number,overview:boolean){
  const groups:{pin:Pin;size:number;members:number[]}[]=[],taken:Anchor[]=[];
  const top=Math.min(182,view.y*.28),bottom=view.y-Math.min(142,view.y*.36);
  entries.sort((a,b)=>Number(b.index===selected)-Number(a.index===selected));
  for(const pin of entries){
    if(!pin.el)continue;
    const {point,el}=pin;
    const inside=point.x>=-4&&point.x<=view.x+4&&point.y>=-4&&point.y<=view.y+4;
    const group=inside&&overview?groups.find(g=>g.pin.point.distanceTo(point)<42):undefined;
    el.hidden=!inside||!!group;
    if(group){group.size++;group.members.push(pin.index)}
    else if(inside)groups.push({pin,size:1,members:[pin.index]});
  }
  // One layout read pass, then only transform and style writes during motion.
  const widths=groups.map(({pin,size})=>{
    const name=pin.el!.querySelector<HTMLElement>('.qr-map-name');
    return Math.round(Math.min(188,Math.max(80,(name?.scrollWidth||Array.from(name?.textContent||'').length*13)+52+(size>1?20:0)),view.x*.55)/2);
  });
  for(const [i,{pin:{el,point,marker,index},size}] of groups.entries()){
    const active=index===selected;
    const free=(x:number,y:number,h:number)=>x-h>6&&x+h<view.x-6&&y>=top&&y<=bottom&&
      !(x+h>view.x-71&&y<168)&&!(x-h<165&&y<104&&el?.closest('.qds-atlas')?.querySelector('.qds-unknown'))&&
      !taken.some(b=>Math.abs(x-b.x)<h+b.half+8&&Math.abs(y-b.y)<38);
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
    el.dataset.members=groups[i].members.sort((a,b)=>a-b).join(',');
    el.dataset.cluster=size>1?String(size):'';
    el.style.setProperty('--qd-count','"'+el.dataset.cluster+'"');
    el.setAttribute('aria-label',marker.options.title+(size>1?'，附近共 '+size+' 处，放大查看':''));
    el.style.setProperty('--qd-size',String(spot.half*2)+'px');
    el.style.setProperty('--qd-dx',dx+'px');el.style.setProperty('--qd-dy',dy+'px');
    el.style.setProperty('--qr-lead-angle',Math.atan2(dy,dx)+'rad');
    el.style.setProperty('--qr-lead-length',Math.hypot(dx,dy)+'px');
    marker.setZIndexOffset(active?1500:0);
  }
}
