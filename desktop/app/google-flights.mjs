// Public Google Flights search links. Only the search criteria and, for the
// return list, a specific published departure are included. Never reuse a
// shopping session, selection token, account identifier or checkout URL.
export function googleFarePage(query,outbound){
  const field=(tag,bytes)=>[tag*8+2,...(bytes.length<128?[bytes.length]:[(bytes.length&127)|128,bytes.length>>7]),...bytes];
  const text=(tag,value)=>field(tag,[...Buffer.from(value)]);
  const airport=(tag,code)=>field(tag,[8,1,...text(2,code)]);
  const chosen=(flight,day)=>field(4,[...text(1,flight.from),...text(2,day),...text(3,flight.to),
    ...text(5,flight.number.slice(0,2)),...text(6,flight.number.slice(2))]);
  const leg=(day,from,to,pick)=>field(3,[
    ...text(2,day),
    ...pick?(pick.legs||[pick]).flatMap(flight=>chosen(flight,day)):[],
    ...query.nonstop?[40,0]:[],
    ...from.flatMap(code=>airport(13,code)),...to.flatMap(code=>airport(14,code)),
  ]);
  // Each airport is a separate location in the public search form.
  const {from,to,date,returnDate,adults,cabin}=query;
  const bytes=[8,28,16,2,...leg(date,from,to,outbound),
    ...returnDate?leg(returnDate,to,from):[],...Array(adults).fill([64,1]).flat(),72,cabin,
    112,1,130,1,11,8,255,255,255,255,255,255,255,255,255,1,152,1,returnDate?1:2];
  const url=new URL('https://www.google.com.hk/travel/flights/search');
  url.search=new URLSearchParams({tfs:Buffer.from(bytes).toString('base64url'),hl:'en',gl:'HK',curr:'HKD'});
  return url.href;
}

