import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {promisify} from 'node:util';

const exec=promisify(execFile);
const metros=new Map([
  ['TYO',['HND','NRT']],['OSA',['KIX','ITM']],['BJS',['PEK','PKX']],['SHA',['PVG','SHA']],
  ['BKK',['BKK','DMK']],['CTU',['CTU','TFU']],['SEL',['ICN','GMP']],['LON',['LHR','LGW','LTN','STN','LCY']],
  ['PAR',['CDG','ORY']],['NYC',['JFK','LGA','EWR']],['IST',['IST','SAW']],['DXB',['DXB','DWC']]
]);
const city=ports=>[...metros].find(([,codes])=>codes.includes(ports[0]))?.[0]||ports[0];

// Keep the first public results URL. Subsequent Trip.com pages contain
// session-specific shopping identifiers which must never enter a note.
export function farePage(q){
  const url=new URL('https://hk.trip.com/flights/showfarefirst');
  const params=new URLSearchParams({dcity:city(q.from),acity:city(q.to),ddate:q.date,triptype:q.returnDate?'rt':'ow',
    class:['y','w','c','f'][q.cabin-1],quantity:String(q.adults),locale:'zh-HK',curr:'HKD'});
  if(q.returnDate)params.set('rdate',q.returnDate);
  if(q.nonstop)params.set('nonstoponly','on');
  if(q.from.length===1&&city(q.from)!==q.from[0])params.set('dairport',q.from[0]);
  if(q.to.length===1&&city(q.to)!==q.to[0])params.set('aairport',q.to[0]);
  url.search=params;
  return url.href;
}

