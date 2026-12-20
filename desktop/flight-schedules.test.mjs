import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {egoFlights,flightCards,departures,farePage} from './app/ego-flights.mjs';
import {readCalendar,readTimetable,timetablePages,timetableRows} from './app/flight-schedules.mjs';

const date='2035-12-31',returnDate='2036-01-07';
const query={from:['AAA'],to:['BBB','CCC'],date,returnDate,adults:2,nonstop:true,cabin:1};
const pages=timetablePages(query);
const sample={airline:'Test Air',number:'QA112',date,depart:'22:40:00',arrive:'00:45:00',minutes:125};
const doc=(index=0,rows=[sample])=>({url:pages[index].url,heading:'Origin (AAA) to City ('+pages[index].to+') flight schedule',
  zones:['Asia/Hong_Kong','Asia/Singapore'],rows});
const trip={airline:'Test Air',number:'QA112',departure:date+'T22:40',arrival:'2036-01-01T00:45',minutes:125,
  from:'AAA',to:'BBB',stop:'直航',round:true,total:700};
const other={...trip,number:'QB300',to:'CCC',airline:'Second Air'};
const back={...trip,from:'BBB',to:'AAA',departure:returnDate+'T15:30',arrival:returnDate+'T17:35',number:'QA113',total:1900};

test('require airport pair, exact calendar day, local times, and duration across two airport time zones',()=>{
  const [row]=timetableRows(query,[doc()]);
  assert.equal(row.arrival,'2036-01-01T00:45');
  assert.equal(row.minutes,125);
  assert.equal(row.number,'QA112');
  assert.equal(row.timetable,pages[0].url);
  for(const slice of [{zones:['Asia/Hong_Kong','America/New_York']},{url:pages[0].url+'?session=x'},{url:pages[1].url},
    {heading:'City (BBB) to Origin (AAA)'},{heading:undefined},{rows:null},{zones:[]},{zones:['/','/']}]){
    assert.deepEqual(timetableRows(query,[{...doc(),...slice}]),[]);
  }
  for(const patch of [{date:'2035-12-30'},{date:'2036-12-31'},{minutes:126},{minutes:'125'},{arrive:'25:00'},
    {depart:'22:40(+1)'},{airline:''},{number:'1234'},{number:'QA112 / QB433'}]){
    assert.deepEqual(timetableRows(query,[doc(0,[{...sample,...patch}])]),[]);
  }
  const single=doc(1,[{...sample,number:'3K904',arrive:'23:35',minutes:55}]);
  const rows=timetableRows(query,[doc(),single]);
  assert.equal(rows.length,2);
  assert.equal(rows[1].to,'CCC');
  assert.equal(rows[1].minutes,55);
  const cards=flightCards({...query,returnDate:undefined},rows.map(r=>({...r,total:450,round:false})));
  assert.equal(cards[0].offers[0].sourceUrl,pages[0].url);
  assert.equal(cards[1].offers[0].price,undefined);
  assert.match(cards[1].offers[0].priceBasis,/计划时刻/);
  const west=doc(0,[{...sample,depart:'09:00',arrive:'08:55',minutes:55}]);
  west.zones[1]='Asia/Bangkok';
  assert.equal(timetableRows(query,[west])[0].arrival,date+'T08:55');
  const summer={...query,date:'2035-07-15'};
  const east=doc(0,[{...sample,date:summer.date,depart:'23:00',arrive:'11:00',minutes:420}]);
  east.zones=['America/New_York','Europe/London'];
  assert.equal(timetableRows(summer,[east])[0].arrival,'2035-07-16T11:00');
});

