// A published schedule establishes a departure, not inventory or a price.
// Save the public route page, never a browser session or a shopping token.
export function timetableUrl(from,to){
  return 'https://www.flightsfrom.com/'+from+'-'+to;
}

export function calendarUrl(from,to){
  return 'https://www.flightconnections.com/flights-from-'+from.toLowerCase()+'-to-'+to.toLowerCase();
}

export function timetablePages({from,to,date}){
  return from.flatMap(a=>to.map(b=>({from:a,to:b,date,url:timetableUrl(a,b),calendar:calendarUrl(a,b)}))).slice(0,2);
}

// Runs inside Ego Lite. The weekly timetable has one tab per airline. Each
// clickable departure carries the JSON shown in its public day detail panel.
// Parse only the data, never execute the site's handler or follow an ad link.
export function readTimetable(date){
  const heading=document.querySelector('#tab0 h3')?.textContent?.trim();
  const zones=[...document.body.innerText.matchAll(/^([A-Za-z_]+\/[A-Za-z /_-]+)\s+\(UTC[+\-\d.:]*\)/gm)]
    .map(m=>m[1].trim().replaceAll(' ','_'));
  const rows=[],durations=new Map();
  for(const cell of document.querySelectorAll('.tab-result .ff-week-container [onclick^="openDay"]')){
    const action=cell.getAttribute('onclick');
    if(!action)continue;
    const match=/^openDay\(event,\s*(\{.*\})\);?$/s.exec(action);
    if(!match)continue;
    try{
      const {flight,carrier,date:day,time,arrival_time,elapsed_time,IATA}=JSON.parse(match[1]);
      const number=cell.parentElement?.querySelector('.ff-box-line')?.textContent?.trim();
      if(flight!==number||!flight.startsWith(IATA)||cell.textContent.trim()!==time.slice(0,5))continue;
      // A week outside the requested day supplies only a duration and
      // airport zones. It can never establish that this flight operates.
      if(day!==date){
        const key=[number,time.slice(0,5),arrival_time.slice(0,5)].join('|');
        if(durations.size<200)durations.set(key,elapsed_time);
        continue;
      }
      rows.push({number,airline:carrier,date:day,depart:time,arrive:arrival_time,minutes:elapsed_time});
    }catch{ /* Ignore an incomplete detail and keep other departures. */ }
    if(rows.length>=120)break;
  }
  return {url:location.origin+location.pathname,heading,zones,rows,
    durations:rows.length?undefined:Object.fromEntries(durations)};
}

