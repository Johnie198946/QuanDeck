import {mapNodes,routeLegs,routeStops,type GoogleNoteRoute} from '../noteMap';
import type {TripDay} from '../tripPlan';
import type {dailyJourney} from './studioRoute';
import {isAreaPoint} from './areaReference';
import {cachedRail} from './itineraryRail';
import {airportSource,flightPins} from './airportReference';
import {publicTripLayers,stopSequence,singlePinJourney,associationRecord,lodgingRecord,venueSource,railSource,railCredit,railLicence,usableOpenPoint} from './publicTrip';

type Mark={x:number;y:number;cx:number;cy:number;visits:number[]};

type Jump={day:number|number[];rows:number[]};
const escaped=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

function visitLink(shape:string,at:number,jump?:Jump){
  const row=jump?.rows[at],day=Array.isArray(jump?.day)?jump.day[at]:jump?.day;
  return day!=null&&Number.isSafeInteger(day)&&day>=0&&row!=null&&Number.isSafeInteger(row)&&row>=0?
    `<a href="#day${day}-item${row}" aria-label="查看第 ${at+1} 站的安排">${shape}</a>`:shape;
}

// A city-level marker is useful on a longer tour. In a book devoted to one
// city it can hide every visit behind a single dot. Expand only the original
// stops of visit-only days. Never invent a connection through the night.
export function handbookOverview(route:GoogleNoteRoute|undefined,days:TripDay[],
  journeys:ReturnType<typeof dailyJourney>[],labels:string[][]){
  const nodes=route?.itinerary?.nodes;
  if(!route?.itinerary||!nodes?.length)return;
  const stops=routeStops(route);
  const visitsOnly=routeLegs(route).every(l=>l.suggested)&&
    journeys.every(j=>j.activities.every(group=>group[0]?.journey?.mode==='visit'));
  // A single day of visits already has the stop order in its chapter,
  // including when the directory lists districts without coordinates.
  if(visitsOnly&&nodes.every(n=>n.day===nodes[0].day))return;
  if(visitsOnly&&nodes.every(n=>n.hub&&n.label===nodes[0].label)&&
      !stops.some(p=>p.personalPin||p.placeId||isAreaPoint(p))){
    // Without two distinct pins keep the day links and the stop order there.
    const points=stops.filter(usableOpenPoint);
    if(new Set(points.map(p=>[p.lat,p.lon].join(','))).size<2)return;
    const visits=journeys.flatMap((j,day)=>j.visitIds.map((id,i)=>({
      day,label:labels[day][i],row:days[day].items.findIndex(item=>item.id===id)
    })));
    const markers=visits.map(({day,label},stop)=>({day,label,stop}));
    const map=printTrip({...route,legs:[],itinerary:{...route.itinerary,nodes:markers}},
      {day:visits.map(v=>v.day),rows:visits.map(v=>v.row)});
    const key=visits.map(({day,row,label},i)=>{
      const pending=usableOpenPoint(stops[i])?'':' · 待定位';
      return '<li><a href="#day'+day+'-item'+row+'"><b>'+escaped(label)+'</b><small>第 '+(day+1)+' 天'+pending+'</small></a></li>';
    }).join('');
    return {title:'全程地点图',body:map+'<ol class="visit-key">'+key+'</ol>'};
  }
  const hubs=nodes.map(({day,label,hub},i)=>{
    const whole=hub&&nodes[i-1]?.day!==day&&nodes[i+1]?.day!==day;
    const names=whole?labels[day]?.filter(t=>t&&t!==label):undefined;
    const trail=names?.length?names.length>3?[names[0],'…',names.at(-1)].join(' → '):names.join(' → '):'';
    return '<li><a href="#day'+day+'">D'+(day+1)+' · '+escaped(label)+
      (trail?'<small>'+escaped(trail)+'</small>':'')+'</a></li>';
  }).join('');
  return {title:'全程路线图',body:printTrip(route)+'<ol>'+hubs+'</ol>'};
}