const cell=(patch={},text='22:40')=>({
  textContent:text,parentElement:{querySelector:()=>({textContent:sample.number})},
  getAttribute:()=>'openDay(event, '+JSON.stringify({
    flight:sample.number,IATA:'QA',carrier:sample.airline,date,time:sample.depart,arrival_time:sample.arrive,
    elapsed_time:sample.minutes,codeshare_info:'ZZ 185',...patch,
  })+')',
});
const markup={
  body:{innerText:'Asia/Hong Kong (UTC+8)\nAsia/Singapore (UTC+8)'},
  querySelector:selector=>selector==='#tab0 h3'?{textContent:doc().heading}:null,
  querySelectorAll:()=>[cell(),cell({date:'2036-01-01'}),cell({flight:'XX001'}),cell({},'18:00'),
    {getAttribute:()=>'openDay(event, {bad'+date+'})'}],
};
const read=reader=>Function('document','location','date','return ('+reader.toString()+')(date)')(markup,new URL(pages[0].url),date);
test('weekly row details must agree with the printed departure and operating flight number, skipping codeshares',()=>{
  const record=read(readTimetable);
  assert.equal(record.rows.length,1);
  assert.deepEqual(record.rows[0],sample);
  assert.equal(timetableRows(query,[record]).length,1);
  assert.deepEqual(departures([trip,{...trip,total:800},other,...timetableRows(query,[record])]),[trip,other]);
});

test('outside the published week, the calendar must confirm the exact date, flight and both clocks',async()=>{
  const route=pages[0],origin=new URL(route.calendar);
  const reference=Function('document','location','return ('+readTimetable.toString()+')("2035-12-24")')(
    {...markup,querySelectorAll:()=>[cell()]},new URL(route.url));
  assert.deepEqual(timetableRows(query,[reference]),[]);
  async function read(patch={}){
    const values={dates:'1,11,31',day:31,month:'11',year:'2035',carrier:'QA',code:'QA 112',arrive:'00:45',
      label:'December 2035',url:origin,title:'Origin to City: AAA to BBB Flights + Flight Schedule',...patch};
    const page={waitForFunction:async()=>true,evaluate:async(fn,params)=>{
      const row={dataset:{dates:values.dates,airline:values.carrier},querySelector:selector=>({
        textContent:{'.flightno p':values.code,'.dep p':'22:40','.des p':values.arrive,'.airline .text p':sample.airline}[selector]})};
      const active={dataset:{date:String(values.day),year:values.year,month:values.month},offsetWidth:24};
      const dom={title:values.title,querySelector:selector=>selector.includes('data-date="1"')?active:
        selector.endsWith('nav-title')?{textContent:values.label}:null,
        querySelectorAll:selector=>selector.startsWith('#schedule-window')?[row]:[active]};
      return Function('document','location','params','return ('+fn.toString()+')(params)')(dom,values.url,params);
    }};
    const result=await readCalendar(page,route,Promise.resolve(reference),async()=>{},Date.now()+5000);
    return timetableRows(query,[result]);
  }
  const [matched]=await read();
  assert.equal(matched?.arrival,'2036-01-01T00:45');
  assert.equal(matched.timetable,route.calendar);
  for(const patch of [{dates:'1,3,11'},{day:30},{month:'10'},{year:'2036'},{label:'December 2034'},
    {title:'BBB to AAA Flights'},{carrier:'QB'},{code:'QB 112'},{arrive:'00:46'},{url:new URL(pages[1].calendar)}]){
    assert.deepEqual(await read(patch),[]);
  }
  assert.deepEqual(timetableRows(query,[{...doc(),calendar:pages[1].calendar}]),[]);
});

