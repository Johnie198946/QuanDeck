// Pure calculations shared by the desktop trip audit and the editable day.
// Calendar dates and clocks are local to the place. Never substitute the
// computer's day for an undated trip, or infer travel times from coordinates.
const timeRE=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const isClock=v=>typeof v==='string'&&timeRE.test(v);
const minute=t=>isClock(t)?Number(t.slice(0,2))*60+Number(t.slice(-2)):NaN;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
const md=v=>typeof v==='string'&&v.length===5&&day('2000-'+v);
const inside=(date,a,b)=>a<=b?date>=a&&date<=b:date>=a||date<=b;
const positive=v=>Number.isInteger(v)&&v>0&&v<1440;
const period=(list,date)=>day(date)?list?.find(row=>inside(date.slice(5),row.from,row.to)):undefined;
const isList=(v,n)=>Array.isArray(v)&&v.length>0&&v.length<=n;
const dateSpan=(a,b)=>day(a)&&day(b)&&b>=a;
const stamp=now=>Math.floor((now??Date.now())/1000);

// The intake form and the planning audit must agree about days off, days
// reserved for one stop and minimum durations. A minimum is never a date.
export function durationRole(before,after){
  const prefix=before.split(/[，,；;。!！?？\n]/u).at(-1).trimEnd();
  if(/^(?:的)?(?:年[休]?假|调休|事假|假期?用|病假|假(?:$|[，,。；;]))/u.test(after.trimStart())||
    /(?:请|请假|休年假|年假|调休|其中|留|留出|留给|抽|抽出|用|拿出|花|住|停留|空出|占用|加|多|提前|最多|不超过)(?:个|大约|约|至少|最少)?\s*$/u.test(prefix))return 'part';
  if(/(?:至少|最少|不少于|不低于|起码)$/u.test(prefix))
    return /^(?:用来|购物|逛|泡温泉|看雪|滑雪|留给|用于|拍照|拍车)/u.test(after.trimStart())?'part':'minimum';
  return /少(?:个|大约|约)?$/u.test(prefix)?'part':'duration';
}

// One rule for the Agent prompt, provisional services and user edits.
// Walking, station changes, luggage and buying tickets consume real time.
// Only time actually spent ready at the gate can count towards the buffer.
export const routePriorities=[
  '先分天，再串联。只问一个城市或几天时只排这一段，整趟天数是上限。以落地机场为起点，按实际交通由近到远分配连续几天，尽量一个城市玩完再去下一个。机场不明时按已知入口暂排，标明假设。用户最新更正、指定日期和顺序、已订及锁定项优先。收藏顺序、地点库命中顺序和直线距离不能当成交通顺序。',
  '先把想去的地方和符合需求的顺路推荐排满每天的可用时段。优先必去，再放收藏和推荐，遵守不推荐、只用清单、留白和慢游要求。装不下时逐项列出未排入的地方、原因和取舍，超过总天数或返程期限时明确提示超期、差几天和可删减项。不要擅自延长、删掉必去或硬塞。',
  '只有用户确认全部日程后才串联整趟，按返回时间倒推住宿与接驳。同城进出优先形成环线，异地进出尽量单向。比较正反方向和不同进出通道，少走回头路。回到起点不等于成环。优先减少重复长途、最累一天的移动、换乘次数和换宿。必要的短支线以沿途枢纽往返，写明理由，回来继续前进。若只能折返，说明限制与取舍。',
  '按指定出行方式逐段核对。公共交通要列出换乘站、换乘次数和门到门耗时，算上步行、寄存取行李、候车、首末班、季节停运、船班与住宿接送。比较当天还剩多少可游玩时间。长途或多次换乘先试沿线拆段、换方向或减点，仍占大半天则标为移动日，只留轻松活动。未经核实的时间标为估算或待核。'
].join('');