// A second public timetable lists the exact operating days for each month.
// Use its dated rows only when the flight number and both local clocks also
// match an independently published duration. Don't follow booking links.
export async function readCalendar(page,route,reference,open,deadline){
  const {date,calendar}=route;
  await open(page,calendar);
  await page.waitForFunction(url=>location.origin+location.pathname===url&&
    !!document.querySelector('#fullschedule .datepicker--cell-day'),calendar,{timeout:850});
  const next='#fullschedule .datepicker--nav-action[data-action="next"]:not(.-disabled-)';
  const language='#user-language-popup.show .popup-close';
  const state=()=>page.evaluate(({next,language,calendar})=>{
    if(location.origin+location.pathname!==calendar)return;
    const cell=document.querySelector('#fullschedule .datepicker--cell-day[data-date="1"]');
    if(!cell)return;
    const ym=cell.dataset.year+'-'+String(Number(cell.dataset.month)+1).padStart(2,'0');
    return {ym,next:document.querySelector(next)?.dataset.ym,dialog:!!document.querySelector(language)?.offsetWidth};
  },{next,language,calendar});
  const wanted=date.slice(0,7);
  let current=await state();
  while(current&&current.ym<wanted&&/^\d{4}-\d\d$/.test(current.next)&&
    current.next>current.ym&&current.next<=wanted&&Date.now()+900<deadline){
    if(current.dialog)await page.click('loc=css:'+language,{timeout:500});
    const target=next+'[data-ym="'+current.next+'"]';
    try{await page.click('loc=css:'+target,{timeout:520})}
    catch(error){
      // The optional language suggestion sometimes opens during scrolling.
      if(!/intercepts pointer events/.test(error.message)||!(await state())?.dialog)throw error;
      await page.click('loc=css:'+language,{timeout:500});
      await page.click('loc=css:'+target,{timeout:600});
    }
    await page.waitForFunction(ym=>[...document.querySelectorAll('#fullschedule .datepicker--cell-day')]
      .some(e=>e.dataset.year===ym.slice(0,4)&&Number(e.dataset.month)+1===Number(ym.slice(5))),
      current.next,{timeout:1250});
    const changed=await state();
    if(changed?.ym!==current.next)return;
    current=changed;
  }
  if(current?.ym!==wanted)return;
  const week=await reference;
  if(week?.url!==route.url||week.zones?.length!==2||!week.durations||!Object.keys(week.durations).length)return;
  const rows=await page.evaluate(({date,from,to,calendar,durations})=>{
    if(location.origin+location.pathname!==calendar||!document.title.includes(from+' to '+to))return [];
    const [year,month,day]=date.split('-').map(Number);
    const label=new Date(Date.UTC(year,month-1,1)).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
    if(document.querySelector('#fullschedule .datepicker--nav-title')?.textContent.trim()!==label)return [];
    const operates=[...document.querySelectorAll('#fullschedule .datepicker--cell-day.active')].some(el=>
      el.offsetWidth&&+el.dataset.date===day&&+el.dataset.year===year&&+el.dataset.month===month-1);
    if(!operates)return [];
    const found=[];
    for(const row of document.querySelectorAll('#schedule-window .schedule-table-row[data-dates]')){
      if(!row.dataset.dates.split(',').includes(String(day)))continue;
      const text=selector=>row.querySelector(selector)?.textContent.trim();
      const number=text('.flightno p')?.replace(/\s/g,''),depart=text('.dep p'),arrive=text('.des p');
      const minutes=durations[[number,depart,arrive].join('|')];
      if(!minutes||!number?.startsWith(row.dataset.airline))continue;
      found.push({number,airline:text('.airline .text p'),date,depart,arrive,minutes});
      if(found.length>=120)break;
    }
    return found;
  },{...route,durations:week.durations});
  return {url:week.url,calendar,heading:week.heading,zones:week.zones,rows};
}

// A clock alone cannot tell whether a flight lands the same day. Convert the
// stated duration between the two airport time zones and require an exact
// match with the advertised local arrival, including daylight saving changes.
function airportClock(zone){
  if(typeof zone!=='string'||!zone.includes('/')||zone.length>64)return;
  try{
    const format=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,hourCycle:'h23',year:'numeric',
      month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
    return ms=>format.format(ms).replace(' ','T');
  }catch{return}
}

function arrivalFor(departure,minutes,local,there){
  const wall=Date.parse(departure+'Z');
  if(!Number.isFinite(wall))return;
  let utc=wall;
  for(let i=0;i<2;i++)utc+=wall-Date.parse(local(utc)+'Z');
  if(local(utc)!==departure)return;
  return there(utc+minutes*60000);
}

export function timetableRows(query,documents){
  const pages=timetablePages(query),options=[];
  const clock=/^(?:[01]\d|2[0-3]):[0-5]\d(?::00)?$/;
  for(const doc of Array.isArray(documents)?documents:[]){
    const route=pages.find(p=>p.url===doc?.url);
    if(!route||doc.calendar&&doc.calendar!==route.calendar||!Array.isArray(doc.rows)||!Array.isArray(doc.zones)||doc.zones.length!==2)continue;
    const {from,to,url}=route;
    const ports=typeof doc.heading==='string'&&doc.heading.match(/\b[A-Z]{3}\b/g);
    if(!ports||ports[0]!==from||ports[1]!==to)continue;
    const [local,there]=doc.zones.map(airportClock);
    if(!local||!there)continue;
    for(const row of doc.rows){
      if(!row||typeof row.airline!=='string'||!row.airline.trim()||row.airline.length>90||
        !/^(?!\d\d)[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(row.number)||row.date!==query.date||
        !clock.test(row.depart)||!clock.test(row.arrive)||!Number.isInteger(row.minutes)||row.minutes<1||row.minutes>1440)continue;
      const departure=query.date+'T'+row.depart.slice(0,5);
      const arrival=arrivalFor(departure,row.minutes,local,there);
      if(!arrival||arrival.slice(11)!==row.arrive.slice(0,5))continue;
      options.push({from,to,departure,arrival,minutes:row.minutes,airline:row.airline,number:row.number,stop:'直航',timetable:doc.calendar||url});
    }
  }
  return options;
}
