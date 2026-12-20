// A delayed transfer is checked again from the earliest boardable time.
// Look up only public station names. Never forward an itinerary or its text.
import {validTrainStop,terminalStation} from './rail-stop-name.mjs';
import {readRailChoices,stationQuery} from './travel-connections.mjs';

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

export async function laterServices(input,{read,holidays,normalize}){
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
  const type=kind==='bullet'?'新幹線':kind==='express'?'特急':'';
  const query=stationQuery([after,after,'train',type,from,to],day,normalize,[],after);
  if(!query)return [];
  const matches=readRailChoices(await read(query.url),query);
  return matches.filter(m=>m.dep>=after&&(kind!=='express'||/特急/.test(m.line)))
    .slice(0,3).map(m=>({...m,url:query.url,tariff:query.url,timetable:'当日查询'}));
}