// The fallback has no compass or map grid. Each numbered visit stays
// independently addressable, including a return to an earlier hotel.
function printOrder(route:GoogleNoteRoute,jump?:Jump,unlocated?:number[]){
  const stops=stopSequence(route);
  if(!stops.length)return '';
  const items=stops.map(({label,index,via},ordinal)=>{
    const flag=unlocated?.includes(index)?'待定位':'';
    const info=[via,flag].filter(Boolean).join(' · ');
    const chars=Array.from(label);
    const limit=flag?14:19;
    const name=escaped(chars.length>limit?chars.slice(0,limit-1).join('')+'…':label);
    const item=`<g transform="translate(28 ${30+ordinal*48})">
      <rect x="-15" y="-15" width="30" height="30" rx="15" fill="${index?'#1d3636':'#b9431e'}"/>
      <text y="5" fill="white" font-weight="600" text-anchor="middle">${ordinal+1}</text>
      <text x="28" y="5" fill="#1d3636">${name}</text>
      <text x="365" y="5" text-anchor="end" fill="#49655c" font-size="13">${info}</text>
    </g>`;
    return visitLink(item,index,jump);
  }).join('');
  return `<div class="locator">
    <svg role="${jump?'group':'img'}" viewBox="0 0 408 ${12+48*stops.length}" aria-label="${route.itinerary?.view==='overview'?'全程':'当日'}停靠顺序图，地点待定位" font-size="15">
      <rect width="100%" height="100%" fill="#eff4f0"/>${items}
    </svg>
    <small>路线顺序 · 地点待定位${jump?' · 点编号查看安排':''}</small>
  </div>`;
}