const marked=(marker,value)=>({stdout:marker+' '+JSON.stringify(value)});
test('the real generated startup script opens fare and schedule sources in parallel and emits actual departures first',async t=>{
  t.mock.method(Date,'now',()=>Date.parse('2035-12-21T12:00Z'));
  const events=[],seen=[],closed=[];
  const task={page:label=>({
    label,cdp:async(name,data)=>{
      if(name==='Target.getTargetInfo')return {targetInfo:{browserContextId:'test'}};
      assert.equal(data.setting,'denied');
    },
    goto:async href=>{seen.push(href);events.push('open')},
    evaluate:async reader=>{events.push('read');return read(reader)},
    close:async()=>{closed.push(label)},
  })};
  let count=1;
  task.newPage=async()=>task.page('p'+(++count));
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const run=async(_,[,,source])=>{
    if(source.includes('QUANDECK_PRICES'))return marked('QUANDECK_PRICES',null);
    if(source.includes('QUANDECK_SCHEDULE')){
      const logs=[];
      await new AsyncFunction('useTaskSpace','console',source)(async()=>task,{log:s=>logs.push(s)});
      assert.deepEqual(events.slice(0,4),Array(4).fill('open'));
      assert.deepEqual(seen.sort(),[farePage(query),farePage({...query,to:['CCC']}),...pages.map(p=>p.url)].sort());
      assert.deepEqual(closed.sort(),['p3','p4']);
      return {stdout:logs.join('\n')};
    }
    if(source.includes('QUANDECK_FLIGHTS')){
      events.push('fare list');
      return marked('QUANDECK_FLIGHTS',[other,trip]);
    }
    if(source.includes('QUANDECK_DETAILS')){
      events.push('returns');
      assert.match(source,/"p2",true/);
      return marked('QUANDECK_DETAILS',[[{...trip,returns:[back]}],[{...other,returns:[{...back,from:'CCC',number:'QB301',total:2100}]}]]);
    }
    if(source.includes('task.finish'))events.push('closed');
    return {};
  };
  const result=await egoFlights(query,{binary:'ego-browser',run,progress:cards=>{
    const first=cards[0].offers[0];
    events.push(first.priceBasis);
    assert.equal(first.price,undefined);
    assert.equal(first.flightNumber,cards.length===1?'QA112':'QB300');
  }});
  assert.deepEqual(events.slice(-5),['计划时刻 · 余票待核实','fare list','仅核实去程时刻','returns','closed']);
  assert.deepEqual(result.cards.map(c=>c.offers[0].price),[2100,1900]);
  assert.equal(result.cards[0].offers[0].sourceUrl,farePage({...query,to:['CCC']}));
  assert.equal(result.cards[1].offers[0].sourceUrl,farePage(query));
});

test('a late price retains a known flight number only with one matching airline, route, date, clocks and duration',async()=>{
  for(const [patch,extra,expected] of [[{},[],sample.number],[{carrier:'ZZ'},[],''],[{carrier:undefined},[],''],
    [{minutes:122},[],''],[{arrival:'2036-01-01T00:46'},[],''],[{},[{...sample,number:'QA113'}],'']]){
    const fare={...trip,airline:'Local carrier name',number:undefined,carrier:'QA',...patch};
    const result=await egoFlights(query,{binary:'ego-browser',run:async(_,[,,source])=>{
      if(source.includes('QUANDECK_PRICES'))return marked('QUANDECK_PRICES',null);
      if(source.includes('QUANDECK_SCHEDULE'))return marked('QUANDECK_SCHEDULE',{primary:'p1',documents:[doc(0,[sample,...extra])]});
      if(source.includes('QUANDECK_FLIGHTS'))return marked('QUANDECK_FLIGHTS',[fare]);
      if(source.includes('QUANDECK_DETAILS'))return marked('QUANDECK_DETAILS',[[{...fare,returns:[back]}]]);
      return {};
    }});
    const offer=result.cards[0].offers.find(row=>row.price);
    assert.equal(offer.flightNumber,expected);
    assert.equal(offer.segments[0].number,expected);
  }
});

test('a single initial fare does not suppress or inherit the independent quote for a different airport',async()=>{
  for(const swapped of [false,true]){
    const a={...trip,returns:[back]},b={...other,returns:[{...back,from:'CCC',number:'QB301',total:2100}]};
    const [first,second]=swapped?[b,a]:[a,b];
    const result=await egoFlights(query,{binary:'ego-browser',run:async(_,[,,source])=>{
      if(source.includes('QUANDECK_PRICES'))return marked('QUANDECK_PRICES',null);
      if(source.includes('QUANDECK_SCHEDULE'))return marked('QUANDECK_SCHEDULE',{primary:'p1',second:'p2',documents:[]});
      if(source.includes('QUANDECK_FLIGHTS'))return marked('QUANDECK_FLIGHTS',[swapped?other:trip]);
      if(source.includes('QUANDECK_DETAILS')){
        assert.ok(source.includes('"p2",true,{"pair":{"from":"AAA","to":"'+second.to+'"'));
        return marked('QUANDECK_DETAILS',[[first],[second]]);
      }
      return {};
    }});
    assert.deepEqual(result.cards.map(c=>[c.to,c.offers[0].flightNumber,c.offers[0].price]),
      [first,second].map(r=>[r.to,r.number,r.returns[0].total]));
  }
});