// Shared by chat, project planning, segmented drafts and corrective reviews.
export const flightTimingGuide='用户指定的航班和时段优先。去程可以赶，假前下班就走时从实际下班地点算到登机，计入跨境、末班、步行、取票、值机和安检。航班至少留 90 分钟，按机场要求从严。用两地当地日期时间检查跨夜，落地再算入境、取行李、首班车、到住宿区的接驳。粗排入住默认日本 15:00，其他地区 12:00，已知酒店政策或用户指定时间优先。到早先寄存行李、就近活动或休息，不假设可提前入住，晚到核对最晚入住和末班。返程优先最后一天下午出发、傍晚或晚上较早到家，给休息留时间。把落地后的取行李、过关和回家交通也算进来，不能只看起飞时间或最低票价。未知接驳留出余量，不能保证赶上。';
export const travelPace=routePriorities+'根据本轮要求、已选地点和项目记忆就近安排，预留锁定项和返程时间。尊重指定先后、必须体验与整天要求。同一片区连着玩，走完一片再往前走，不走回头路，不为凑数绕道。每天只安排一到两个主景点，其余仅限顺路短停。给每处留足游玩、餐食和交通时间，装不下先移走次要点，不压缩主要体验。时间不足时宁可少排次要点，转场日可只做必要移动。同一城市按几天的重点选一个就近且接驳方便的街区或车站连住，除非用户指定，不逐日换住处。重要乘车点如新干线、特急、长途巴士、末班和船班，扣除步行、取票、寄存和站内换乘后，建议提前 30 分钟到，不能低于 15 分钟。标明建议到站时间，来不及就换班或减点。普通地铁、随到随走的公交和临时打车要计入等候和换乘，区别于预约接车。'+flightTimingGuide+'衔接看出行当天的时刻表，Google Maps 优先，缺班次再查运营方。无依据的只给时间窗口。';

// Draft planning assumptions only. A named property's policy always wins.
export const checkInHour=area=>/日本|Japan|京都|大阪|东京|北海道|冲绳|名古屋|福冈|札幌|神户|奈良|金泽|横滨/i.test(area)?15:12;
const urbanRail=/地铁|地鐵|地下鉄|市内电车|轻轨|轻铁|每.{1,6}分钟一班|metro|subway|tram/i;
export const airportArrival=title=>/入境|过关|通关|海关|清关|行李提取|(?:领|提|拿|取).{0,3}行李|immigration|baggage claim/i.test(title);
export const metroTransfer=title=>/换乘|转乘|转入|乗換/.test(title)&&urbanRail.test(title);
export function reservedPickup(title='',detail=''){
  if(/自驾|随到随走|现场打车|临时打车|无需预约|不需预约|无需预订/.test(title+detail))return false;
  return /预约|预订|约好|定时|已约|接车|接送|送站|送迎|接机|包车/.test(title+' '+detail);
}

export function importantDeparture(mode,title='',detail='',fixed=false,before){
  if(!['train','bus','boat'].includes(mode))return false;
  const text=title+' '+detail;
  if(fixed||mode==='boat'||/新[幹干][線线]|特急|高[铁鐵]|動車|动车|长途|長途|城际|城際|高速|航站|机场|機場|空港|机场快线|首班|末班|终班|終班|指定席|已[购订]|预[订约]|預[訂約]|不[可能]改|shinkansen|skyliner|limited express|intercity|eurostar|tgv|\bice\b/i.test(text))return true;
  const metro=['walk','visit'].includes(before?.mode)&&metroTransfer(before.title);
  return mode==='train'&&!urbanRail.test(text)&&!metro;
}

