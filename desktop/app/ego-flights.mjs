import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {googleFarePage,googleRows,readGooglePage} from './google-flights.mjs';
import {calendarUrl,readCalendar,readTimetable,timetablePages,timetableRows,timetableUrl} from './flight-schedules.mjs';

const exec=promisify(execFile);

// Airport-local times throughout. No conversion through the computer's zone.
// This function is also serialized into the Trip.com browser round.
export function inDepartureWindow(departure,hours){
  if(!hours)return true;
  const hour=Number(departure?.match(/T([01]\d|2[0-3]):[0-5]\d$/)?.[1]);
  return hour>=hours[0]&&hour<hours[1];
}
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

// Start the fare search while reading the much smaller published schedules.
// The extra pages are for parallel routes only and belong to this task.
async function startSearch(task,url,other,pages,read,monthly,parallel){
  const deadline=Date.now()+5900;
  let stopped=false;
  function optional(error){
    if(/user now controls|user took (control|over)|EGO_TASK_SPACE_(USER_CONTROL|NOT_OWNED)/i.test(error.message)){
      stopped=true;
      throw error;
    }
    return null;
  }
  async function open(page,href){
    try{
      const {targetInfo}=await page.cdp('Target.getTargetInfo');
      await page.cdp('Browser.setPermission',{
        permission:{name:'geolocation'},setting:'denied',origin:new URL(href).origin,
        browserContextId:targetInfo?.browserContextId,
      });
    }catch(error){optional(error)}
    try{await page.goto(href,{timeout:2450,waitUntil:'domcontentloaded'})}
    catch(error){
      // Navigation can still be in progress on a slow fare site. Don't
      // reload that search and discard the time already spent waiting.
      if(!/timeout|timed out/i.test(error.message))throw error;
      optional(error);
    }
    return page.label;
  }
  const fare=url?open(task.page('p1'),url).catch(optional):null;
  const alternate=other?task.newPage().then(p=>open(p,other)).catch(optional):null;
  const schedules=pages.map(async route=>{
    const page=await task.newPage();
    try{
      const reference=open(page,route.url).then(()=>page.evaluate(read,route.date)).catch(optional);
      let doc;
      if(parallel){
        const calendar=await task.newPage();
        try{
          const [week,month]=await Promise.all([reference,monthly(calendar,route,reference,open,deadline).catch(optional)]);
          doc=week?.rows?.length?week:month;
        }finally{if(!stopped)await calendar.close().catch(optional)}
      }else{
        doc=await reference;
        if(!stopped&&doc?.zones?.length===2&&Object.keys(doc.durations||{}).length)
          doc=await monthly(page,route,doc,open,deadline);
      }
      if(doc?.rows?.length)console.log('QUANDECK_PART '+JSON.stringify(doc));
      return doc;
    }catch(error){return optional(error)}
    finally{if(!stopped)await page.close().catch(optional)}
  });
  const [primary,second,...documents]=await Promise.all([fare,alternate,...schedules.map(p=>p.catch(optional))]);
  return {primary,second,documents:documents.filter(Boolean)};
}

