// Only the new, uncommitted draft may move. A schedule, a service time or
// a booked stop is an anchor. No source or clock is inferred from a place.
import {buffer} from './travel-connections.mjs';
import {airportArrival,checkInHour,stopKind,reservedPickup,importantDeparture} from './travel-timing.mjs';

const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const len=e=>minute(e[1])-minute(e[0]);
const words=s=>typeof s==='string'?s.trim().replace(/\s+/g,' ').slice(0,88):'';
const generic=/待[定选查]|未[定选]|稍后|视情况|^无$|^市区$|^当地$|^酒店$|^住宿区?$|^住宿区域$|^市中心$|^车站附近$|^景区周边$/;
const operations=/行李|寄存|候车|值机|安检|出境|入境|手续|换乘|办理|检票|购票|取票|整理|退房|休息|休整|返回住处|回到住处|接驳|等车|候机|机动时间/;
const explicit=/已[订购约]|固定|预[约订]|锁定|不可改|指定时间|开门|开馆|闭馆|营业时间|截止|末班|首班|[0-9]{1,2}[:：][0-9]{2}/;
const hotel=/入住|住宿|住店|前台登记|check[- ]?in/i;
const nightTransit=/夜宿(?:车上|机上|船上)|夜间巴士|夜行(?:车|列车|巴士)|过夜(?:航班|列车|船班)|机上过夜|不住宿/;
const main=e=>e[2]==='visit'&&stopKind('visit','',e[3])==='visit'&&!operations.test(e[3])&&!hotel.test(e[3]);
export function dayCapacity(day){
  const visits=day.events.filter(main);
  if(visits.length>5||visits.length>1&&visits.reduce((n,e)=>n+len(e),0)>480)
    return '游览时间过满';
  if(visits.filter(e=>len(e)>=60).length>2)return '超过两个主要停留';
}
// Ask once for a useful local day if the draft is essentially empty.
// A transfer, an anchor or an explicitly short day is a valid plan.
export function sparseDay(day,material){
  if(!material.fillMinutes||material.scheduled.some(r=>r[0]===day.n)||
    day.events.some(e=>e[2]==='flight'||e[8]||e[9]&&e[9]!=='plan'||
      /转场|返程|休养|疗养|休整日|自由活动日|泡汤日|整日|全天|休息日/.test(e[3]))||
    day.events.filter(e=>!['visit','meal','walk'].includes(e[2])).reduce((n,e)=>n+len(e),0)>=120)return false;
  const visits=day.events.filter(main);
  return visits.reduce((n,e)=>n+len(e),0)<material.fillMinutes;
}
const protectedRow=(e,n,scheduled,request)=>!!e[8]||!!e[9]&&e[9]!=='plan'||
  explicit.test(e.slice(3,7).join(' '))||request.includes(e[0])||request.includes(e[1])||
  scheduled.some(r=>r[0]===n&&(r[4]===e[3]||r[6]&&r[6]===e[5]||r[1]===e[0]));
const rail=(e,before)=>importantDeparture(e[2],e[3],e[6],false,{mode:before?.[2],title:before?.[3]});

// Automatic repair is not permission to remove a user-specified stop, move
// a reservation or substitute one endpoint for another. Generic windows can
// change. A repair violating an anchor is discarded before any writeback.
export function keepsDraftAnchors(original,corrected,material,request){
  return original.every((day,i)=>{
    const rows=corrected[i]?.events;
    if(!rows||corrected[i].n!==day.n)return false;
    let cursor=0;
    for(const e of day.events){
      const fixed=protectedRow(e,day.n,material.scheduled,request);
      const named=[e[3],e[5]].some(s=>typeof s==='string'&&s.length>=2&&request.includes(s));
      if(!fixed&&!named)continue;
      const pos=rows.findIndex((row,k)=>k>=cursor&&(fixed?
        e.slice(0,6).every((v,j)=>v===row[j]):
        row[3]===e[3]||e[5]&&row[5]===e[5]));
      if(pos<0)return false;
      cursor=pos+1;
    }
    return true;
  });
}

// Distinct stops don't share a doorstep. Reserve a provisional window even
// without coordinates. It is never recorded as a verified journey time.
function margin(rows,i,preferred){
  const e=rows[i],prev=rows[i-1];
  if(!prev)return 0;
  if(['visit','meal'].includes(e[2])&&['visit','meal'].includes(prev[2])&&
    (e[7]&&prev[7]&&e[7]!==prev[7]||e[5]&&prev[5]&&e[5]!==prev[5]))return 15;
  const wait=buffer(prev,e,preferred);
  if(!['train','bus','car','boat'].includes(e[2]))return wait;
  let arrival=0;
  for(let j=i-1;j>=0;j--){
    const p=rows[j];
    if(p[2]==='flight'){
      // Match onward(): the landing allowance is a minimum, not spare
      // time. Keep a further ten minutes for an ordinary onward ride.
      const slack=preferred&&!rail(e,prev)?10:0;
      return Math.max(wait,90-arrival)+slack;
    }
    if(!['visit','meal','walk'].includes(p[2])||len(p)>90)return wait;
    if(p[2]==='visit'&&airportArrival(p[3]))arrival+=len(p);
  }
  return wait;
}