export function departureWindow(before,after){
  const from=before?.mode,to=after?.mode;
  const empty={minimum:0,goal:0,important:false,credit:0};
  if(!['train','flight','boat','bus','car'].includes(to))return empty;
  if(from===to&&/同车直通|无需换车|无需下车|直通运转/.test(after.detail))return empty;
  // A bus after disembarkation needs pier-to-stop time even when the
  // suggestion omits the headway or the name of the regional service.
  // A metro transfer may be named only in the previous row. Never pass its
  // label to an unrelated intercity departure or a booked train.
  const important=from==='boat'&&to==='bus'||importantDeparture(to,after.title,after.detail,after.fixed,before);
  const flight=from==='flight'||to==='flight';
  if(!flight&&!after.fixed&&to==='car'&&!reservedPickup(after.title,after.detail)&&
    /自驾|租车自[驾駕]|随到随走/.test(after.title))return empty;
  const pickup=to==='car'&&(after.fixed||reservedPickup(after.title,after.detail)||!/现场打车|临时打车|随叫随走/.test(after.title));
  const minimum=flight?90:important||pickup||!['walk','bike','visit'].includes(from)?15:10;
  const goal=important&&!flight?30:minimum;
  const credit=Math.max(0,Math.min(goal,before?.credit||0));
  return {minimum:minimum-Math.min(credit,minimum),goal:goal-credit,important:important&&!flight,credit};
}

export function currentTiming(timing,now){
  if(!Number.isSafeInteger(timing?.checked))return;
  const age=stamp(now)-timing.checked;
  return age>=-300&&age<=90*86400?timing:undefined;
}

// Review-only data. An invalid extension loses just the extension. Copy
// known fields only. Do not pass a server object straight into an Agent turn.
export function readTiming(input,url,plain,now){
  if(!currentTiming(input,now))return;
  const out={checked:input.checked};
  const ref=s=>typeof s==='string'&&s.startsWith('https://')&&url(s);
  const label=(s,n=32)=>typeof s==='string'&&s===plain(s,n)&&s;
  const {visit,gate,access,notice,sailing}=input;
  if(visit){
    const {low,high,scope,source}=visit;
    if(!positive(low)||!positive(high)||low>high||!label(scope)||!ref(source))return;
    out.visit={low,high,scope,source:ref(source)};
  }
  if(access){
    if(!isList(access,4))return;
    out.access=[];
    for(const a of access){
      if(!a||!label(a.from)||!label(a.to)||a.from===a.to||!positive(a.minutes)||
        !['train','bus','walk','boat','car'].includes(a.mode)||!ref(a.source)||a.line!=null&&!label(a.line))return;
      out.access.push({from:a.from,to:a.to,minutes:a.minutes,mode:a.mode,source:ref(a.source),...a.line&&{line:a.line}});
    }
  }
  if(notice){
    const {from,to,text,source}=notice;
    if(!dateSpan(from,to)||!label(text,108)||!ref(source))return;
    out.notice={from,to,text,source:ref(source)};
  }
  if(gate&&sailing)return;
  for(const [key,rules] of [['gate',gate],['sailing',sailing]]){
    if(!rules)continue;
    const {scope,source,periods,closed=[]}=rules;
    if(!label(scope)||!ref(source)||!isList(periods,12)||!Array.isArray(closed)||closed.length>31||!closed.every(md))return;
    const checked=[];
    for(const r of periods){
      if(!r||!md(r.from)||!md(r.to)||checked.some(p=>inside(r.from,p.from,p.to)||inside(p.from,r.from,r.to)))return;
      const {from,to}=r;
      if(key==='gate'){
        const {open,close,last,cutoff}=r;
        if(!isClock(open)||!isClock(close)||open>=close)return;
        if((last!=null||cutoff!=null)&&(!isClock(last)||last<open||last>close||!['entry','ticket'].includes(cutoff)))return;
        checked.push({from,to,open,close,...last&&{last,cutoff}});
      }else{
        if(!isList(r.departures,36)||!r.departures.every((v,i,a)=>isClock(v)&&(!i||a[i-1]<v)))return;
        checked.push({from,to,departures:[...r.departures]});
      }
    }
    out[key]={scope,source:ref(source),periods:checked,closed:[...closed]};
  }
  if(Object.keys(out).length>1)return out;
}

export function timeRefs(timing){
  if(!timing)return [];
  return [...new Set([timing.visit,timing.gate,timing.sailing,timing.notice,...Array.isArray(timing.access)?timing.access:[]].flatMap(x=>x?.source?[x.source]:[]))];
}