// Executed by Ego Lite. Only read the rendered fare list and its tooltips.
async function browse(task,query,url,outbound,label,started,alternate){
  const cards='.f-info-content';
  const options={timeout:23500};
  async function open(page,href){
    if(!started)await page.goto(href,{timeout:6500,waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!document.querySelector('.f-info-content .flight-info[aria-label]'),undefined,options);
  }
  // The city search can render only the top three rows even when the form
  // already names a particular airport. Use its visible airport filter to
  // bring a requested secondary airport into the list before matching it.
  async function airportFilter(page,port){
    const region='[data-testid="filter_airport"]';
    const check=region+' [role="checkbox"]';
    const find=()=>page.evaluate(({check,port})=>{
      const matches=[...document.querySelectorAll(check)].map((node,i)=>({node,i}))
        .filter(({node})=>node.innerText.split('\n')[0].trim()===port&&node.ariaChecked==='false');
      if(matches.length!==1)return;
      const {node,i}=matches[0];
      return {i,hidden:node.ariaHidden==='true'||!node.offsetWidth};
    },{check,port});
    let target=await find();
    if(target?.hidden){
      await page.click('loc=css:'+region+' .filter-header [role="button"][aria-label="顯示更多"]',{timeout:1000});
      await page.waitForFunction(({check,i})=>{
        const node=document.querySelectorAll(check)[i];
        return node?.ariaHidden!=='true'&&!!node?.offsetWidth;
      },{check,i:target.i},{timeout:900});
      target=await find();
    }
    if(!target||target.hidden)return;
    await page.click('loc=css:'+check+' >> nth='+target.i,{timeout:1100});
    await page.waitForFunction(code=>[...document.querySelectorAll('.f-info-content .flight-info')]
      .some(el=>el.innerText.includes(code)),port,{timeout:1450});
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
        const marks=[...info.querySelectorAll('img')].flatMap(img=>{
          const code=img.src.match(/^https:\/\/static\.tripcdn\.com\/packages\/flight\/airline-logo\/latest\/airline_logo\/[123]x\/([a-z0-9]{2})\.webp(?:\?|$)/i)?.[1];
          return code?[code.toUpperCase()]:[];
        });
        const carrier=marks.length&&new Set(marks).size===1?marks[0]:undefined;
        const [first,last]=info.querySelectorAll('[data-testid^="flight-time-"]');
        const port=el=>el?.closest('[role="textbox"]')?.innerText.match(/\b[A-Z]{3}\b/)?.[0];
        const at=el=>el?.dataset.testid.match(/(\d{4}-\d\d-\d\d) (\d\d:\d\d)/)?.slice(1).join('T');
        const duration=info.querySelector('[data-testid="flightInfoDuration"]')?.innerText||'';
        const minutes=60*Number(duration.match(/(\d+)小時/)?.[1]||0)+Number(duration.match(/(\d+)分/)?.[1]||0);
        const stops=info.querySelector('[data-testid="stopInfoText"]');
        const stop=stops?.innerText.trim();
        const field=row.querySelector('.select-area-price');
        const price=field?.ariaLabel?.match(/^(來回|單程)價格為HK\$([\d,]+(?:\.\d+)?)$/);
        // Some result rows only have a rendered amount. Do not read the
        // entire card: discounts, surcharges and other offers also live there.
        const display=!price&&field?.offsetWidth&&!/[+＋−-]|差價|補差|折扣|節省/.test(field.ariaLabel||'')&&
          field.innerText?.trim().match(/^HK\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/);
        return [{index,from:port(first),to:port(last),carrier,airline:airline?.innerText.trim().slice(0,90),
          departure:at(first),arrival:at(last),minutes,stop,round:price?price[1]==='來回':undefined,
          ...display&&{displayPrice:Number(display[0].replace(/[^\d.]/g,''))},
          total:price?Number(price[2].replaceAll(',','')):undefined}];
      });
    },{adults:query.adults,cabin:query.cabin,earlier});
    const order=query.rank?.startsWith('return-')===!!earlier?query.rank:undefined;
    return results.filter(r=>inDepartureWindow(r.departure,earlier?query.returnHours:query.departureHours)&&
      (r.stop==='直航'||!query.nonstop&&/^於.+停留/.test(r.stop))&&r.departure?.slice(0,10)===(earlier?query.returnDate:query.date)&&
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
  const first=task.page(label);
  if(!outbound){
    await open(first,url);
    // A single result can be a temporary first paint. The independent
    // quote page must still be used even if no second row appears here.
    if(query.returnDate)await first.waitForFunction(
      ()=>document.querySelectorAll('.f-info-content .flight-info[aria-label]').length>1,
      undefined,{timeout:650}).catch(()=>{});
    const available=await list(first);
    if(!available.length){
      const filter=new URL(url).searchParams;
      for(const code of [filter.get('aairport'),filter.get('dairport')]){
        if(!code)continue;
        await airportFilter(first,code);
        const filtered=await list(first);
        if(filtered.length)return filtered;
      }
    }
    return available;
  }
  // Trip.com shows the matched return prices only after choosing an outbound
  // on the public first-leg list. Never activate a return/fare/booking button.
  const page=first;
  if(alternate)await page.waitForFunction(()=>!!document.querySelector('.f-info-content .flight-info[aria-label]'),
    undefined,{timeout:2200});
  let rows=await list(first);
  if(alternate){
    // Use this page's own verified rows. The two lists can arrive at
    // different times, with different ordering or even different airports.
    const {pair,skip}=alternate;
    const eligible=r=>r.from!==skip.from||r.to!==skip.to||r.departure!==skip.departure||
      r.arrival!==skip.arrival||r.airline!==skip.airline;
    const target=r=>r.from===pair.from&&r.to===pair.to&&eligible(r);
    if(!rows.some(target)&&(pair.from!==skip.from||pair.to!==skip.to)){
      await airportFilter(first,pair.to!==skip.to?pair.to:pair.from);
      rows=await list(first);
    }
    const choice=rows.find(target)||rows.find(eligible);
    if(!choice)return [];
    outbound=[choice];
  }
  const details=[];
  // Finish over the departure that opens the return list.
  for(const bound of outbound.slice(0,3).reverse()){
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
    const others=available.filter(row=>row.departure!==returns[0]?.departure||row.airline!==returns[0]?.airline);
    if(others.length){
      const tied=others.filter(row=>row.total===returns[0].total);
      returns.push(tied.length&&!query.rank?tied.at(-1):others[0]);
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

function bound(row,from,to,date,nonstop,google=false){
  if(!row||!from.includes(row.from)||!to.includes(row.to)||typeof row.airline!=='string'||!row.airline.trim()||
    !validDayTime(row.departure)||!validDayTime(row.arrival)||row.departure.slice(0,10)!==date)return;
  if(google&&!nonstop&&row.stop==='1 stop'&&row.via)return {stops:1,via:row.via,segments:row.legs};
  if(row.stop!=='直航'){
    const via=typeof row.stop==='string'&&row.stop.match(/^於(.{1,70})停留/);
    if(nonstop||!via)return;
    const stops=Number(row.stop.match(/中轉(\d+)次/)?.[1]||1);
    if(stops<1||stops>4)return;
    return {stops,via:via[1],segments:connectionLegs(row,stops)};
  }
  const number=/^(?!\d\d)[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(row.number)?row.number:'';
  const logo=google&&row.airlineLogo?{airlineLogo:row.airlineLogo}:{};
  return {stops:0,segments:[{from:row.from,to:row.to,airline:row.airline.slice(0,90),...logo,number,departure:row.departure,arrival:row.arrival}]};
}

// A departure's list price can help with budgeting even if the return
// hasn't been selected. Never transfer it to an actual, different pair.
function listReference(query,row,paired,sourceUrl){
  if(row.round!=null&&row.round!==!!query.returnDate)return;
  const amount=row.displayPrice??(row.round&&!paired?row.total:undefined);
  if(!Number.isFinite(amount)||amount<=0)return;
  const priceBasis=query.returnDate&&!paired
    ?'往返 · '+(query.returnHours?'返程不限时段':'返程未选')
    :(paired?'往返':'单程')+' · 网页展示价';
  return {price:amount,currency:'HKD',priceBasis,sourceUrl};
}

export function flightCards(query,rows,returns,checkedAt,provider=farePage){
  const sourceUrl=provider(query),groups=new Map();
  const duration=value=>Number.isInteger(value)&&value>0&&value<2880?value:undefined;
  rows.forEach((row,i)=>{
    const leg=bound(row,query.from,query.to,query.date,query.nonstop,provider===googleFarePage);
    if(!leg||!inDepartureWindow(row.departure,query.departureHours))return;
    const {from,to,departure,arrival}=row;
    const scheduled=row.timetable===timetableUrl(from,to)||row.timetable===calendarUrl(from,to);
    const source=scheduled?row.timetable:row.airportPair?farePage({...query,from:[from],to:[to]}):sourceUrl;
    const options=[];
    if(scheduled)options.push({});
    else if(!query.returnDate)options.push({price:row});
    else for(const price of returns?.[i]||[]){
      const back=bound(price,[to],[from],query.returnDate,query.nonstop,provider===googleFarePage);
      if(leg.segments&&back?.segments&&price.departure>=arrival&&inDepartureWindow(price.departure,query.returnHours))options.push({price,back});
    }
    if(!options.length)options.push({});
    for(const {price,back} of options){
      const key=from+to;
      if(!groups.has(key))groups.set(key,{kind:'flights',from,to,date:query.date,returnDate:query.returnDate,
        adults:query.adults,cabin:query.cabin,directOnly:query.nonstop,checkedAt,sourceUrl:source,offers:[]});
      const quoted=price&&price.round===!!query.returnDate&&Number.isFinite(price.total)&&price.total>0;
      // An all-day minimum can depend on a return outside the requested hours.
      const starting=!price&&!scheduled&&query.returnDate&&!query.returnHours&&provider===googleFarePage&&row.round&&
        Number.isFinite(row.total)&&row.total>0;
      const offerUrl=back&&provider===googleFarePage?googleFarePage(query,row):source;
      const referenceFare=!scheduled&&!quoted&&!starting&&listReference(query,price||row,!!back,offerUrl);
      groups.get(key).offers.push({airline:row.airline.slice(0,90),flightNumber:leg.segments?.map(s=>s.number).join(' / '),
        departure,arrival,...leg,durationMinutes:duration(row.minutes),
        ...provider===googleFarePage&&row.airlineLogo&&{airlineLogo:row.airlineLogo},
        ...back&&{returnSegments:back.segments,returnDurationMinutes:duration(price.minutes)},
        ...!price&&{priceBasis:scheduled?'计划时刻 · 余票待核实':'仅核实去程时刻'},
        ...referenceFare&&{referenceFare},
        ...starting&&{startingPrice:row.total,currency:'HKD',priceBasis:query.adults+' 人往返起价'},
        ...quoted&&{price:price.total,currency:'HKD',priceBasis:query.adults+' 人'+(back?'往返':'单程')+'总价'},
        sourceUrl:offerUrl});
    }
  });
  return [...groups.values()];
}

// For the first screen prefer different airports, airlines and parts of the
// day. A second fare for the same flight does not count as a second departure.
export function departures(rows,limit=60){
  const unique=[];
  for(const row of rows){
    if(!row?.departure||!row.arrival||!row.airline)continue;
    if(unique.some(r=>r.from===row.from&&r.to===row.to&&
      (r.number&&r.number===row.number||r.departure===row.departure&&r.arrival===row.arrival&&
        (r.airline===row.airline||!!r.timetable!==!!row.timetable))))continue;
    unique.push(row);
  }
  const chosen=[];
  for(const key of [r=>r.from+r.to,r=>r.airline,r=>Math.floor(Number(r.departure.slice(11,13))/6),r=>r]){
    for(const row of unique){
      if(!chosen.some(r=>key(row)===key(r)))chosen.push(row);
      if(chosen.length===limit)return chosen;
    }
  }
  return chosen;
}

function fallbackCards(query,schedules){
  return flightCards(query,departures(schedules),undefined,new Date().toISOString());
}

// Either airport can produce its timetable or paired fare first. CLI builds
// with buffered output are supported by reading the final snapshot as well.
async function readRound(pending,partial,signal){
  if(!partial||!pending.child)return pending;
  const readers=[pending.child.stdout,pending.child.stderr].filter(Boolean).map(input=>{
    const reader=createInterface({input,crlfDelay:Infinity});
    reader.on('line',line=>{
      if(signal?.aborted||!line.startsWith('QUANDECK_PART '))return;
      let part;
      try{part=JSON.parse(line.slice('QUANDECK_PART '.length))}catch{return}
      try{partial(part)}catch{ /* A stale preview cannot replace the checked final receipt. */ }
    });
    return reader;
  });
  try{return await pending}finally{for(const reader of readers)reader.close()}
}

function pairedCards(query,list,schedules,firstBatch,[main,alternate]){
  const details=new Map(firstBatch.map((row,i)=>[row,main?.[i]]));
  const extra=alternate?.[0];
  const combined=list.slice();
  if(bound(extra,query.from,query.to,query.date,query.nonstop)){
    const existing=list.find(r=>r.from===extra.from&&r.to===extra.to&&r.airline===extra.airline&&
      r.departure===extra.departure&&r.arrival===extra.arrival);
    if(!existing)combined.push(extra);
    if(!details.get(existing)?.returns?.length)details.set(existing||extra,extra);
  }
  const ready=combined.filter(row=>details.get(row)?.number||details.get(row)?.returns?.length||row.total||row.displayPrice);
  const options=departures([...ready,...schedules,...combined]);
  const rows=options.map(row=>{
    const detail=details.get(row);
    const number=detail?.number||row.number||publishedNumber(row,schedules);
    return {...row,number,connection:detail?.connection,airportPair:!!detail?.returns?.length&&detail===alternate?.[0]};
  });
  return flightCards(query,rows,options.map(row=>details.get(row)?.returns),new Date().toISOString());
}

// A fare can arrive without a tooltip while the website reorders its rows.
// Retain a known number only for a unique match, never by row position.
function publishedNumber(row,schedules){
  if(row.stop!=='直航'||!/^[A-Z0-9]{2}$/.test(row.carrier))return;
  const matches=schedules.filter(s=>s.number.startsWith(row.carrier)&&s.from===row.from&&s.to===row.to&&
    s.departure===row.departure&&s.arrival===row.arrival&&s.minutes===row.minutes);
  if(matches.length===1)return matches[0].number;
}
const stamp=marker=>'console.log("'+marker+' "+JSON.stringify(result));';
const js=JSON.stringify;

// A secondary source can add missing alternatives. It must not replace a
// priced pair with a timetable, or attach a fare to another return.
function combineOptions(first,more){
  if(!first?.length)return more;
  const groups=new Map();
  const result=[];
  const all=[...first,...more];
  const choices=all.flatMap(card=>card.offers.map(row=>({card,row}))).sort((a,b)=>
    Number(!!b.row.price)-Number(!!a.row.price)||Number(!!b.row.startingPrice)-Number(!!a.row.startingPrice)||
    Number(!!b.row.referenceFare)-Number(!!a.row.referenceFare));
  for(const {card,row} of choices){
    const key=card.from+card.to;
    if(!groups.has(key)){
      const group={...card,offers:[]};
      result.push(group);groups.set(key,group);
    }
    const group=groups.get(key);
    const previous=group.offers.filter(r=>r.departure===row.departure&&r.arrival===row.arrival&&
      (r.flightNumber&&row.flightNumber?r.flightNumber===row.flightNumber:r.airline===row.airline));
    if(previous.length&&(!row.price||previous.some(r=>r.returnSegments?.[0]?.departure===row.returnSegments?.[0]?.departure&&
      r.returnSegments?.at(-1)?.arrival===row.returnSegments?.at(-1)?.arrival)))continue;
    group.offers.push(row);
  }
  return result;
}

function priceSummary(cards){
  const offers=cards.flatMap(c=>c.offers);
  const n=offers.filter(o=>o.price).length;
  if(offers.some(o=>o.referenceFare))return (n?'已核对 '+n+' 个总价。':'')+'参考价来自网页列表，实际金额以选定航班后的报价为准。';
  if(offers.some(o=>o.startingPrice))return n?'已核对 '+n+' 个往返总价，标「起」的班次还需确认返程。':'仅查到去程对应的往返起价，具体返程待核对。';
  if(cards.some(c=>c.returnDate&&c.offers.some(o=>!o.returnSegments)))return n?'未配到返程的班次只显示去程时刻。':'只核实了去程时刻，未查到符合条件的往返报价。';
  return offers.length===1?'仅查到一个符合条件的方案。':'';
}

// Ego Lite versions that buffer script output only flush it at the end of
// each round. Give the first prices their own round, then check one outbound
// at a time. The UI can paint a complete pair before later departures load.
async function pricedSearch(query,load,notify){
  const returns=new Map();
  const url=googleFarePage(query);
  async function readList(target,outbound,details=false){
    const hours=outbound?query.returnHours:query.departureHours;
    const page=await load(target,details,details?hours:undefined);
    const all=googleRows(query,page,outbound,true);
    const rows=all.filter(row=>inDepartureWindow(row.departure,hours));
    // A valid first list may contain only early flights. Recheck that same
    // page once when interactive, before falling back to another source.
    if(!details&&hours&&all.length&&!rows.length)return readList(target,outbound,true);
    return rows;
  }
  const rows=await readList(url);
  if(!rows.length)return;
  const order=(a,b)=>query.rank==='early'?a.departure.localeCompare(b.departure):
    query.rank==='late'?b.departure.localeCompare(a.departure):(a.total??a.displayPrice)-(b.total??b.displayPrice);
  const list=departures(rows.sort(order));
  function emit(){
    const ordered=[...returns.keys(),...list.filter(r=>!returns.has(r))];
    const cards=flightCards(query,ordered,ordered.map(r=>returns.get(r)),new Date().toISOString(),googleFarePage);
    notify(cards);
    return cards;
  }
  let cards=emit();
  // Hydration may add departures, change a price or reorder rows. Replace
  // only a unique matching itinerary and take its entire new quote at once.
  async function identify(options,target,outbound){
    const details=await readList(target,outbound,true);
    const same=(a,b)=>a.from===b.from&&a.to===b.to&&a.via===b.via&&a.airline===b.airline&&
      a.departure===b.departure&&a.arrival===b.arrival&&a.minutes===b.minutes&&
      (!a.number||!b.number||a.number===b.number);
    for(const row of options){
      const matches=details.filter(r=>same(r,row));
      if(matches.length===1){
        const current=matches[0];
        if(current.number)Object.assign(row,current);
        if(current.total){
          row.total=current.total;
          delete row.displayPrice;
        }else if(current.displayPrice){
          row.displayPrice=current.displayPrice;
          delete row.total;
        }
      }
    }
    if(!outbound)for(const row of details){
      if(!options.some(r=>same(r,row)))options.push(row);
    }
  }
  if(list.slice(0,4).some(r=>!r.number)){
    await identify(list,url);
    cards=emit();
  }
  if(query.returnDate){
    const candidates=list.filter(r=>r.number).sort(order);
    // Start with the requested preference, try another airport or airline,
    // then the best remaining departure. Keep the first result in place.
    const varied=departures(candidates,2);
    const selected=[...varied,...candidates.filter(r=>!varied.includes(r))].slice(0,3);
    for(const outbound of selected){
      const target=googleFarePage(query,outbound);
      const matches=await readList(target,outbound);
      if(!matches.length)continue;
      const byTime=query.rank==='return-early'||query.rank==='return-late';
      matches.sort((a,b)=>byTime?(query.rank==='return-early'?1:-1)*a.departure.localeCompare(b.departure):
        (a.total??a.displayPrice)-(b.total??b.displayPrice));
      const choices=departures(matches,2);
      returns.set(outbound,choices);
      cards=emit();
      if(choices.some(r=>!r.number)){
        await identify(choices,target,outbound);
        cards=emit();
      }
    }
  }
  const quoted=cards.flatMap(c=>c.offers).filter(o=>o.price);
  return {cards,url,quoted:quoted.length};
}

export async function egoFlights(query,{binary,signal,progress,run=exec}){
  signal?.throwIfAborted();
  const space='QuanDeck 航班 '+randomUUID();
  const url=farePage(query);
  const pages=timetablePages(query);
  // Trip.com only pairs a return against one selected departure per page.
  // A second independent list allows two different departures to be priced.
  const other=query.returnDate?(pages[1]?farePage({...query,from:[pages[1].from],to:[pages[1].to]}):url):undefined;
  const invoke=(script,timeout,stop)=>run(binary,['nodejs','-e',script],{timeout,signal:stop,maxBuffer:384*1024,windowsHide:true});
  const resume='const task=await useTaskSpace('+js(space)+');\n';
  let handedOff=false;
  async function round(script,marker,timeout,partial){
    signal?.throwIfAborted();
    try{
      const {stdout,stderr}=await readRound(invoke(script+stamp(marker),timeout,signal),partial,signal);
      if(/\buser_control\b|\buser now controls\b/i.test([stdout,stderr].join('\n'))){
        handedOff=true;
        throw Error('浏览器已交还');
      }
      const line=[stdout,stderr].join('\n').split(/\r?\n/).find(l=>l.startsWith(marker+' '));
      if(!line)throw Error('没有可读取的列表');
      return JSON.parse(line.slice(marker.length+1));
    }catch(e){
      if(/user now controls|user took (control|over)|EGO_TASK_SPACE_(USER_CONTROL|NOT_OWNED)/i.test([e.stderr,e.stdout,e.message].join('\n')))handedOff=true;
      throw e;
    }
  }
  let preview=[],fast;
  const create='const task=await createTaskSpace('+js(space)+');\n';
  const refresh=cards=>{signal?.throwIfAborted();preview=cards;progress?.(cards)};
  try{
    let started=false;
    fast=await pricedSearch(query,async(target,details,hours)=>{
      const script=(started?resume:create)+'const result=await ('+readGooglePage.toString()+
        ')(task.page("p1"),'+js(target)+','+details+','+js(hours)+').catch(error=>{'+
        'if(/user now controls|user took (control|over)|EGO_TASK_SPACE_(USER_CONTROL|NOT_OWNED)/i.test(error.message))throw error;return null;})??null;';
      started=true;
      const result=await round(script,'QUANDECK_PRICES',details?3450:6750);
      signal?.throwIfAborted();
      return result;
    },refresh);
    if(fast?.quoted>=2)return {cards:fast.cards,url:fast.url,message:priceSummary(fast.cards)};
    // The weekly site normally opens a week or two ahead. Outside that
    // window overlap the month and week reads. This is only a scheduling
    // hint: every departure still has to match the requested calendar day.
    const away=(Date.parse(query.date+'T12:00Z')-Date.now())/86400000;
    const parallelCalendar=away<7||away>14;
    const schedule=(fare,alternate,routes)=>'('+startSearch.toString()+')(task,'+js(fare)+','+
      js(alternate)+','+js(routes)+','+readTimetable.toString()+','+readCalendar.toString()+','+parallelCalendar+')';
    const setup=resume+
      'const result=await '+schedule(url,other,parallelCalendar?pages.slice(0,1):pages)+';';
    const byAirport=new Map();
    function receive(doc){
      const rows=timetableRows(query,[doc]);
      if(!rows.length||byAirport.has(doc.url))return;
      byAirport.set(doc.url,rows);
      refresh(combineOptions(fast?.cards,fallbackCards(query,[...byAirport.values()].flat())));
    }
    const initial=await round(setup,'QUANDECK_SCHEDULE',9500,receive);
    signal?.throwIfAborted();
    for(const doc of initial.documents||[])receive(doc);

    // Both sources are already loading. The first round terminates as soon
    // as timetables are readable, without waiting for Trip.com's fare feed.
    const open=resume+inDepartureWindow.toString()+'\nconst browse='+browse.toString()+';\nconst query='+js(query)+',url='+js(url)+';\n';
    const listing='browse(task,query,url,undefined,"p1",'+!!initial.primary+')';
    // Reuse the two freed timetable slots for the other airport while
    // Trip.com is still loading. Never hold more than four search pages.
    const invokeList=open+'const result=await '+(parallelCalendar&&pages[1]?
      'Promise.all(['+listing+','+schedule(null,null,[pages[1]])+']).then(([rows,extra])=>({rows,extra}))':listing)+';';
    const result=await round(invokeList,'QUANDECK_FLIGHTS',28000,receive);
    signal?.throwIfAborted();
    for(const doc of result.extra?.documents||[])receive(doc);
    const schedules=[...byAirport.values()].flat();
    const raw=result.rows||result;
    const list=departures(raw.filter(r=>inDepartureWindow(r.departure,query.departureHours)&&bound(r,query.from,query.to,query.date,query.nonstop))
      .map(r=>r.number?r:{...r,number:publishedNumber(r,schedules)}));
    if(!list.length)return {cards:preview,url,message:fast?priceSummary(preview):preview.length?'仅查到计划班次，余票和价格待核实。':
      '此页未找到符合条件的'+(query.nonstop?'直飞':'')+'班次，可在来源页核对。'};
    // A fare list without flight numbers must not take a known number off
    // the screen while we are still checking its tooltip and paired return.
    refresh(combineOptions(fast?.cards,fallbackCards(query,query.returnDate?[...list.filter(r=>r.number),...schedules,...list]:[...list,...schedules])));

    const next=pages[1]?list.findIndex(r=>r.from===pages[1].from&&r.to===pages[1].to):1;
    const parallel=!!other&&/^p\d+$/.test(initial.second)&&initial.second!=='p1';
    // Don't hover unrelated rows before the return lookup when their
    // flight numbers are already available from a published timetable.
    const firstBatch=list.filter((_,i)=>!parallel||list.length===1||i!==next)
      .slice(0,query.returnDate&&schedules.length?1:3);
    const runs=['browse(task,query,url,'+js(firstBatch)+',"p1",true)'];
    if(parallel){
      const skip=firstBatch[0];
      const pair=pages.find(p=>p.from!==skip.from||p.to!==skip.to)||pages[0];
      runs.push('browse(task,query,'+js(other)+',[],'+js(initial.second)+',true,'+js({pair,skip})+')');
    }
    const detailScript=open+'const result=await Promise.all(['+runs.join(',')+'].map(async(job,index)=>{'+
      'const rows=await job.catch(()=>[]);if(rows.length)console.log("QUANDECK_PART "+JSON.stringify({index,rows}));return rows}));';
    const staged=[];
    const details=await round(detailScript,'QUANDECK_DETAILS',14500,part=>{
      if(![0,1].includes(part?.index)||!Array.isArray(part.rows)||!part.rows[0]?.returns?.length)return;
      staged[part.index]=part.rows;
      refresh(combineOptions(fast?.cards,pairedCards(query,list,schedules,firstBatch,staged)));
    });
    signal?.throwIfAborted();
    const cards=combineOptions(fast?.cards,pairedCards(query,list,schedules,firstBatch,details));
    return {cards,url,message:priceSummary(cards)};
  }catch{
    signal?.throwIfAborted();
    return {cards:preview,url,message:handedOff?'Ego Lite 已交还浏览器控制权，查询已停止。':
      preview.length?'已保留查到的班次，其余报价暂时无法核实。':'Ego Lite 暂时无法读取航班列表，请打开来源页核对或重试。'};
  }finally{
    if(!handedOff)await invoke(resume+'await task.finish({keep:[]});',3000).catch(()=>{});
  }
}