// Serialized for Ego Lite. Read only the public search form, the price and
// the corresponding expanded flight details. Do not activate selection,
// booking, price tracking, offers in ads or an airline's checkout.
export async function readGooglePage(page,target,details=false,hours){
  if(!details){
    const {targetInfo}=await page.cdp('Target.getTargetInfo');
    await page.cdp('Browser.setPermission',{permission:{name:'geolocation'},setting:'denied',
      origin:new URL(target).origin,browserContextId:targetInfo?.browserContextId});
    // Wait for a rendered quote, not the rest of the page (maps, charts
    // and secondary results can continue loading after the first flight).
    const deadline=Date.now()+4600;
    await page.goto(target,{timeout:4300,waitUntil:'commit'});
    await page.waitForFunction(()=>{
      const link=document.querySelector('li [role="link"][aria-label*="Hong Kong dollars"][aria-label*="Select flight"]');
      return !!link?.offsetHeight||document.body?.innerText.includes('No results returned');
    },undefined,{timeout:Math.max(300,deadline-Date.now()),polling:40});
  }else{
    await page.waitForFunction(()=>document.readyState!=='loading',undefined,{timeout:1200,polling:40});
  }
  return page.evaluate(async ({href,details,hours})=>{
    const requested=new URL(href),actual=new URL(location.href);
    if(actual.origin!==requested.origin||actual.pathname!==requested.pathname||
       actual.searchParams.get('tfs')!==requested.searchParams.get('tfs'))return;
    const shown=el=>el.offsetWidth>0&&el.offsetHeight>0;
    const visible=selector=>Array.from(document.querySelectorAll(selector)).filter(shown);
    const controls=visible('[role="combobox"]').map(el=>el.innerText.trim());
    const fields=visible('input[aria-label]');
    const value=name=>fields.find(el=>el.ariaLabel===name)?.value;
    const ports=name=>fields.find(el=>el.ariaLabel.startsWith(name))?.ariaLabel?.match(/\b[A-Z]{3}\b/g);
    const passengers=visible('button[aria-label*="passenger"]').find(el=>/^\d+ passengers?\b/.test(el.ariaLabel));
    const selected=visible('[aria-label="Change departing flight"]')[0];
    const form={controls,from:ports('Where from?'),to:ports('Where to?'),
      adults:passengers?.ariaLabel?.match(/^\d+/)?.[0],depart:value('Departure'),back:value('Return'),
      selected:selected?.parentElement?.innerText?.split('\n')[0],returning:!!selected,
      fees:document.body.innerText.match(/Prices include required taxes \+ fees for (\d+) adults?\b/)?.[1]};
    const selector='li [role="link"][aria-label*="Hong Kong dollars"][aria-label*="Select flight"]';
    const read=()=>visible(selector).filter(el=>/(?:Nonstop|1 stop) flight with /.test(el.ariaLabel)).slice(0,36).flatMap(link=>{
      const row=link.closest('li');
      const toggle=row.querySelector('button[aria-label^="Flight details."]');
      if(!toggle||!shown(toggle))return [];
      const text=row.innerText;
      const lines=text.split('\n').map(s=>s.trim());
      const price=lines.find(s=>/^HK\$[\d,]+$/.test(s));
      const open=toggle.getAttribute('aria-expanded')==='true';
      const transfer=link.ariaLabel.includes('. 1 stop flight with ');
      const points=open?lines.flatMap(line=>{
        const hit=/^(\d\d?:\d\d\s[AP]M).+?\(([A-Z]{3})\)/.exec(line);
        return hit?[{clock:hit[1].replace(/\s/g,' '),port:hit[2]}]:[];
      }):[];
      const route=points.length===(transfer?4:2)?points[0].port+'–'+points.at(-1).port:
        lines.find(s=>/^[A-Z]{3}–[A-Z]{3}$/.test(s));
      if(!route||!price||(!open&&!lines.includes(transfer?'1 stop':'Nonstop')))return [];
      const via=transfer?(points.length===4?points[1].port:
        lines[lines.indexOf('1 stop')+1]?.match(/\b([A-Z]{3})$/)?.[1]):undefined;
      const numbers=open?[...new Set([...row.querySelectorAll('span')].filter(shown)
        .map(s=>s.innerText.trim()).filter(s=>/^(?!\d\d)[A-Z0-9]{2}\s+\d{1,4}[A-Z]?$/.test(s)))]:[];
      const code=row.querySelector('[style*="/flights/airline_logos/"]')?.getAttribute('style')
        ?.match(/\/flights\/airline_logos\/\d+px\/([A-Z0-9]{2})\.png/)?.[1];
      const codes=numbers.map(value=>value.replace(/\s/g,''));
      return [{toggle:open?undefined:toggle,data:{route,price,label:link.ariaLabel.slice(0,650),carrier:code,
        ...transfer?{via,points,codes}:{number:codes.length===1?codes[0]:undefined}}}];
    });
    const initial=read();
    // Never queue two clicks on a disclosure before the page is interactive.
    // Prices are already visible. Only the subsequent round opens details.
    if(!details||!initial.length)return {form,rows:initial.map(entry=>entry.data)};
    // A later paint can introduce new eligible flights. Filter the current
    // list by local departure hour, never by the first paint's exact clocks.
    const relevant=({data})=>{
      if(!hours)return true;
      const clock=/ at (\d\d?):[0-5]\d\s+([AP]M) on /.exec(data.label);
      if(!clock)return false;
      const hour=Number(clock[1])%12+(clock[2]==='PM'?12:0);
      return hour>=hours[0]&&hour<hours[1];
    };
    const opened=new Set();
    const deadline=Date.now()+950;
    let current=initial;
    for(;;){
      for(const {toggle} of current.filter(relevant).slice(0,8)){
        if(!toggle||opened.has(toggle)||opened.size>=8)continue;
        opened.add(toggle);
        toggle.click();
      }
      // aria-expanded can change before the number is painted. Read the
      // price and number from a single row, including late direct flights.
      current=read();
      const targets=current.filter(relevant).slice(0,8);
      if(Date.now()>=deadline||targets.some(({data})=>data.number||data.codes?.length===2)&&
        (!hours||!targets.some(({data})=>!data.via&&!data.number)))break;
      await new Promise(resolve=>setTimeout(resolve,45));
      current=read();
    }
    return {form,rows:current.map(entry=>entry.data)};
  },{href:target,details,hours});
}

const short=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
const full=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric'});
const stamp=(day,clock)=>{
  const m=/^(1[0-2]|[1-9]):([0-5]\d) (AM|PM)$/.exec(clock);
  if(m&&day)return day+'T'+String(+m[1]%12+(m[3]==='PM'?12:0)).padStart(2,'0')+':'+m[2];
};
function airportSet(actual,expected){
  return Array.isArray(actual)&&actual.every(code=>expected.includes(code))&&expected.every(code=>actual.includes(code));
}