// Compute latest feasible starts backwards from every fixed arrival. Choose
// the closest original start forwards. A failed solve never mutates the day.
// Try preferred platform margins, then actual minimums, without shortening
// a stop or a journey to make it fit.
function fit(events,anchors,preferred){
  const last=[],start=[],gap=events.map((_,i)=>margin(events,i,preferred));
  for(let i=events.length-1;i>=0;i--){
    const e=events[i],at=minute(e[0]);
    const limit=i===events.length-1?1439:last[i+1]-gap[i+1];
    last[i]=limit-len(e);
    if(anchors[i]){
      if(last[i]<at)return;
      last[i]=at;
    }
  }
  for(const [i,e] of events.entries()){
    const at=minute(e[0]);
    const earliest=Math.max(i?start[i-1]+len(events[i-1])+gap[i]:0,
      anchors[i]?at:Math.min(at,360));
    start[i]=Math.max(earliest,Math.min(at,last[i]));
    if(start[i]>last[i]||Math.abs(start[i]-at)>90)return;
  }
  return start;
}

function fitDay(day,scheduled,request){
  const {events,n}=day;
  const pinned=events.map((e,k)=>protectedRow(e,n,scheduled,request)||
    e[2]==='flight'||e[2]==='boat'||rail(e,events[k-1])||
    e[2]==='bus'&&!/市内公交|随到随走|每.{1,6}分钟一班/.test(e[3]+' '+e[6])||
    e[2]==='car'&&reservedPickup(e[3],e[6])||
    e[2]==='visit'&&hotel.test(e[3]));
  const starts=fit(events,pinned,true)||fit(events,pinned,false);
  if(starts){
    events.forEach((e,i)=>{
      const end=starts[i]+len(e);
      e[0]=clock(starts[i]);
      e[1]=clock(end);
    });
    return;
  }
  for(let i=1;i<events.length;i++){
    const row=events[i],prev=events[i-1];
    const gap=minute(row[0])-minute(prev[1]),min=margin(events,i,false);
    if(gap<min)return '第 '+n+' 天「'+prev[3]+'」与「'+row[3]+'」之间还差 '+(min-gap)+' 分钟。';
  }
}

function overnight(day,previous,{planning,scheduled,shape},request){
  const {n,events}=day;
  const base=words(day.base),city=words(day.nightCity)||(base.includes('·')?base.split('·')[0]:'');
  const usable=s=>s&&!generic.test(s);
  const last=events.at(-1);
  if(planning.ownStay||nightTransit.test(base+' '+last[3])||
    n>=planning.total&&(generic.test(base)||/返程|回家|到家|返回家中|回国|返家/.test(base+' '+last[3])||last[2]==='flight')){
    day.base='';
    return;
  }
  if(n>=planning.total)return;
  const booked=events.find(e=>e[2]==='visit'&&hotel.test(e[3])&&protectedRow(e,n,scheduled,request));
  const specified=booked||scheduled.some(r=>r[0]===n&&hotel.test(r[4]))||
    /换(?:住处|住宿|酒店|旅馆|地方)|分开住|分别住|指定住宿|住不同|(?:订了|已订).{0,6}(?:酒店|旅馆)|(?:第二|次|另|第.{1,3})晚.{0,5}住/.test(request.replace(/(?:不要|不用|不想|不|少|避免|别)换(?:住处|住宿|酒店|旅馆|地方)/g,''))||
    (usable(base)&&request.includes(base.split('·').at(-1))&&/(?:要住|住在|必须住|指定住|住到)/.test(request));
  const prior=words(previous?.base);
  // A separate city label is used only within this generation. Persist a
  // single readable district in the existing advice.base field.
  const sameCity=city&&prior&&(city===words(previous.nightCity)||prior===city||prior.startsWith(city+'·')||prior.startsWith(city+'市')||prior.startsWith(city+'站'));
  const focus=events.filter(main).sort((a,b)=>len(b)-len(a))[0];
  const name=words(focus?.[5])||words(shape.places.find(p=>p[0]===focus?.[7])?.[1])||
    (/公园|[寺站館馆塔湖山滩港]$|古街|广场|景区/.test(focus?.[3])?words(focus[3]):'');
  const lodging=events.find(e=>e[2]==='visit'&&hotel.test(e[3])&&usable(words(e[5])));
  const area=words(day.focusArea);
  const concrete=usable(base)&&base!==city&&base!==planning.area&&!generic.test(base.split('·').at(-1));
  const arrival=events.findLast(e=>['train','bus','boat'].includes(e[2])&&len(e)>=60&&
    usable(words(e[5]))&&/[站駅港]|码头|车场|バスセンター/.test(e[5]));
  const near=usable(area)&&area!==city?area:arrival&&events.indexOf(arrival)>events.indexOf(focus)?
    words(arrival[5]):usable(name)&&name!==city?name:'';
  const fallback=near?near+(/一带|周边|附近|街区|片区|城区/.test(near)?'':'一带'):'';
  const chosen=sameCity&&!specified&&usable(prior)?prior:
    booked&&usable(words(booked[5]))?words(booked[5]):concrete?base:
    lodging?words(lodging[5]):fallback;
  if(chosen)day.base=city&&!chosen.includes(city)&&!(specified&&/酒店|旅馆|民宿|饭店|宾馆|旅店|hotel|inn/i.test(chosen))?city+'·'+chosen:chosen;
  else day.base='';
  if(sameCity&&!specified&&chosen===prior&&prior!==base&&usable(base)){
    const old=base.split('·').at(-1);
    for(const e of events){
      if(!hotel.test(e[3])||e[7]||protectedRow(e,n,scheduled,request))continue;
      if(e[5]===base||e[5]===old)e[5]=prior;
      if(old.length>=2&&e[3].includes(old))e[3]=e[3].replace(old,prior.split('·').at(-1));
    }
  }
  // Don't turn a provisional early arrival into a guarantee that the room
  // or luggage service is available. Respect a property-specific exception.
  const local=words(day.nightCountry)||city+' '+planning.area;
  for(const e of events){
    if(e[2]!=='visit'||!/入住|check[- ]?in/i.test(e[3]))continue;
    const stated=words(e[6]).match(/(?:酒店规定|最早|可于|自|从|入住时间为?)?([01]?\d|2[0-3])[:：]([0-5]\d)\s*(?:之?后|起|开始|可|允许){0,2}(?:办理)?入住/);
    const policy=stated?stated[1].padStart(2,'0')+':'+stated[2]:checkInHour(local)+':00';
    if(e[0]>=policy||
       /行李|寄存|等候|询问|不入住|(?<!不|未|无|没)(?:可|允许)提前入住/.test(e[3]+' '+e[6])||
       protectedRow(stated?e.map((v,i)=>i===6?words(v).replace(stated[0],''):v):e,n,scheduled,request))continue;
    e[3]='抵达住宿区，安排寄存';
    e[6]='先预留行李寄存时间，约 '+policy+' 后入住，具体以酒店政策为准。';
  }
}