export function timingOn(timing,date,now){
  // A stored note might predate the current schema. Validate again before
  // using it, even though new rows have also passed the native source gate.
  const t=readTiming(timing,s=>/^https:\/\/[^\s/@]+\.[^\s/@]+(?:\/[^\s]*)?$/u.test(s)&&s.length<=1200?s:'',
    (s,n)=>s.length<=n&&!/[\p{C}<>@{}]|(?:https?|file|data|javascript):/iu.test(s)?s:'',now);
  if(!t)return;
  if(!day(date))date='';
  const rule=t.gate||t.sailing;
  const notice=t.notice&&(!date||date>=t.notice.from&&date<=t.notice.to)?t.notice:undefined;
  const closed=!!(rule&&day(date)&&rule.closed.includes(date.slice(5)));
  const hours=!closed&&period(t.gate?.periods,date)||undefined;
  const departures=!closed&&period(t.sailing?.periods,date)?.departures||undefined;
  return {visit:t.visit,access:t.access,scope:rule?.scope,notice,closed,hours,departures,
    unresolved:!!rule&&!closed&&!hours&&!departures,undated:!date};
}

const modeLabel={walk:'步行',train:'铁路',bus:'巴士',car:'驾车',boat:'乘船'};
export function timeHints(timing,date='',now){
  const x=timingOn(timing,date,now);
  if(!x)return [];
  const {visit,access,scope,hours,closed,notice,departures}=x;
  const items=[];
  if(notice)items.push((!x.undated?'':notice.from+' 至 '+notice.to+' ')+notice.text);
  if(closed)items.push(scope+'当日例休');
  if(visit)items.push(visit.scope+'约 '+visit.low+(visit.low===visit.high?'':'–'+visit.high)+' 分钟');
  if(hours)items.push(scope+' '+hours.open+'–'+hours.close+(hours.last?'，'+hours.last+(hours.cutoff==='ticket'?' 停止发券':' 最后入场'):''));
  if(departures)items.push(scope+'常规末班 '+departures.at(-1)+'，当日运行待核');
  if(x.unresolved&&timing.gate){
    const rows=timing.gate.periods;
    const closes=[...new Set(rows.map(p=>p.close))].sort();
    items.push(scope+(closes.length>1?'按季节最早 ':'通常 ')+closes[0]+' 结束');
  }
  if(x.unresolved&&timing.sailing)items.push(scope+'班次按日期核对');
  for(const a of access||[])items.push(a.from+' → '+a.to+' '+modeLabel[a.mode]+(a.line?'（'+a.line+'）':'')+'约 '+a.minutes+' 分钟');
  return items;
}

export function fitsWindow(info,start,length){
  if(!info)return true;
  if(info.closed)return false;
  const h=info.hours;
  if(h&&(start<minute(h.open)||h.last&&start>minute(h.last)||start+length>minute(h.close)))return false;
  return !info.departures||info.departures.some(t=>minute(t)===start);
}

const fmt=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export function durationText(n){
  return n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':'');
}
export function stopKind(mode,category,title=''){
  if(mode&&mode!=='visit'||category==='transport')return 'road';
  if(category==='food'||/早餐|早饭|午餐|午饭|晚餐|晚饭|晚膳|用餐|吃饭|食堂|餐厅|餐馆/.test(title))return 'meal';
  if(category==='stay'||/入住|住宿|退房|办理入住|前台登记|回(?:到)?(?:酒店|旅馆|民宿)|check[- ]?in/i.test(title))return 'hotel';
  if(/^(?:候车|候机|等车|等候|换乘缓冲|同址机动时间|机动时间)/.test(title))return 'wait';
  return 'visit';
}