// Only construct two legs when the expanded same-day flights identify
// the same carrier, connecting airport and a positive, matching layover.
// Otherwise the public row remains a non-selectable lead for the itinerary.
function connection(row,option,label){
  const {points,codes,via}=row;
  const day=option.departure.slice(0,10);
  if(!option.arrival.startsWith(day)||!Array.isArray(points)||points.length!==4||
     !Array.isArray(codes)||codes.length!==2||!option.carrier||
     !codes.every(n=>/^(?!\d\d)[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(n)&&n.startsWith(option.carrier)))return;
  const ports=[option.from,via,via,option.to];
  if(!points.every((p,i)=>p?.port===ports[i]))return;
  const times=points.map(p=>stamp(day,p.clock));
  const layover=/Layover \(1 of 1\) is an? (?:(\d+) hr)?\s*(?:(\d+) min)? layover at /.exec(label);
  if(!layover||times.some(t=>!t)||times[0]!==option.departure||times[3]!==option.arrival||
    times[1]>=times[2]||Date.parse(times[2]+'Z')-Date.parse(times[1]+'Z')!==
      (60*Number(layover[1]||0)+Number(layover[2]||0))*60000)return;
  return codes.map((number,i)=>({number,airline:option.airline,from:ports[i*2],to:ports[i*2+1],
    departure:times[i*2],arrival:times[i*2+1]}));
}

// A round-trip search initially shows a "from" amount for each departure.
// A return page is tied to that selected flight by its public URL *and*
// by the summary displayed above the reversed leg. Its own price is the
// total for the pair. Never add two fares or use the calendar minimum.
export function googleRows(query,doc,outbound,allowReference=false){
  const {form,rows}=doc||{};
  const {from,to,date,returnDate,adults,cabin}=query;
  const round=!!returnDate;
  if(!form||!Array.isArray(rows)||!Array.isArray(form.controls)||
    !form.controls.includes(round?'Round trip':'One way')||
    !form.controls.includes(['Economy','Premium economy','Business','First'][cabin-1])||
    form.adults!==String(adults)||(form.fees!==String(adults)&&!(allowReference&&form.fees==null))||
    !airportSet(form.from,from)||!airportSet(form.to,to)||form.depart!==short.format(Date.parse(date))||
    (round?form.back!==short.format(Date.parse(returnDate)):!!form.back)||
    form.returning!==!!outbound||outbound&&(!round||form.selected!==outbound.from+'–'+outbound.to))return [];
  const day=outbound?returnDate:date;
  const dates=new Map([-1,0,1,2].map(offset=>{
    const time=Date.parse(day)+offset*86400000;
    return [full.format(time),new Date(time).toISOString().slice(0,10)];
  }));
  const options=[];
  for(const row of rows.slice(0,36)){
    if(typeof row?.label!=='string'||row.label.length>650||typeof row.route!=='string'||!/^[A-Z]{3}–[A-Z]{3}$/.test(row.route))continue;
    const [start,end]=row.route.split('–');
    if(outbound?start!==outbound.to||end!==outbound.from:!from.includes(start)||!to.includes(end))continue;
    const label=row.label.replace(/\s+/g,' ').trim();
    const info=/^From (\d{1,9}) Hong Kong dollars( round trip total)?\. (?:Nonstop|1 stop) flight with (.{1,90}?)\. Leaves .{1,140}? at (\d\d?:\d\d [AP]M) on ([A-Za-z]+, [A-Za-z]+ \d\d?) and arrives at .{1,140}? at (\d\d?:\d\d [AP]M) on ([A-Za-z]+, [A-Za-z]+ \d\d?)\. Total duration ([^.]{1,23})\./.exec(label);
    if(!info||!!info[2]!==round||!label.endsWith('Select flight'))continue;
    const total=Number(info[1]);
    if(!total||row.price!=='HK$'+total.toLocaleString('en-US'))continue;
    const departure=stamp(dates.get(info[5]),info[4]),arrival=stamp(dates.get(info[7]),info[6]);
    const duration=/^(?:(\d{1,2}) hr)?\s*(?:(\d{1,2}) min)?$/.exec(info[8]);
    const minutes=duration&&60*Number(duration[1]||0)+Number(duration[2]||0);
    if(!minutes||minutes>=2880||Number(duration[2]||0)>=60||!departure?.startsWith(day+'T')||!arrival||
      outbound&&departure<outbound.arrival)continue;
    const carrier=/^(?!\d\d)[A-Z0-9]{2}$/.test(row.carrier)?row.carrier:undefined;
    const number=/^(?!\d\d)[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(row.number)&&
      (!carrier||row.number.startsWith(carrier))?row.number:undefined;
    const airlineLogo=carrier?'https://www.gstatic.com/flights/airline_logos/70px/'+carrier+'.png':undefined;
    // The list sometimes renders before its tax/party footnote. Keep the
    // visible amount separate until that footnote confirms the total.
    const amount=form.fees==null?{displayPrice:total}:{total};
    const option={from:start,to:end,airline:info[3],carrier,airlineLogo,departure,arrival,minutes,...amount,round};
    if(label.includes('. 1 stop flight with ')){
      if(query.nonstop||!label.includes('Layover (1 of 1)')||!/^[A-Z]{3}$/.test(row.via)||
        [start,end].includes(row.via))continue;
      const legs=connection(row,option,label);
      options.push({...option,via:row.via,legs,stop:'1 stop',number:legs?.map(l=>l.number).join(' / ')});
    }else if(!row.via&&!label.includes('Layover (')){
      options.push({...option,number,stop:'直航'});
    }
  }
  return options;
}
