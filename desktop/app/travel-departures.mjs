// A delayed transfer is checked again from the earliest boardable time.
// Look up only public station names. Never forward an itinerary or its text.
import {validTrainStop,terminalStation} from './rail-stop-name.mjs';
import {readRailChoices,stationQuery,visibleText} from './travel-connections.mjs';

const table='https://www.keisei.co.jp/keisei/tetudou/skyliner/jp/traffic/skyliner_timetable.php';
const farePage='https://www.keisei.co.jp/keisei/tetudou/skyliner/jp/skyliner/ticket.php?vm=r';
export const regularPage=url=>url===table||url===farePage;
const plain=s=>s.replace(/<[^>]*>/g,'').normalize('NFKC').replace(/[\s,]/g,'');
const clock=s=>/^([01]?\d|2[0-3]):[0-5]\d$/.test(s)?s.padStart(5,'0'):'';
const rows=html=>Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi),row=>
  Array.from(row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),cell=>plain(cell[1])));
const text=html=>String(html||'').replace(/<!--[\s\S]*?-->/g,'');
function regularFare(html){
  const items=rows(text(html)).filter(a=>a[1]==='スカイライナー(京成上野・日暮里~空港第2ビル・成田空港)'&&
    a[2]==='運賃'&&a[4]==='ライナー料金');
  if(items.length!==1)return;
  const [,ic,base]=items[0][3].match(/^\[IC\]大人(\d+)円.小児\d+円\[磁気\]大人(\d+)円.小児\d+円$/)||[];
  const extra=items[0][5]?.match(/^大人(\d+)円.小児\d+円$/)?.[1];
  if(+ic>0&&+base>=+ic&&+extra>0&&+base+ +extra<100000)
    return {fare:+base+ +extra,icFare:+ic+ +extra,base:+base,extra:+extra,tariff:farePage};
}

function strip(name){
  const terminal=terminalStation(name);
  if(terminal)return terminal.operator==='JR'?'':terminal.name;
  return name.normalize('NFKC').replace(/[站駅]$/u,'').replace(/^京成成田空港$/,'成田空港');
}
const city=['京成上野','日暮里'],airport=['空港第2ビル','成田空港'];
export function regularExpress({from,to,day,after},html,fares,holidays){
  const origin=strip(from),dest=strip(to);
  const outbound=city.includes(origin)&&airport.includes(dest);
  if(!outbound&&!(airport.includes(origin)&&city.includes(dest)))return [];
  // A normal weekday is only a usable reference when the holiday list
  // covers that year. Do not infer special New Year services.
  const weekend=[0,6].includes(new Date(day+'T12:00Z').getUTCDay());
  if(/-(?:12-(?:29|30|31)|01-0[1-3])$/.test(day)||!weekend&&
    ![...holidays.keys()].some(d=>d.startsWith(day.slice(0,5))))return [];
  const holiday=weekend||holidays.has(day);
  const section=holiday?'土曜・休日':'平日';
  const lists=[];
  for(const group of text(html).split(/<h4\b[^>]*>/i).slice(1)){
    if(plain(group.split('</h4>')[0])!==section)continue;
    const [header,actions,...services]=rows(group.match(/<table\b[^>]*>[\s\S]*?<\/table>/i)?.[0]||'');
    if(header?.length!==7||header[0]!=='号')continue;
    const a=header.indexOf(origin),b=header.indexOf(dest);
    if(a<1||a>=b||actions?.[a-1]!=='発'||actions[b-1]!=='着')continue;
    const cost=regularFare(fares);
    lists.push(services.flatMap(row=>{
      const dep=clock(row[a]),arr=clock(row[b]);
      if(row.length!==header.length||!/^\d{1,3}$/.test(row[0])||dep<after||arr<=dep)return [];
      return [{dep,arr,train:'Skyliner '+row[0]+' 号',line:'京成スカイライナー',seat:'指定席',
        timetable:holiday?'周末及节假日常规表':'平日常规表',operator:true,url:table,...cost}];
    }));
  }
  return lists.length===1?lists[0].sort((a,b)=>a.dep.localeCompare(b.dep)).slice(0,3):[];
}