// Match a named deadline in the same clause. A time in a body, an old
// reservation, and the end of a lunch slot are not arrival deadlines.
export function serviceDeadline(kind,text){
  if(!['meal','hotel'].includes(kind)||typeof text!=='string')return;
  const service=kind==='meal'?/(?:入座|入席|到店|点餐|点单|用餐|供餐|晚餐|午餐|晚饭|午饭|开餐)/:/(?:入住|到店|抵店|抵达酒店|报到|前台|check[- ]?in)/i;
  const clock=/(?<!\d)((?:[01]?\d|2[0-3]):[0-5]\d)(?!\d)/;
  let found;
  for(const clause of text.slice(0,1800).normalize('NFKC').split(/[。，,；;\n!?！？]/)){
    if(kind==='hotel'&&/用餐|晚餐|晚饭|早餐|午餐|入座|入席|点餐|点单|开餐|供餐/.test(clause)||
      kind==='meal'&&/入住|前台|check[- ]?in/i.test(clause))continue;
    if(!service.test(clause)||/取消|放弃|无需|不必|不需要|不用|不须|不需|不再|未要求|无要求|不限|不一定|并非|不要|不考虑|能否|是否|吗|原定|已改|备选|待核|可能|如果|另选|原计划|尚未确定|还没定|退房|延迟到|不是|非必|无须|提醒|例如|不确定|不限制|不要求|不设|没有|可延后|无最晚|建议|预计/.test(clause))continue;
    const m=clock.exec(clause);
    if(!m||clock.test(clause.slice(m.index+m[0].length)))continue;
    const before=clause.slice(0,m.index).trim(),after=clause.slice(m.index+m[0].length).trim();
    if(!/(?:最迟|最晚|不晚于|限时至|截止|截止到|截止至|务必在|必须在|最晚到店|最晚入住|最晚入座|最后点餐|最后点单|停止点餐|停止接待|入住截止时间|入住截止|晚餐截止|点餐截止|入席截止)(?:时间)?\s*[:为是到]?$/.test(before)&&
       !/^(?:之?前(?:务必|必须)?(?:到店|入住|办理入住|入座|入席|点餐|点单|抵达酒店|报到)|(?:停止接待|停止点餐|最后点餐|截止|停止办理入住|停止办理|最后入住|停止入场|前$))/.test(after))continue;
    const at=minute(m[1].padStart(5,'0'));
    if(found==null||at<found)found=at;
  }
  return found;
}

const rideModes=['train','bus','flight','boat','car'];
const priority={late:0,tight:1,missing:2,note:3};
// Within warnings, a known five-minute margin is more urgent than a
// fifteen-minute one. Stay-length recommendations have no such deadline.
const slack=a=>a.level==='tight'&&a.delta<=0?-a.delta:1441;
const servicePair=(a,b)=>a==='meal'&&b==='hotel'||a==='hotel'&&b==='meal';
const realDuration=t=>Number.isInteger(t.start)&&t.start>=0&&t.start<1440&&positive(t.length)&&t.end<=1440;
// Explore only the reviewed, directed legs on the two venues. An exact
// named interchange is required: never bridge two stations by proximity,
// reverse a leg, count an unverified last mile or claim a timed connection.
const station=name=>typeof name==='string'?name.normalize('NFKC').replace(/\s+/g,''):'';
export function referenceTrip(from,to,now){
  const start=station(from.name),end=station(to.name);
  if(!start||!end||start===end||from.country&&to.country&&from.country!==to.country)return;
  const edges=[...timingOn(from.timing,'',now)?.access||[],...timingOn(to.timing,'',now)?.access||[]];
  if(!edges.length)return;
  const paths=[{at:start,minutes:0,legs:[],used:[start]}];
  let example;
  for(const path of paths){
    if(path.legs.length>=5)continue;
    for(const a of edges){
      const at=station(a.to),minutes=path.minutes+a.minutes;
      if(station(a.from)!==path.at||path.used.includes(at)||example&&minutes>=example.minutes)continue;
      const legs=[...path.legs,a];
      if(at===end){
        const timed=legs.some(e=>!['walk','car'].includes(e.mode));
        example={minutes,legs,timed,
          stops:[legs[0].from,...legs.map(e=>e.to)],
          text:legs.map(e=>modeLabel[e.mode]+(e.line?'（'+e.line+'）':'')+' '+e.minutes+' 分钟').join(' + ')};
      }else paths.push({at,minutes,legs,used:[...path.used,at]});
    }
  }
  return example;
}
function checkVisit(st,info,add){
  if(!info)return;
  const {hours:h,departures,closed,scope,visit,notice}=info;
  const {start,end,title}=st;
  if(notice)add('notice','note',st,(info.undated?notice.from+' 至 '+notice.to+' ':'')+notice.text);
  if(info.unresolved)add('calendar','missing',st,title+' · '+(info.undated?'选定日期后核对':'还需核对当日')+scope+'时间。');
  if(closed)add('closed','late',st,title+' · '+scope+'当日例休，建议换一天。');
  else if(h){
    const first=minute(h.open),last=minute(h.last),finish=minute(h.close);
    if(start<first)add('early','late',st,title+' · '+scope+' '+h.open+' 开放，早了 '+(first-start)+' 分钟。',first-start);
    else if(start>last)add('cutoff','late',st,title+' · '+h.last+(h.cutoff==='ticket'?' 停止发券':' 最后入场')+'，晚了 '+(start-last)+' 分钟。',start-last);
    else if(end>finish)add('close','late',st,title+' · '+scope+' '+h.close+' 结束，超出 '+(end-finish)+' 分钟。',end-finish);
  }
  if(departures){
    const choice=departures.find(t=>minute(t)>=start);
    if(!choice)add('last','late',st,title+' · 常规末班 '+departures.at(-1)+'，晚了 '+(start-minute(departures.at(-1)))+' 分钟。');
    else if(minute(choice)!==start)add('departure','tight',st,title+' · 下一班参考时间 '+choice+'，需等 '+(minute(choice)-start)+' 分钟。');
  }
  if(visit&&st.length<visit.low)add('short','tight',st,title+' · '+visit.scope+'建议至少留 '+durationText(visit.low)+'，还差 '+(visit.low-st.length)+' 分钟。',visit.low-st.length);
}