// Executed by ego-browser in a separate task space. Only read the rendered
// fare list and its airline tooltips. No network interception or page scripts.
async function browse(task,query,url,outbound){
  const cards='.f-info-content';
  const options={timeout:17500};
  async function open(page,href){
    await page.goto(href,{timeout:6500,waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!document.querySelector('.f-info-content .flight-info[aria-label]'),undefined,options);
  }
  async function list(page,earlier){
    const results=await page.evaluate(({adults,cabin,earlier})=>{
      const labels=['經濟艙','特選經濟艙','商務艙','頭等艙'];
      const passengers=adults+'位成人, '+labels[cabin-1];
      if(location.hostname!=='hk.trip.com'||location.protocol!=='https:'||
        ![...document.querySelectorAll('[aria-label*="位成人"]')].some(el=>el.ariaLabel===passengers&&el.offsetWidth))return [];
      if(earlier){
        const chosen=document.querySelector('.result-selected-list');
        const times=chosen?.querySelector('.c-result-period')?.innerText?.match(/\d\d:\d\d/g);
        if(times?.[0]!==earlier.departure.slice(11)||times?.[1]!==earlier.arrival.slice(11))return [];
      }
      return [...document.querySelectorAll('.f-info-content')].slice(0,24).flatMap((row,index)=>{
        const info=row.querySelector('.flight-info');
        if(!info?.offsetWidth||row.querySelectorAll('.flight-info').length!==1)return [];
        const airline=info.querySelector('[data-testid="flights-name"]');
        const [first,last]=info.querySelectorAll('[data-testid^="flight-time-"]');
        const port=el=>el?.closest('[role="textbox"]')?.innerText.match(/\b[A-Z]{3}\b/)?.[0];
        const at=el=>el?.dataset.testid.match(/(\d{4}-\d\d-\d\d) (\d\d:\d\d)/)?.slice(1).join('T');
        const duration=info.querySelector('[data-testid="flightInfoDuration"]')?.innerText||'';
        const minutes=60*Number(duration.match(/(\d+)小時/)?.[1]||0)+Number(duration.match(/(\d+)分/)?.[1]||0);
        const stops=info.querySelector('[data-testid="stopInfoText"]');
        const stop=stops?.innerText.trim();
        const price=row.querySelector('.select-area-price')?.ariaLabel?.match(/^(來回|單程)價格為HK\$([\d,]+(?:\.\d+)?)$/);
        return [{index,from:port(first),to:port(last),airline:airline?.innerText.trim().slice(0,90),
          departure:at(first),arrival:at(last),minutes,stop,round:price?.[1]==='來回',
          total:price?Number(price[2].replaceAll(',','')):undefined}];
      });
    },{adults:query.adults,cabin:query.cabin,earlier});
    const order=query.rank?.startsWith('return-')===!!earlier?query.rank:undefined;
    return results.filter(r=>(r.stop==='直航'||!query.nonstop&&/^於.+停留/.test(r.stop))&&r.departure?.slice(0,10)===(earlier?query.returnDate:query.date)&&
      r.arrival&&r.airline&&(earlier?r.from===earlier.to&&r.to===earlier.from:query.from.includes(r.from)&&query.to.includes(r.to)))
      .sort((a,b)=>order?.endsWith('late')?b.departure.localeCompare(a.departure):
        order?.endsWith('early')?a.departure.localeCompare(b.departure):(a.total||Infinity)-(b.total||Infinity));
  }
  const byRow=(selector,index)=>'loc=css:'+cards+' '+selector+' >> nth='+index;
  async function identify(page,row){
    try{
      const direct=row.stop==='直航';
      const selector=direct?'[data-testid="flights-name"]':'[data-testid="stopInfoText"]';
      // Results may be reordered or re-rendered while the popup opens. Read
      // the current tooltip from its owner, never a previous flight's popup.
      await page.hover(byRow(selector,row.index),{timeout:1200});
      await page.waitForFunction(({selector,index})=>{
        const id=document.querySelectorAll('.f-info-content '+selector)[index]?.closest('[data-tooltip-id]')?.dataset.tooltipId;
        return !!id&&!!document.getElementById(id)?.innerText;
      },{selector,index:row.index},{timeout:800});
      const tip=await page.evaluate(({selector,row})=>{
        const target=document.querySelectorAll('.f-info-content '+selector)[row.index];
        const info=target?.closest('.flight-info');
        const times=info?.querySelectorAll('[data-testid^="flight-time-"]');
        if(!times?.[0]?.dataset.testid.includes(row.departure.replace('T',' '))||
          !times[1]?.dataset.testid.includes(row.arrival.replace('T',' '))||!info.innerText.includes(row.airline)||
          !info.innerText.includes(row.from)||!info.innerText.includes(row.to))return;
        const id=target.closest('[data-tooltip-id]')?.dataset.tooltipId;
        return document.getElementById(id)?.innerText?.slice(0,1800);
      },{selector,row});
      if(!direct)row.connection=tip;
      else if(tip?.includes(row.airline))row.number=tip.match(/\b(?!\d\d)[A-Z0-9]{2}\s?\d{1,4}[A-Z]?\b/)?.[0].replace(/\s/g,'');
    }catch{ /* A missing tooltip cannot establish a flight number. */ }
    return row;
  }
  const first=task.page('p1');
  if(!outbound){
    await open(first,url);
    const available=await list(first);
    // Cover another airport and carrier before more times on the same route.
    const selected=[];
    for(const key of [r=>r.from+r.to,r=>r.airline,r=>r.from+r.to+r.departure+r.airline]){
      for(const row of available){
        if(selected.length>=(query.returnDate?2:4))break;
        if(!selected.some(prev=>key(prev)===key(row)))selected.push(row);
      }
    }
    return selected;
  }
  // Trip.com shows the matched return prices only after choosing an outbound
  // on the public first-leg list. Never activate a return/fare/booking button.
  const page=first;
  const rows=await list(first);
  const details=[];
  // Finish over the departure that opens the return list.
  for(const bound of outbound.slice().reverse()){
    const same=rows.find(r=>r.from===bound.from&&r.to===bound.to&&r.airline===bound.airline&&
      r.departure===bound.departure&&r.arrival===bound.arrival);
    details.unshift(same?await identify(page,same):bound);
  }
  const same=details[0];
  if(query.returnDate&&same&&rows.includes(same)){
    const index=await page.evaluate(r=>{
      if(location.hostname!=='hk.trip.com'||location.pathname.toLowerCase()!=='/flights/showfarefirst'||document.querySelector('.result-selected-list'))return -1;
      const row=document.querySelectorAll('.f-info-content')[r.index];
      const button=row?.querySelector('[data-testid="u_select_btn"][aria-label="選擇此票價"]');
      if(!button||!row.innerText.includes(r.airline)||!row.innerText.includes(r.departure.slice(11))||
         !row.innerText.includes(r.arrival.slice(11))||!row.innerText.includes(r.from)||!row.innerText.includes(r.to)||
         !row.querySelector('.select-area-price')?.ariaLabel?.startsWith('來回價格為'))return -1;
      return [...document.querySelectorAll('.f-info-content [data-testid="u_select_btn"][aria-label="選擇此票價"]')].indexOf(button);
    },same);
    if(index<0)return details;
    await page.click(byRow('[data-testid="u_select_btn"][aria-label="選擇此票價"]',index));
    await page.waitForFunction(date=>!!document.querySelector('.result-selected-list')&&
      [...document.querySelectorAll('.f-info-content .flight-info')].some(el=>el.ariaLabel?.includes(date)),query.returnDate,{timeout:9000})
      .catch(()=>{});
    const available=await list(page,same);
    const returns=available.slice(0,1);
    if(available.length>1){
      // Include a different part of the day when fares tie.
      const tied=available.filter(row=>row.total===available[0].total);
      returns.push(tied.length>1&&!query.rank?tied.at(-1):available[1]);
    }
    for(const row of returns)await identify(page,row);
    same.returns=returns;
  }
  return details;
}

const validDayTime=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d$/.test(s)&&
  Number.isFinite(Date.parse(s+'Z'))&&new Date(s+'Z').toISOString().slice(0,16)===s;
// The transfer tooltip has one local time/airport pair per endpoint and
// one carrier/flight number per leg. Never manufacture a through flight
// when a connection is missing, changes airports or has ambiguous dates.
function connectionLegs(row,count){
  if(typeof row.connection!=='string'||row.connection.length>1800)return;
  const points=[...row.connection.matchAll(/^(\d\d:\d\d)\s+(?:(\d{1,2})月(\d{1,2})日\s+)?([A-Z]{3})\s/gm)];
  const flights=[...row.connection.matchAll(/^([^\n]+?)\s+((?!\d\d)[A-Z0-9]{2}\d{1,4}[A-Z]?)\s*$/gm)];
  if(flights.length!==count+1||points.length!==2*flights.length)return;
  function endpoint([,time,month,day,port]){
    let date=row.departure.slice(0,10);
    if(month){
      const year=Number(date.slice(0,4))+(date.slice(5,7)==='12'&&month==='1'?1:0);
      date=year+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0');
    }
    return {port,at:date+'T'+time};
  }
  const legs=[];
  for(const [i,flight] of flights.entries()){
    const start=endpoint(points[i*2]),end=endpoint(points[i*2+1]),prior=legs.at(-1);
    if(!validDayTime(start.at)||!validDayTime(end.at)||start.port===end.port||
      prior&&(prior.to!==start.port||prior.arrival>=start.at))return;
    legs.push({from:start.port,to:end.port,departure:start.at,arrival:end.at,airline:flight[1].trim().slice(0,90),number:flight[2]});
  }
  if(legs[0].from===row.from&&legs[0].departure===row.departure&&legs.at(-1).to===row.to&&legs.at(-1).arrival===row.arrival)return legs;
}

function bound(row,from,to,date,nonstop){
  if(!row||!from.includes(row.from)||!to.includes(row.to)||typeof row.airline!=='string'||!row.airline.trim()||
    !validDayTime(row.departure)||!validDayTime(row.arrival)||row.departure.slice(0,10)!==date)return;
  if(row.stop!=='直航'){
    const via=typeof row.stop==='string'&&row.stop.match(/^於(.{1,70})停留/);
    if(nonstop||!via)return;
    const stops=Number(row.stop.match(/中轉(\d+)次/)?.[1]||1);
    if(stops<1||stops>4)return;
    return {stops,via:via[1],segments:connectionLegs(row,stops)};
  }
  const number=/^(?!\d\d)[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(row.number)?row.number:'';
  return {stops:0,segments:[{from:row.from,to:row.to,airline:row.airline.slice(0,90),number,departure:row.departure,arrival:row.arrival}]};
}

// A displayed per-person price, a supplement and a calendar minimum are all
// different from the accessible total on the exact itinerary row.
export function flightCards(query,rows,returns,checkedAt){
  const sourceUrl=farePage(query),groups=new Map();
  const duration=value=>Number.isInteger(value)&&value>0&&value<2880?value:undefined;
  rows.forEach((row,i)=>{
    const leg=bound(row,query.from,query.to,query.date,query.nonstop);
    if(!leg)return;
    const {from,to,departure,arrival}=row;
    const options=[];
    if(!query.returnDate)options.push({price:row});
    else for(const price of returns?.[i]||[]){
      const back=bound(price,[to],[from],query.returnDate,query.nonstop);
      if(leg.segments&&back?.segments&&price.departure>=arrival)options.push({price,back});
    }
    if(!options.length)options.push({});
    for(const {price,back} of options){
      const key=from+to;
      if(!groups.has(key))groups.set(key,{kind:'flights',from,to,date:query.date,returnDate:query.returnDate,
        adults:query.adults,cabin:query.cabin,directOnly:query.nonstop,checkedAt,sourceUrl,offers:[]});
      const quoted=price&&price.round===!!query.returnDate&&Number.isFinite(price.total)&&price.total>0;
      groups.get(key).offers.push({airline:row.airline.slice(0,90),flightNumber:leg.segments?.map(s=>s.number).join(' / '),
        departure,arrival,...leg,durationMinutes:duration(row.minutes),
        ...back&&{returnSegments:back.segments,returnDurationMinutes:duration(price.minutes)},
        ...!price&&{priceBasis:'仅核实去程时刻'},
        ...quoted&&{price:price.total,currency:'HKD',priceBasis:query.adults+' 人'+(back?'往返':'单程')+'总价'},sourceUrl});
    }
  });
  return [...groups.values()];
}

export async function egoFlights(query,{binary,signal,progress,run=exec}){
  signal?.throwIfAborted();
  const space='QuanDeck 航班 '+randomUUID();
  const url=farePage(query);
  const invoke=(script,timeout,stop)=>run(binary,['nodejs','-e',script],{timeout,signal:stop,maxBuffer:384*1024,windowsHide:true});
  async function search(outbound){
    const script='const task=await '+(outbound?'useTaskSpace':'createTaskSpace')+'('+JSON.stringify(space)+');\n'+
      'const rows=await ('+browse.toString()+')(task,'+JSON.stringify(query)+','+JSON.stringify(url)+','+JSON.stringify(outbound)+');\n'+
      'console.log("QUANDECK_FLIGHTS "+JSON.stringify(rows));';
    const {stdout,stderr}=await invoke(script,outbound?14500:22000,signal);
    const line=[stdout,stderr].join('\n').split(/\r?\n/).find(l=>l.startsWith('QUANDECK_FLIGHTS '));
    const rows=line&&JSON.parse(line.slice('QUANDECK_FLIGHTS '.length));
    if(!Array.isArray(rows))throw Error('没有可读取的列表');
    return rows;
  }
  try{
    let rows=await search();
    signal?.throwIfAborted();
    const first=flightCards(query,rows,undefined,new Date().toISOString());
    if(!first.length)return {cards:[],url,message:'此页未找到符合条件的'+(query.nonstop?'直飞':'')+'班次，可在来源页核对。'};
    progress?.(first);
    let returns;
    try{
      const details=await search(rows);
      rows=rows.map((r,i)=>({...r,number:details[i]?.number,connection:details[i]?.connection}));
      if(query.returnDate)returns=details.map(d=>d.returns);
    }catch{signal?.throwIfAborted()}
    signal?.throwIfAborted();
    const cards=flightCards(query,rows,returns,new Date().toISOString());
    const incomplete=query.returnDate&&cards.some(c=>c.offers.some(o=>!o.returnSegments));
    return {cards,url,message:incomplete?'未配到返程的班次只显示去程时刻。':''};
  }catch{
    signal?.throwIfAborted();
    return {cards:[],url,message:'Ego Lite 暂时无法读取航班列表，请打开来源页核对或重试。'};
  }finally{
    // Cancellation of a lookup must not close any pre-existing user tabs.
    await invoke('const task=await useTaskSpace('+JSON.stringify(space)+');await task.finish({keep:[]});',3000).catch(()=>{});
  }
}