// A date-specific quote for two trains belongs to the whole journey.
// Only the interactive editor opts in. Never pass it to automatic
// direct-service matching, which could attach the price to just one train.
const stamp=s=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)?60*Number(s.slice(0,2))+Number(s.slice(3)):NaN;
const yen=s=>Number(s.replaceAll(',',''));
const rail=s=>/^JR[\p{Script=Han}ぁ-んァ-ヶー0-9A-Za-z・()]{1,36}$/u.test(s)&&
  /線|快速|特急|号/.test(s)&&!/バス|フェリー|タクシー|徒歩|運休|運転見合/.test(s);
const platform=(text,where)=>text.match(where==='out'?/\[着\]\s*(\d{1,3})\s*番線/:/\[発\]\s*(\d{1,3})\s*番線/)?.[1];
export function oneChange(html,query,after){
  if(!query||query.airportJR||/空港|京成|東武|京急|阪急|私鉄/.test(query.text))return [];
  const text=visibleText(html),day=text.match(/(\d{4})年(\d\d)月(\d\d)日\([日月火水木金土]\)\s*(\d\d:\d\d)\s*出発/);
  if(!day||day.slice(1,4).join('-')!==query.day||day[4]!==after)return [];
  const found=[];
  for(const piece of text.split(/ルート\s+\d+\s+(?=(?:[早楽安]\s+)*\d{2}:\d{2}\s*発)/).slice(1,8)){
    const head=piece.match(/^(?:[早楽安]\s+)*(\d\d:\d\d)\s*発\s*→\s*(\d\d:\d\d)\s*着\s*(?:(\d{1,2})\s*時間)?\s*(\d{1,2})\s*分\s*\(乗車\s*(?:(\d{1,2})\s*時間)?\s*(\d{1,2})\s*分\s*\)\s*乗換:\s*1\s*回\s*現金優先:\s*([\d,]+)\s*円/);
    if(!head)continue;
    const [,dep,arr,h,m,rh,rm,charge]=head;
    const fare=yen(charge),total=stamp(arr)-stamp(dep);
    if(!(dep>=after&&total>0&&total===Number(h||0)*60+Number(m)&&fare>=50&&fare<=100000))continue;
    const route=piece.split('カレンダーに登録').at(-1).trim();
    const stops=[...route.matchAll(/(\d\d:\d\d)\s*(発|着)\s+(\S{1,32})\s+時刻表.{0,28}?地図(?:\s+(\S{1,38}))?/g)];
    if(stops.length!==3||stops[0][1]!==dep||stops[2][1]!==arr||
       stops.map(s=>s[2]).join('')!=='発発着'||stops[0][3]!==query.from||stops[2][3]!==query.to)continue;
    const stop=stops[1][3].match(/^([一-鿿々ヶぁ-んァ-ヶー0-9]{1,18})(?:\((東京都|大阪府|京都府|北海道|[一-鿿]{2,3}県)\))?$/u);
    if(!stop)continue;
    const via=stop[1],first=stops[0][4],second=stops[1][4],leave=stops[1][1];
    if([query.from,query.to].includes(via)||
       !rail(first)||!rail(second)||first===second)continue;
    const a=route.slice(stops[0].index,stops[1].index),b=route.slice(stops[1].index,stops[2].index);
    const reach=a.match(/(\d\d:\d\d)\s*着\s*$/)?.[1];
    const wait=stamp(leave)-stamp(reach||'');
    if(!(stamp(dep)<stamp(reach||'')&&stamp(leave)<stamp(arr)&&wait>=15&&
        total-wait===Number(rh||0)*60+Number(rm)))continue;
    if(/運休|運転見合わせ|バス|タクシー|徒歩|乗り換え不要|乗換不要|直通運転|改札外|別途/.test(a+b))continue;
    const fees=piece.slice(head[0].length).match(/^\s*\(乗車券\s*([\d,]+)\s*円\s*特別料金\s*([\d,]+)\s*円\)/);
    const extra=fees?yen(fees[2]):0,base=fees?yen(fees[1]):fare;
    const seats=[...(a+b).matchAll(/(自由席|指定席|座席未指定|グリーン車)\s*:\s*([\d,]+)\s*円/g)];
    if(base<1||base+extra!==fare||(/新幹線|特急/.test(first+second)&&!extra)||
       seats.reduce((sum,s)=>sum+yen(s[2]),0)!==extra||seats.some(s=>s[1]==='グリーン車'))continue;
    if(found.some(s=>s.dep===dep&&s.arr===arr&&s.change.station===via&&s.change.leave===leave))continue;
    const change={station:via,...(stop[2]&&{region:stop[2]}),reach,leave,first,second,inPlatform:platform(a,'out'),outPlatform:platform(b,'in')};
    found.push({dep,arr,line:first+' → '+second,change,fare,base,extra,seat:seats.map(s=>s[1]).join(' / '),
      platform:platform(a,'in'),out:platform(b,'out')});
  }
  return found.sort((a,b)=>a.dep.localeCompare(b.dep)||a.arr.localeCompare(b.arr));
}