// The calendar, inline editor and draft audit project the same sequence.
// Missing transport is never zero minutes. No blanket assumption about
// mealtimes, hotel policies, time zones or the user's available day length.
export function dayTiming(stops,date='',now,prior){
  const blocks=[],alerts=[];
  const minutes={road:0,visit:0,meal:0,hotel:0,wait:0,gap:0};
  let first=1440,end=0,previous,occupied,missingTimes=0,unlinked=0,reference=0,buffers=0;
  const add=(code,level,st,text,delta,from,path)=>alerts.push({code,level,id:st.id,text,delta,from,...path&&{path}});
  for(const raw of stops){
    const kind=stopKind(raw.mode,raw.category,raw.title);
    const st={...raw,kind,start:minute(raw.at)};
    st.end=st.start+st.length;
    if(st.pending||!realDuration(st)){
      missingTimes++;
      previous=undefined;
      add('untimed','missing',st,st.title+(st.pending?' · 实际抵达时间待核。':' · 时间待定。'));
      continue;
    }
    first=Math.min(first,st.start);
    if(occupied&&st.start<end){
      const overlap=end-st.start;
      add('overlap','late',st,occupied.title+'结束后再去'+st.title+'，会晚 '+overlap+' 分钟。',overlap,occupied.id);
    }
    if(occupied&&st.start>end)minutes.gap+=st.start-end;
    if(st.end>end){end=st.end;occupied=st}
    minutes[kind]+=st.length;
    if(kind==='road'&&st.reference)reference++;
    const block={id:st.id,title:st.title,kind,start:st.start,end:st.end};
    blocks.push(block);
    if(kind!=='road'){
      checkVisit(st,timingOn(st.timing,date,now),add);
      const limit=serviceDeadline(kind,st.title+'。'+(st.detail||''));
      if(limit!=null){
        const slip=st.start-limit;
        const target=kind==='meal'?'用餐':'入住';
        if(slip>0)add('deadline','late',st,st.title+' · '+fmt(limit)+' 前'+target+'，晚了 '+slip+' 分钟。',slip);
        else if(slip>=-15){
          // Generic “dinner” and “check in” have no resolved door-to-door
          // route. The interval between them and the deadline margin differ.
          const pair=previous&&servicePair(previous.kind,kind)&&st.start>=previous.end&&
            (!previous.place||!st.place);
          const lead=pair?previous.title+' → '+st.title+' 间隔 '+durationText(st.start-previous.end)+'，路程待核。':st.title+' · ';
          add('deadline','tight',st,lead+'距 '+fmt(limit)+' '+target+'截止仅余 '+(-slip)+' 分钟。',slip,pair?previous.id:undefined);
        }
      }
    }
    // A new day resolves a same-day clash, but never supplies an overnight
    // transfer. A confirmed hotel or an intervening ride breaks the pair.
    if(raw===stops[0]&&prior?.place&&st.place&&prior.place!==st.place&&
      kind==='visit'&&stopKind(prior.mode,prior.category,prior.title)==='visit'&&!prior.pending&&
      isClock(prior.at)&&positive(prior.length)&&minute(prior.at)+prior.length<=1440){
      const path=referenceTrip({...prior,name:prior.name||prior.title},{...st,name:st.name||st.title},now);
      if(path){
        unlinked++;
        add('overnight','missing',st,'前一天的'+prior.title+' → '+st.title+'，'+
          (path.stops.length>2?'经'+path.stops.slice(1,-1).join('、'):'')+'移动约 '+durationText(path.minutes)+
          (prior.viaService?'，未计餐宿绕行。':'。')+'住宿地点和次日出发时间待核。',undefined,prior.id);
      }
    }
    if(previous){
      const gap=st.start-previous.end;
      const buffer=Number.isInteger(st.margin)&&st.margin>0?st.margin:0;
      const left=gap-buffer;
      buffers+=Math.min(buffer,Math.max(gap,0));
      const goal=Number.isInteger(st.goal)&&st.goal>buffer?st.goal:buffer&&buffer+10;
      if(gap>=0&&gap<goal){
        const target=st.mode==='flight'?'登机':'接驳';
        const wording=st.goal>buffer?('建议提前 30 分钟到站，至少 15 分钟。'+
          (left<0?'距底线还差 '+(-left):'距建议还差 '+(goal-gap))+' 分钟。'):
          target+'预留 '+buffer+' 分钟，'+(left<0?'还差 '+(-left):'仅余 '+left)+' 分钟。';
        add('connect',left<0?'late':'tight',st,fmt(st.start)+' '+st.title+' · '+wording,-left,previous.id);
      }
      const direct=st.place&&previous.place&&st.place!==previous.place&&kind!=='road'&&previous.kind!=='road'&&kind!=='wait'&&previous.kind!=='wait';
      if(direct&&gap>=0){
        const path=referenceTrip({...previous,name:previous.name||previous.title},{...st,name:st.name||st.title},now);
        if(path){
          const left=gap-path.minutes;
          const short=left<0?'比间隔多 '+durationText(-left):'扣除后余 '+durationText(left);
          const kind=path.legs.length===1?modeLabel[path.legs[0].mode]:'移动';
          const detail=path.stops.join(' → ')+' '+kind+'约 '+durationText(path.minutes)+'，'+short+'。';
          if(path.timed)unlinked++;
          add('access',left<0?'late':left<10?'tight':path.timed?'missing':'note',st,detail+
            (path.timed?'未计等车和换乘，班次待核。':''),-left,previous.id,path);
        }else{
          unlinked++;
          add('route','missing',st,previous.title+' → '+st.title+' 间隔 '+durationText(gap)+'，路程待核。',undefined,previous.id);
        }
      }else if(gap>=0&&['meal','hotel'].includes(kind)&&gap<10&&previous.kind==='road'&&rideModes.includes(previous.mode)){
        add('arrival','tight',st,previous.title+'后仅留 '+gap+' 分钟，确认到'+st.title+'的路程。',undefined,previous.id);
      }
    }
    previous=st;
  }
  alerts.sort((a,b)=>priority[a.level]-priority[b.level]||slack(a)-slack(b));
  return {blocks,alerts,minutes,first:blocks.length?first:0,end,missingTimes,unlinked,reference,buffers};
}