// A standalone file cannot access the app's map provider. Only use public,
// attributed points. Missing stops still have a numbered name in the key.
export function printTrip(route?:GoogleNoteRoute,jump?:Jump){
  if(!route)return '';
  route=cachedRail(route);
  const {pins,paths,missing}=publicTripLayers(route,true);
  if(!pins.length)return printOrder(route,jump);
  if(singlePinJourney(route))return printOrder(route,jump,missing);
  const width=552,height=238;
  // Unwrap longitude to keep trips close to the date line on one page.
  const wrap=(lon:number)=>(lon-pins[0].lon+540)%360-180;
  const north=(lat:number)=>Math.asinh(Math.tan(lat*Math.PI/180))*180/Math.PI;
  const xs=pins.map(p=>wrap(p.lon)),ys=pins.map(p=>north(p.lat));
  let left=Math.min(...xs),top=Math.max(...ys),right=Math.max(...xs),bottom=Math.min(...ys);
  for(const l of paths)for(const [lon,lat] of l.points){
    const x=wrap(lon),y=north(lat);
    left=Math.min(left,x);top=Math.max(top,y);right=Math.max(right,x);bottom=Math.min(bottom,y);
  }
  const dx=right-left,dy=top-bottom;
  const railway=paths.some(p=>p.railway)||route.stops?.some(p=>p.openSource===railSource);
  const venues=[...new Set(route.stops?.flatMap(p=>venueSource(p)||[]))];
  const directory=venues.map((src,i)=>'　<a href="'+src+'" rel="noreferrer">店铺地址'+(venues.length>1?i+1:'')+'</a>').join('')+
    (route.stops?.some(p=>associationRecord(p.openSource))?'　<a href="https://www.japan47go.travel/" rel="noreferrer">JAPAN 47 GO</a>':'')+
    (route.stops?.some(p=>lodgingRecord(p.openSource))?'　<a href="https://travel.rakuten.co.jp/" rel="noreferrer">楽天トラベル</a>':'');
  const references=route.stops?.some(p=>p.openSource?.includes('.wikipedia.org/wiki/'))?
    '<a href="https://www.wikipedia.org/" rel="noreferrer">Wikipedia</a> · ':'';
  const airportCredit=flightPins(route).size?'<a href="'+airportSource+'" rel="noreferrer">OurAirports</a> · ':'';
  const attribution=railway?`　<a href="${railSource}" rel="noreferrer">${railCredit}</a> · <a href="${railLicence}" rel="noreferrer">CC BY 4.0</a>`:'';
  const scale=Math.min((width-108)/Math.max(.001,dx),(height-60)/Math.max(.001,dy));
  const project=(lon:number,lat:number)=>({
    x:Math.round(width/2+(wrap(lon)-left-dx/2)*scale),
    y:Math.round(height/2+(top-north(lat)-dy/2)*scale)
  });
  const groups:Mark[]=[];
  // Place separate labels for close transfers. Only the label moves, the
  // route and the pin remain at the projected coordinates.
  const dotsAt=pins.map(p=>({...project(p.lon,p.lat),visits:p.visits}));
  for(const {x,y,visits} of dotsAt){
    const offsets=[[0,0],[0,54],[0,-54],[-60,0],[60,0],[-60,54],[60,54],[-60,-54],[60,-54],[-96,0],[96,0]];
    const spot=offsets.map(([dx,dy])=>({cx:x+dx,cy:y+dy})).find(({cx,cy})=>
      cx>=36&&cx<=width-36&&cy>=27&&cy<=height-27&&
      // Keep room for the enlarged touch target beside the north arrow.
      !(jump&&cx>486&&cy<=68)&&
      !groups.some(m=>Math.abs(cx-m.cx)<(m.visits.length+visits.length>2?74:57)&&Math.abs(cy-m.cy)<53)&&
      !dotsAt.some(p=>(x!==p.x||y!==p.y)&&Math.abs(p.x-cx)<23&&Math.abs(p.y-cy)<19));
    if(spot)groups.push({x,y,...spot,visits:[...visits]});
    else{
      const nearest=groups.reduce<Mark|undefined>((a,b)=>!a||Math.hypot(b.x-x,b.y-y)<Math.hypot(a.x-x,a.y-y)?b:a,undefined);
      if(nearest)nearest.visits.push(...visits);
      else groups.push({x,y,cx:x,cy:y,visits:[...visits]});
    }
  }
  const pointers=groups.filter(m=>m.cx!==m.x||m.cy!==m.y).map(m=>
    `<path d="M${m.x},${m.y} L${m.cx},${m.cy}" stroke="#365656"/><circle cx="${m.x}" cy="${m.y}" r="3.5" fill="#365656" stroke="white"/>`).join('');
  const path=paths.map(l=>{
    const d=l.points.map(([x,y])=>project(x,y)).map(p=>p.x+','+p.y).join('L');
    const paint=l.schematic?'stroke-dasharray="5 6" stroke="#486963"':'stroke="#345daf" stroke-linejoin="round"';
    return '<path d="M'+d+'" '+paint+' stroke-width="2.5" fill="none"/>';
  }).join('');
  const numbers=new Map(mapNodes(route).map((node,i)=>[node.stop,i+1]));
  const badges=groups.map(m=>{
    const n=m.visits.sort((a,b)=>a-b).map(i=>numbers.get(i)!);
    const label=n.length<=3?n.join('·'):n[0]+' +'+(n.length-1);
    const w=Math.max(32,label.length*9+16);
    return {...m,n,label,w};
  });
  const dots=badges.map(m=>{
    const {n,label,w}=m;
    // Enlarge the interactive glyph around its anchor on narrow screens
    // only when it will still fit beside the compass and adjacent numbers.
    const room=jump&&Math.min(m.cx,width-m.cx)>=w*.85&&(m.cx+w*.85<520||m.cy>68)&&
      !badges.some(p=>p!==m&&Math.abs(p.cx-m.cx)<(p.w+w)*.85&&Math.abs(p.cy-m.cy)<53);
    const shape=`<g transform="translate(${m.cx} ${m.cy})"><title>第 ${n.join('、')} 站</title>
      <g${room?' class="tap-pin"':''}>
      <rect x="-${w/2}" y="-15" width="${w}" height="30" rx="15" stroke="white" stroke-width="2"
        fill="${n[0]===1?'#b9431e':'#1d3636'}"/>
      <text x="0" y="5" text-anchor="middle" fill="white" font-size="14" font-weight="650">${label}</text></g></g>`;
    return visitLink(shape,m.visits[0],jump);
  }).join('');
  const gaps=routeLegs(route).length-new Set(paths.filter(p=>!p.partial).map(p=>p.leg)).size;
  const note=(missing.length?' · '+missing.length+' 站仅列于清单':'')+(gaps?' · '+gaps+(paths.some(p=>p.partial)?' 段轨迹不完整':' 段暂无轨迹'):'');
  return `<div class="locator">
    <svg role="${jump?'group':'img'}" viewBox="0 0 ${width} ${height}" aria-label="${route.itinerary?.view==='overview'?'全程':'当日'}路线位置示意，数字对应停靠顺序">
      <rect width="100%" height="100%" fill="#eff4f0"/>
      <path stroke="#dbe6dd" stroke-width="1" d="M0 60H552 M0 120H552 M0 180H552 M92 0V238 M184 0V238 M276 0V238 M368 0V238 M460 0V238"/>
      <g fill="#49655c"><text x="529" y="22" font-size="12" text-anchor="middle">N</text><path d="M529 26l5 14-5-3-5 3Z"/></g>
      ${path}${pointers}${dots}
    </svg>
    <small>${paths.some(p=>!p.schematic&&!p.railway)?'实线为已核实的路线 · ':paths.some(p=>p.railway)?'实线为铁路走向 · ':''}${paths.some(p=>p.mode==='flight')?'虚线为航班示意':'地点位置'} · ${jump?'点编号查看安排':'按停靠顺序编号'}${note}　${references}${airportCredit}<a href="https://www.openstreetmap.org/copyright" rel="noreferrer">© OpenStreetMap</a> / <a href="https://www.wikidata.org/" rel="noreferrer">Wikidata</a>${attribution}${directory}</small>
  </div>`;
}
