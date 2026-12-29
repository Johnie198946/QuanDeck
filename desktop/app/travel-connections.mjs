// Public, date-specific railway searches. Accept only visible, complete direct
// services. Never interpret a commuter pass, an IC discount, a fare for a
// different time, or a multi-train search result as this leg's ordinary fare.
import {terminalDescription,terminalStation} from './rail-stop-name.mjs';
import {departureWindow} from './travel-timing.mjs';
const minute=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?+s.slice(0,2)*60+ +s.slice(3):NaN;
const norm=s=>String(s||'').normalize('NFKC').trim();
const station=s=>norm(s).replace(/(?:駅|站)$/u,'').replace(/\s/g,'');
const endpoint=s=>station(s).replace(/^(?:JR|ＪＲ|モノレール)/,'');
const asMoney=s=>Number((s||'').replace(/,/g,''));
const seatTypes=/自由席|指定席|座席未指定|特別車両|グリーン車/;
const railMode=/新[幹干]線|新干线|shinkansen/i;
// Disambiguate co-located operators before the search. A platform at a
// different railway with the same station name cannot price the chosen ride.
const monorail=/モノレール|单轨|單軌|monorail/i;
const privateLine=/(?:京急|京成|京王|東急|東武|小田急|西武|阪急|阪神|名鉄|南海|近鉄|京阪|西鉄)/;
const operatorOf=text=>monorail.test(text)?'モノレール':/keikyu|京浜急行/i.test(text)?'京急':text.match(privateLine)?.[0];
const lineOK=(line,text)=>{
  if(/バス|航空|タクシー|徒歩|フェリー/.test(line))return false;
  if(railMode.test(text)!==railMode.test(line))return false;
  const carrier=operatorOf(text);
  if(carrier&&!line.includes(carrier))return false;
  return /JR|線|鉄道|電鉄|地下鉄|メトロ|モノレール|ライナー|急行|特急|快速|新幹線/.test(line);
};
const dayOf=(start,i)=>new Date(Date.parse(start+'T12:00Z')+i*86400000).toISOString().slice(0,10);

// Some shared terminals use different platforms and fares. The Agent may
// identify the operator in the directions to the station rather than the leg
// title. Extract a fixed operator name locally. Never send the directions.
function terminalOperator(row,previous){
  const from=endpoint(row[4]);
  const linked=['visit','walk'].includes(previous?.[2])&&endpoint(previous[5])===from&&
    minute(previous[1])<=minute(row[0])&&minute(row[0])-minute(previous[1])<=45;
  const evidence=[row[6],...(linked?[previous[3],previous[6]]:[])].filter(Boolean);
  const found=new Set();
  for(const candidate of evidence){
    for(const phrase of norm(candidate).split(/[。；;!?！？\n]/)){
      if(/不(?:走|乘|搭|坐|用|选|含|使用|要|是|建议)|勿|无需|并非|避免|错过|误乘|取消|停运|备选|替代|可改|改乘|另选|別途/.test(phrase))continue;
      if(monorail.test(phrase))found.add('モノレール');
      if(/京急|京浜急行|keikyu/i.test(phrase))found.add('京急');
    }
  }
  return found.size===1?[...found][0]:'';
}

export function stationQuery(row,day,normalize,places=[],departure='',previous){
  if(row?.[2]!=='train'||!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(minute(row[0]))||!Number.isFinite(minute(row[1])))return;
  // Do not send hotel names, contact details, remarks, IDs or arbitrary input.
  const terminals=[row[4],row[5]].map(terminalStation);
  if([row[4],row[5]].some((n,i)=>!terminals[i]&&terminalDescription(n)))return;
  const names=[row[4],row[5]].map((n,i)=>terminals[i]?.name||endpoint(normalize(n,places)));
  if(names[0]===names[1]||names.some(s=>!/^[一-鿿々ヶぁ-んァ-ヶー0-9]{1,18}$/u.test(s)||
    /酒店|餐厅|大厦|住所|ホテル|旅館|宿泊|待定|待查|未定|不明|住处|附近|民宿|我家|集合|预留|公司|自宅|^\d+$/.test(s)))return;
  const title=[row[3],row[4],row[5]].join(' ');
  const shared=names.some(s=>/^羽田空港第\dターミナル$/.test(s));
  const carrier=operatorOf(title)||(shared?terminalOperator(row,previous):'');
  const airportJR=terminals.some(t=>t?.operator==='JR');
  if(airportJR&&carrier)return;
  const text=carrier&&!operatorOf(title)?title+' '+carrier:title;
  const queries=names.map(s=>{
    if(!/^羽田空港第\dターミナル$/.test(s))return s;
    return carrier==='モノレール'?s+'(東京モノレール)':carrier==='京急'?s+'(京急)':s;
  });
  const [y,m,d]=day.split('-');
  const time=Number.isFinite(minute(departure))?minute(departure):Math.max(0,minute(row[0])-(/新[幹干]線|新干线|特急/.test(text)?4:0));
  const hh=String(Math.floor(time/60)).padStart(2,'0'),mm=String(time%60).padStart(2,'0');
  const params=new URLSearchParams({from:queries[0],to:queries[1],y,m,d,hh,m1:mm[0],m2:mm[1],type:'1',
    ticket:'normal',shin:'1',ex:'1',expkind:'1'});
  return {from:names[0],to:names[1],day,text,...(airportJR&&{airportJR}),url:'https://transit.yahoo.co.jp/search/result?'+params};
}