test('a single airport pair can return priced alternatives from different departures',async()=>{
  const solo={...query,to:['BBB']};
  const result=await egoFlights(solo,{binary:'ego-browser',run:async(_,[,,source])=>{
    if(source.includes('QUANDECK_PRICES'))return marked('QUANDECK_PRICES',null);
    if(source.includes('QUANDECK_SCHEDULE'))return marked('QUANDECK_SCHEDULE',{primary:'p1',second:'p2',documents:[]});
    if(source.includes('QUANDECK_FLIGHTS'))return marked('QUANDECK_FLIGHTS',[trip,{...other,to:'BBB'}]);
    if(source.includes('QUANDECK_DETAILS'))return marked('QUANDECK_DETAILS',[[{...trip,returns:[back]}],[{...other,to:'BBB',returns:[{...back,total:2200}]}]]);
    return {};
  }});
  assert.deepEqual(result.cards[0].offers.map(o=>[o.flightNumber,o.price]),[['QA112',1900],['QB300',2200]]);
});

test('a split CLI line can paint a real card before the slower page or second quote finishes',async()=>{
  const events=[];
  const run=(_,[,,source])=>{
    if(source.includes('QUANDECK_PRICES'))return Promise.resolve(marked('QUANDECK_PRICES',null));
    if(source.includes('task.finish'))return Promise.resolve({});
    if(source.includes('QUANDECK_FLIGHTS'))return Promise.resolve(marked('QUANDECK_FLIGHTS',[trip,other]));
    const opening=source.includes('QUANDECK_SCHEDULE');
    const child={stdout:new PassThrough(),stderr:new PassThrough()};
    const paired=[{...trip,returns:[back]}];
    const part=opening?doc():{index:0,rows:paired};
    const final=opening?marked('QUANDECK_SCHEDULE',{primary:'p1',second:'p2',documents:[doc()]})
      :marked('QUANDECK_DETAILS',[paired,[]]);
    const pending=new Promise(resolve=>setImmediate(()=>{
      const text='QUANDECK_PART '+JSON.stringify(part)+'\n';
      const stream=opening?child.stdout:child.stderr;
      stream.write('diagnostics\nQUANDECK_PART {invalid}\n'+text.slice(0,24));
      stream.end(text.slice(24));
      setImmediate(()=>{events.push(opening?'slow airport':'second quote');resolve(final)});
    }));
    pending.child=child;
    return pending;
  };
  const result=await egoFlights(query,{binary:'ego-browser',run,progress:cards=>{
    const offer=cards[0].offers[0];
    events.push(offer.price||offer.priceBasis);
  }});
  assert.deepEqual(events,['计划时刻 · 余票待核实','slow airport','仅核实去程时刻',1900,'second quote']);
  assert.equal(result.cards[0].offers[0].price,1900);
});

test('a slow fare source preserves the schedule while manual browser control stops every later round',async()=>{
  const kept=await egoFlights(query,{binary:'ego-browser',run:async(_,[,,source])=>{
    if(source.includes('QUANDECK_PRICES'))return marked('QUANDECK_PRICES',null);
    if(source.includes('QUANDECK_SCHEDULE'))return marked('QUANDECK_SCHEDULE',{primary:'p1',documents:[doc()]});
    throw Error('timed out');
  }});
  assert.equal(kept.cards[0].offers[0].sourceUrl,pages[0].url);
  assert.equal(kept.cards[0].offers[0].price,undefined);
  for(const disabled of [()=>{throw Error('The user now controls this task space')},()=>({stderr:'[12 "test" user_control: p1]'})]){
    let calls=0;
    const stopped=await egoFlights(query,{binary:'ego-browser',run:async()=>{calls++;return disabled()}});
    assert.equal(calls,1);
    assert.match(stopped.message,/控制权/);
    assert.deepEqual(stopped.cards,[]);
  }
});