export async function laterServices(input,{read,holidays,normalize,operator}){
  const {from,to,day,after,kind}=input||{};
  if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||
     new Date(day).toISOString().slice(0,10)!==day||typeof after!=='string'||!after||clock(after)!==after||
     ![from,to].every(validTrainStop)||from===to)return [];
  if(kind==='skyliner'){
    if([from,to].some(name=>terminalStation(name)?.operator==='JR'))return [];
    const [html,fares,calendar]=await Promise.all([read(table),read(farePage).catch(()=>''),holidays().catch(()=>new Map())]);
    return regularExpress(input,html,fares,calendar);
  }
  if(!['regular','express','bullet'].includes(kind))return [];
  if(input.operatorOnly===true){
    // Background checks may read a carrier timetable, never a third-party
    // search result. Do not include personal text in the provider query.
    if(!operator)return [];
    return operator({from,to,day,after,kind});
  }
  const type=kind==='bullet'?'新幹線':kind==='express'?'特急':'';
  const names=value=>input.connections===true?normalize(value,[]).replace(/银/g,'銀'):normalize(value,[]);
  const query=stationQuery([after,after,'train',type,from,to],day,names,[],after);
  if(!query)return [];
  // Yahoo treats the bare terminal as the whole airport and can insert a
  // walk to a different platform. Bind both the URL and the parser to rail.
  const terminals=[];
  if(input.connections===true){
    const link=new URL(query.url);
    for(const key of ['from','to']){
      const terminal=terminalStation(key==='from'?from:to);
      if(!terminal)continue;
      terminals.push(terminal.name+'駅');
      query[key]=terminal.name+'(鉄道)';
      link.searchParams.set(key,query[key]);
    }
    query.url=link.href;
  }
  const page=await read(query.url);
  const matches=readRailChoices(page,query);
  const timetable='当日查询'+(terminals.length?' · '+terminals.join(' → ')+'，不含机场步行':'');
  if(kind==='regular'&&input.connections===true&&!matches.some(m=>m.dep>=after)){
    // Unspecified rail travel may have only Shinkansen service. Keep the
    // explicit high-speed train name, seat and surcharge together.
    matches.push(...readRailChoices(page,{...query,text:query.text+' 新幹線'}));
  }
  if(kind==='regular'&&input.connections===true&&!matches.some(m=>m.dep>=after)){
    return oneChange(page,query,after).slice(0,3).map(m=>({...m,url:query.url,tariff:query.url,timetable:'当日查询 · 换乘一次'}));
  }
  return matches.filter(m=>m.dep>=after&&(kind!=='express'||/特急/.test(m.line))&&
    (!terminals.length||!/成田エクスプレス|スカイライナー/.test(m.line)||m.extra>0&&m.seat))
    .slice(0,3).map(m=>({...m,url:query.url,tariff:query.url,timetable}));
}