// Preserve a real alternative if supplied. Without a timetable, use the
// existing airport arrival target as a cutoff, never invent a service.
function airportFallback({n,events},scheduled,request){
  const [ride,flight]=events.filter(e=>['train','bus','boat','flight'].includes(e[2]));
  if(flight?.[2]!=='flight'||!['train','bus'].includes(ride[2])||ride[11]||
    !/机场|空港|航站楼|airport/i.test(ride[3]+' '+ride[5])||
    /改乘|错过|取消|备选|停运|改为/.test(ride[3]+' '+ride[6])||
    protectedRow(ride,n,scheduled,request)||minute(flight[0])-minute(ride[1])<90)return;
  const fallback='若错过这班，改乘能在 '+ride[1]+' 前到机场的班次，否则优先直达机场，保留值机时间。';
  if((ride[6]||'').length+fallback.length<380)ride[6]=[ride[6],fallback].filter(Boolean).join(' ');
}

// If an optional stop has its own connecting legs the model must route it
// again. Don't delete legs locally, or join unrelated endpoints by guessing.
export function prepareDraft(batch,material,request){
  let prior=material.shape.days.at(-1),risk='';
  for(const d of batch){
    overnight(d,prior,material,request);
    const problem=fitDay(d,material.scheduled,request);
    if(!problem)airportFallback(d,material.scheduled,request);
    const stops=d.events.filter(main);
    if(!words(d.name))d.name=words(stops[0]?.[3])||words(d.events[0][3]);
    if(!risk&&problem)risk=problem;
    if(!risk&&!material.scheduled.some(r=>r[0]===d.n)){
      const names=stops.map(e=>words(e[5])||words(e[7])||words(e[3])).filter(Boolean);
      if(names.some((s,i)=>i>1&&s!==names[i-1]&&names.slice(0,i-1).includes(s))&&
         !/允许折返|往返游|回到.{0,6}(?:再游|再玩)|再去一次|再访|二刷/.test(request))
        risk='第 '+d.n+' 天重复折返，请就近串联并移走绕路的可选点。';
      const load=dayCapacity(d);
      if(!risk&&sparseDay(d,material))
        risk='第 '+d.n+' 天仍有大片空档。保留已排的体验，优先补入同城尚未安排的想去地点，再选符合偏好的顺路推荐，保留用餐、交通和休息时间。';
      if(load&&!/尽量多|多排|紧凑|特种兵/.test(request.replace(/(?:不要|尽量不|别|不)(?:多排|紧凑)/g,'')))
        risk='第 '+d.n+' 天'+load+'。保留指定点和必要衔接，减少可选点，不压缩游玩时长。';
      if(!d.base&&!material.planning.ownStay&&d.n<material.planning.total&&!nightTransit.test(d.events.at(-1)[3]))
        risk='第 '+d.n+' 天补上靠近当日重点的住宿街区或交通站。';
    }
    prior=d;
  }
  return risk;
}