export function visibleText(doc){
  return norm(String(doc).replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&')).replace(/\s+/g,' ');
}
function matches(text,name,region,line){
  const token=station(text);
  if(token===name)return true;
  if(!token.startsWith(name+'(')||!token.endsWith(')'))return false;
  const extra=token.slice(name.length+1,-1);
  if(region&&extra===region)return true;
  const carrier=operatorOf(extra);
  return !!carrier&&(extra===carrier||extra==='東京モノレール')&&line.includes(carrier);
}
export function readRailChoices(html,query,points=[]){
  const text=visibleText(html);
  const date=text.match(/(?:1本前\s*)?(\d{4})年(\d{2})月(\d{2})日\([日月火水木金土]\)\s*\d\d:\d\d\s*出発/);
  if(!date||date.slice(1,4).join('-')!==query.day)return [];
  // A geocoder can return a region field. A separately resolved station
  // article may instead encode it as "同名駅 (○○県)". Only accept the exact
  // station title and an unambiguous prefecture, never infer from an address.
  const region=name=>{
    const found=new Set();
    for(const point of points||[]){
      if(endpoint(point.name)!==name)continue;
      if(point.region)found.add(point.region);
      const title=norm(point.matched).match(/^(.+駅)\s*\((東京都|大阪府|京都府|北海道|[\p{Script=Han}]{2,3}県)\)$/u);
      if(title&&endpoint(title[1])===name&&/^https:\/\/(?:ja\.wikipedia|www\.wikidata)\.org\/wiki\//.test(point.reference))found.add(title[2]);
    }
    return found.size===1?[...found][0]:undefined;
  };
  const a=region(query.from),b=region(query.to),found=[];
  for(const part of text.split(/ルート\s+\d+\s+(?=(?:[早楽安]\s+)*\d{2}:\d{2}\s*発)/).slice(1,8)){
    const head=part.match(/^(?:[早楽安]\s+)*(\d\d:\d\d)\s*発\s*→\s*(\d\d:\d\d)\s*着.{1,60}?乗換:\s*0\s*回\s*現金優先:\s*([\d,]+)\s*円/);
    if(!head)continue;
    const [,dep,arr,amount]=head,fare=asMoney(amount);
    if(!(minute(dep)<minute(arr))||!Number.isSafeInteger(fare)||fare<50||fare>100000)continue;
    const route=part.slice(head[0].length).split('カレンダーに登録').at(-1).trim();
    const board=route.match(/(\d\d:\d\d)\s*発\s+(\S{1,40})\s+時刻表.{0,28}?地図\s+(\S{1,38})/);
    const alight=route.match(/(\d\d:\d\d)\s*着\s+(\S{1,40})\s+時刻表/);
    if(!board||!alight||dep!==board[1]||arr!==alight[1])continue;
    const line=board[3];
    if(query.airportJR&&!/^JR/i.test(line))continue;
    if(!matches(board[2],query.from,a,line)||!matches(alight[2],query.to,b,line)||!lineOK(line,query.text))continue;
    if(found.some(s=>s.dep===dep&&s.arr===arr&&s.line===line))continue;
    const strip=route.slice(board.index,alight.index);
    const platform=strip.match(/\[発\]\s*([0-9A-Z-]{1,5})\s*番線/)?.[1]||'';
    const out=strip.match(/\[着\]\s*([0-9A-Z-]{1,5})\s*番線/)?.[1]||'';
    const seat=strip.match(seatTypes)?.[0]||'';
    const breakdown=part.match(/乗車券\s*([\d,]+)\s*円\s*特別料金\s*([\d,]+)\s*円/);
    if(breakdown&&asMoney(breakdown[1])+asMoney(breakdown[2])!==fare)continue;
    if(railMode.test(line)&&(!seat||!breakdown))continue;
    const base=breakdown?asMoney(breakdown[1]):fare;
    found.push({dep,arr,line,fare,base,extra:fare-base,seat,platform,out});
  }
  return found.sort((a,b)=>a.dep.localeCompare(b.dep));
}


// A search from the proposed departure hides earlier services even when the
// day has a multi-hour wait. Keep both results, never shorten a booked visit.
const clockText=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const fixedRide=e=>!['plan','reference'].includes(e?.[9])||/已购|已买票|已出票|已订|已预订|不可改|已锁定|指定时间|固定班次/.test(e[3]+e[6]);
function flexibleStop(e,stationName){
  if(e?.[2]!=='visit'||e[9]!=='plan'||minute(e[1])-minute(e[0])<150)return false;
  if(!/候车|等车|等候|等待|取暖|休息|避寒|午餐|用餐|站房|暖身/.test(e[3])||
    /拍摄|拍车|摄影|列车通过|已约|已订|已预订|固定|已购|购物|入浴|泡汤|体检|值机|登机|酒店休息/.test(e[3]+e[6]))return false;
  return !!stationName&&[e[4],e[5]].every(n=>endpoint(n)===endpoint(stationName));
}
function afterBreak(prev,row){
  if(fixedRide(row)||!flexibleStop(prev,row[4]))return;
  const activity=prev[3]+prev[6];
  const minBreak=/午餐|用餐|吃饭|进餐|晚餐/.test(activity)?75:30;
  // Do not suggest a morning ride that would eliminate the requested lunch.
  const meal=/午餐|午饭/.test(prev[3])?11*60:/晚餐|晚饭/.test(prev[3])?17*60:0;
  const leave=Math.max(minute(prev[0])+minBreak+15,meal&&meal+60);
  if(leave<=minute(row[0])-60)return clockText(leave);
}
export function shorterWait(events,{k,selected,options}){
  const ride=events[k],prev=events[k-1],next=events[k+1];
  if(!selected||fixedRide(ride))return;
  const start=afterBreak(prev,ride);
  const first=start&&options.find(t=>t.dep>=start&&minute(t.dep)<=minute(ride[0])-60&&minute(t.arr)<minute(ride[1]));
  if(first)return {title:prev[3],dep:first.dep,arr:first.arr,earlier:true};
  // Follow a short, unbooked walk or taxi. Do not assume that a fixed bus,
  // reserved transfer or an excursion to another location can be delayed.
  let stay=next,extra=0;
  if(!flexibleStop(stay,ride[5])){
    const queue=next?.[2]==='visit'&&next[9]==='plan'&&!fixedRide(next)&&minute(next[1])-minute(next[0])<=45&&
      /出站|等车|等候|等待|叫车/.test(next[3])&&endpoint(next[5])===endpoint(ride[5]);
    const leg=events[k+(queue?2:1)];
    stay=events[k+(queue?3:2)];
    if(!(leg?.[2]==='walk'||leg?.[2]==='car'&&/出租车|打车|计程车|タクシー/.test(leg[3]))||
      leg[9]!=='plan'||fixedRide(leg)||endpoint(leg[4])!==endpoint(ride[5])||!flexibleStop(stay,leg[5]))return;
    extra=minute(stay[0])-minute(ride[1]);
    if(!Number.isFinite(extra)||extra<0||extra>75)return;
  }
  const later=options.filter(t=>minute(t.dep)>=minute(ride[0])+60&&minute(t.arr)>=minute(ride[1])+45&&minute(stay[1])-minute(t.arr)-extra>=90);
  const last=later.at(-1);
  if(last)return {title:stay[3],dep:last.dep,arr:last.arr,earlier:false,transfer:extra>0};
}

// Fetch only station names, service day and departure window; never a user's text.
export async function datedRailSearch(days,start,places,normalize,read,signal,progress=()=>{}){
  const results=[],tasks=[];
  let extra=0;
  for(const [i,d] of days.entries())for(const [k,event] of (d.events||[]).entries()){
    if(event?.[2]!=='train'||tasks.length>=32)continue;
    const query=stationQuery(event,dayOf(start,i),normalize,places,'',d.events[k-1]);
    if(!query)continue;
    const time=extra<6&&afterBreak(d.events[k-1],event);
    const early=time&&stationQuery(event,query.day,normalize,places,time,d.events[k-1]);
    if(early)extra++;
    tasks.push({i,k,query,early});
  }
  const docs=new Map();
  const lookup=({url})=>{
    if(!docs.has(url))docs.set(url,read(url,6300,signal).catch(()=>''));
    return docs.get(url);
  };
  async function worker(){
    while(tasks.length&&!signal.aborted){
      const {i,k,query,early}=tasks.shift();
      const page=await lookup(query);
      const earlier=early&&!signal.aborted&&await lookup(early);
      if(page||earlier)results.push({i,k,query,page,early,earlier});
      progress('timetables',results.length);
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  // Region disambiguation needs the independent public gazetteer results.
  return points=>results.sort((a,b)=>a.i-b.i||a.k-b.k).flatMap(({i,k,query,page,early,earlier})=>{
    const options=page?readRailChoices(page,query,points):[];
    if(earlier){
      for(const t of readRailChoices(earlier,early,points)){
        if(!options.some(o=>same(o,t)))options.push({...t,tariff:early.url});
      }
      options.sort((a,b)=>a.dep.localeCompare(b.dep));
    }
    const {day,from,to,url}=query;
    return options.length?[{i,k,day,from,to,url,options}]:[];
  });
}
const same=(a,b)=>a.dep===b.dep&&a.arr===b.arr;
const placeRef=(shape,url,title)=>{
  if(!url||!/^https:\/\/(?:timetables\.jreast\.co\.jp|transit\.yahoo\.co\.jp)\//.test(url))return '';
  let source=shape.sources.find(s=>s[2]===url);
  if(!source&&shape.sources.length<140){
    let n=shape.sources.length+1;
    while(shape.sources.some(s=>s[0]==='rail'+n))n++;
    source=['rail'+n,title,url];shape.sources.push(source);
  }
  return source?.[0]||'';
};
export function matchServices(e,i,k,day,ground={}){
  const key=v=>v.i===i&&v.k===k;
  const fares=(ground.tickets||[]).find(v=>key(v)&&v.day===day);
  const timed=(ground.rail||[]).find(key);
  const candidates=[timed,...(timed?.options||[]),...((ground.windows||[]).find(key)?.services||[])].filter(Boolean);
  const operator=candidates.filter(v=>v.checkedRoute&&v.serviceDay==='listed'&&v.forDay===day&&v.arr&&v.dep&&
    (!v.boardName||!railMode.test(e[3])||railMode.test(v.boardName))&&
    !(v.boardName&&railMode.test(v.boardName)&&/在来[線线]|慢车|普通列车|普通列車|普快/.test(e[3])));
  const rows=[];
  for(const v of operator){
    if(rows.some(x=>same(x,v)))continue;
    const ticket=fares?.options.find(t=>same(v,t));
    rows.push({...ticket,dep:v.dep,arr:v.arr,train:v.train,platform:v.platform||ticket?.platform,
      out:v.out||ticket?.out,url:v.url,operator:true,tariff:ticket?(ticket.tariff||fares.url):undefined});
  }
  for(const t of fares?.options||[]){
    if(rows.some(x=>same(x,t)))continue;
    if(candidates.some(v=>v.dep===t.dep&&v.checkedRoute&&(v.serviceDay==='unlisted'||v.arr&&v.arr!==t.arr)))continue;
    rows.push({...t,url:t.tariff||fares.url,tariff:t.tariff||fares.url});
  }
  return rows.filter(t=>minute(t.arr)>minute(t.dep)).sort((a,b)=>minute(a.dep)-minute(b.dep));
}

export function buffer(prev,row,preferred=false){
  if(!prev||!row)return 0;
  const wait=prev[2]==='visit'&&/检票|站台|候车|乘车|月台|等车|上车|ホーム|改札|候机|值机|登机/.test(prev[3])&&
    !/步行|换站|寄存|行李|[购取买]票|吃|餐|拍摄|购物|换乘|换月台/.test(prev[3]);
  const credit=wait?minute(prev[1])-minute(prev[0]):0;
  const rule=departureWindow({mode:prev[2],credit},{mode:row[2],title:row[3],detail:row[6]});
  return preferred?rule.goal:rule.minimum;
}
const gapBefore=(a,b)=>a?minute(b.dep)-minute(a[1]):999;
export function prepareTransfers(batch,scheduled=[]){
  let unsafe='';
  for(const {n,events} of batch){
    for(let k=1;k<events.length;k++){
      const row=events[k],prev=events[k-1];
      const goal=buffer(prev,row,true),minimum=buffer(prev,row);
      if(goal<=minimum)continue;
      const start=minute(prev[0]),end=minute(prev[1]),dep=minute(row[0]);
      if(dep-end>=goal)continue;
      // Never invent a departure, trim the activity or overwrite an authored
      // approach. Move only an unsourced walk/bike into an unoccupied gap.
      if(['walk','bike'].includes(prev[2])&&!prev[8]&&(!prev[9]||prev[9]==='plan')&&
         !/固定|预[订约]|[0-9]{1,2}[:：][0-9]{2}/.test(prev.slice(3,7).join(' '))&&
         !scheduled.some(r=>r[0]===n)){
        const earliest=k>1?minute(events[k-2][1]):0;
        const shift=Math.min(start-earliest,goal-(dep-end));
        if(shift>0&&dep-end+shift>=minimum){
          prev[0]=clockText(start-shift);
          prev[1]=clockText(end-shift);
        }
      }
      if(dep-minute(prev[1])<minimum&&!unsafe)unsafe='第 '+n+' 天，'+prev[1]+' 结束后赶不上 '+row[0]+' 的「'+row[3]+'」。';
    }
  }
  return unsafe;
}
const gapAfter=(a,b)=>b?minute(b[0])-minute(a.arr):999;
const validTimes=e=>!e||minute(e[1])>minute(e[0]);
const travelFare=t=>'JPY '+t.fare.toLocaleString('en-US')+' / 人 · 单程'+(t.seat?' · '+t.seat:'')+
  (t.extra?'（车票 '+t.base+' + 附加费 '+t.extra+'）':'');
const money=/[¥￥]\s*\d|(?:JPY|円|日元)\s*[\d,]+|\d[\d,]*\s*(?:円|日元|JPY)/i;
const alreadyPaid=/通票|联票|通し|套票|一票|已付|已含|不另|合并|往返|全程|不重复|含在|周游|PASS/i;
function fits(row,service,prev,next){
  if(!validTimes(row)||!validTimes(prev)||!validTimes(next))return false;
  if(gapBefore(prev,service)<buffer(prev,row)||gapAfter(service,next)<buffer(row,next))return false;
  if(Math.abs(minute(service.dep)-minute(row[0]))>75||Math.abs(minute(service.arr)-minute(row[1]))>90)return false;
  if(row[9]!=='plan'||fixedRide(row))return false;
  if(/\d{1,2}:\d\d/.test(row[3]+row[6])||/\d{2,5}[A-Z号]/.test(row[3]))return false;
  return true;
}
// Work exclusively on a provisional reply. We never adjust a saved plan, move
// an adjacent booking, or promote an aggregator search to a guaranteed train.
export function alignRail(shape,ground){
  const matched=[];
  if(!/^\d{4}-\d\d-\d\d$/.test(shape.start)||!Number.isFinite(Date.parse(shape.start+'T12:00Z')))return matched;
  for(const [i,d] of shape.days.entries())for(const [k,e] of d.events.entries()){
    if(e[2]!=='train'||!validTimes(e))continue;
    const day=dayOf(shape.start,i);
    const options=matchServices(e,i,k,day,ground);
    if(!options.length)continue;
    const prev=d.events[k-1],next=d.events[k+1];
    const claimed=norm(e[3]+' '+e[6]).match(/(?:^|[^0-9A-Z])([0-9]{2,5}[BDMFGK])(?=$|[^0-9A-Z])/)?.[1];
    const before=[e[0],e[1]],exact=options.find(x=>x.dep===e[0]&&x.arr===e[1]&&(!claimed||!x.train||claimed===x.train));
    const comfortable=x=>gapBefore(prev,x)>=buffer(prev,e,true)&&gapAfter(x,next)>=buffer(e,next,true);
    const score=x=>(comfortable(x)?0:300)+Math.abs(minute(x.dep)-minute(e[0]))*2+Math.abs(minute(x.arr)-minute(e[1]));
    const can=claimed?[]:options.filter(x=>fits(e,x,prev,next)).sort((a,b)=>score(a)-score(b));
    const safe=exact&&gapBefore(prev,exact)>=buffer(prev,e)&&gapAfter(exact,next)>=buffer(e,next);
    const selected=safe&&(comfortable(exact)||!can.some(comfortable))?exact:can[0];
    const changed=!!selected&&selected!==exact;
    const suggestion=selected||options.slice().sort((a,b)=>score(a)-score(b))[0];
    const available={i,k,day,before,options,selected,changed,beforeGap:gapBefore(prev,suggestion),afterGap:gapAfter(suggestion,next)};
    matched.push(available);
    if(!selected)continue;
    const original=ground.rail?.find(x=>x.i===i&&x.k===k);
    if(original&&same(original,selected)&&!changed){original.exact=true;original.mismatch=false}
    const title=e[4]+' → '+e[5]+' · '+day;
    const reference=placeRef(shape,selected.url,(selected.operator?'JR 东日本 · ':'Yahoo! 路線 · ')+title);
    const cost=selected.tariff&&placeRef(shape,selected.tariff,'Yahoo! 路線票价 · '+title);
    if(!reference){available.changed=false;available.selected=undefined;continue}
    if(changed){e[0]=selected.dep;e[1]=selected.arr}
    if(e[9]==='plan')e[9]='reference';
    e[8]=[...new Set([...String(e[8]||'').split(','),reference,cost].filter(Boolean))].join(',');
    if(cost&&selected.fare&&!alreadyPaid.test(e[10])&&!money.test(e[10]))e[10]=travelFare(selected);
    const fallback=options.find(x=>minute(x.dep)>minute(selected.dep)&&gapBefore(prev,x)>=buffer(prev,e));
    if(fallback&&(!e[11]||/待查|再查|下一班/.test(e[11]))&&!/\d{1,2}:\d\d/.test(e[11])){
      const note=next&&gapAfter(fallback,next)<buffer(e,next)?'，会影响下一项，需重排':'';
      e[11]=('后续参考 '+fallback.dep+'–'+fallback.arr+note+'。'+(e[11]||'')).slice(0,400);
    }
    e[6]=(e[6]||'').split(/(?<=[。；])/u).filter(part=>
      !/^(?:具体|实际)?(?:班次|时刻|车次|到发)(?:、停站与到达时间|、停站和到达时刻|及是否直达|和发到时刻|和时刻|及到站时刻|及到达时刻)?(?:仍)?待(?:查|核)(?:实|对)?[。；]?$/.test(part)
    ).join('').replace(/；$/,'。');
    const prefix=[selected.train||selected.line,selected.platform?'发 '+selected.platform+' 站台':'',selected.out?'到 '+selected.out+' 站台':''].filter(Boolean).join(' · ');
    if(prefix&&!e[6].includes(prefix))e[6]=(prefix+'。'+e[6]).slice(0,1000);
  }
  ground.connections=matched;
  return matched;
}


// A search may only return the first few departures. Ask once more at the
// specific published departure. Keep the URL of the page that priced it.
export async function pricePublishedServices(shape,ground,normalize,read,signal){
  const work=[];
  for(const [i,d] of shape.days.entries())for(const [k,e] of d.events.entries()){
    if(e[2]!=='train'||signal.aborted)continue;
    const day=dayOf(shape.start,i),before=d.events[k-1],after=d.events[k+1];
    const offers=matchServices(e,i,k,day,ground);
    const score=v=>Math.abs(minute(v.dep)-minute(e[0]))*2+Math.abs(minute(v.arr)-minute(e[1]));
    const exact=offers.find(v=>v.dep===e[0]&&v.arr===e[1]);
    const nearest=exact||offers.filter(v=>fits(e,v,before,after)).sort((a,b)=>score(a)-score(b))[0]||
      offers.filter(v=>v.operator).sort((a,b)=>score(a)-score(b))[0];
    if(!nearest?.operator||nearest.fare)continue;
    const query=stationQuery(e,day,normalize,shape.places,nearest.dep);
    if(query)work.push({i,k,query,nearest});
  }
  async function worker(){
    while(!signal.aborted&&work.length){
      const {i,k,query,nearest}=work.shift();
      const html=await read(query.url,5400,signal).catch(()=>'');
      if(!html)continue;
      const choices=readRailChoices(html,query,ground.points);
      if(!choices.some(t=>same(t,nearest)))continue;
      const {from,to,day,url}=query;
      let set=ground.tickets.find(t=>t.i===i&&t.k===k&&t.day===day);
      if(!set){set={i,k,from,to,day,url,options:[]};ground.tickets.push(set)}
      for(const t of choices)if(!set.options.some(v=>same(t,v)))set.options.push({...t,tariff:url});
    }
  }
  await Promise.all([worker(),worker()]);
}
