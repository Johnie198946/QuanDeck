import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {egoFlights,flightCards} from './app/ego-flights.mjs';
import {googleFarePage,googleRows,readGooglePage} from './app/google-flights.mjs';

const q={from:['AAA'],to:['BBB','CCC'],date:'2035-12-31',returnDate:'2036-01-07',adults:2,cabin:1,nonstop:true};
const form={from:['AAA'],to:['CCC','BBB'],depart:'Mon, Dec 31',back:'Mon, Jan 7',controls:['Round trip','Economy'],
  adults:'2',fees:'2',returning:false};
const departure={route:'AAA–BBB',carrier:'QA',price:'HK$1,280',
  label:'From 1280 Hong Kong dollars round trip total. Nonstop flight with Fixture Air. Leaves Origin at 11:30 PM on Monday, December 31 and arrives at Destination at 12:45 AM on Tuesday, January 1. Total duration 1 hr 15 min.   Select flight'};
const other={...departure,route:'AAA–CCC',carrier:'QB',number:'QB125',label:departure.label.replace('Fixture Air','Other Air')};
const selected={...form,selected:'AAA–BBB',returning:true};
const back={route:'BBB–AAA',carrier:'QA',price:'HK$1,395',
  label:'From 1395 Hong Kong dollars round trip total. Nonstop flight with Fixture Air. Leaves Destination at 12:30 PM on Monday, January 7 and arrives at Origin at 1:50 PM on Monday, January 7. Total duration 1 hr 20 min. Select flight'};
const numbered={...departure,number:'QA123'};
const [out]=googleRows(q,{form,rows:[numbered]});
const marked=data=>({stderr:'[ready]\nQUANDECK_PRICES '+JSON.stringify(data)+'\n'});

test('a late tax footnote is optional for display only, never for the verified fare',()=>{
  const doc={form:{...form,fees:undefined},rows:[numbered]};
  const [row]=googleRows(q,doc,undefined,true);
  assert.equal(row.total,undefined);
  assert.equal(row.displayPrice,1280);
  const ref=flightCards(q,[row],undefined,undefined,googleFarePage)[0].offers[0];
  assert.equal(ref.referenceFare.price,1280);
  assert.equal(ref.startingPrice,undefined);
  assert.equal(ref.price,undefined);
  assert.deepEqual(googleRows(q,{...doc,form:{...doc.form,fees:'1'}},undefined,true),[]);
  assert.deepEqual(googleRows(q,{...doc,form:{...doc.form,adults:'1'}},undefined,true),[]);
  assert.deepEqual(googleRows(q,{...doc,rows:[{...numbered,price:'HK$1,279'}]},undefined,true),[]);
});

test('public search URL carries the requested party and a precise departing flight without a shopping session',()=>{
  const clean=new URL(googleFarePage({...q,notes:'private words',token:'do not include'}));
  assert.equal(clean.origin+clean.pathname,'https://www.google.com.hk/travel/flights/search');
  assert.deepEqual([...clean.searchParams.keys()],['tfs','hl','gl','curr']);
  const decoded=url=>Buffer.from(new URL(url).searchParams.get('tfs'),'base64url').toString('latin1');
  for(const part of [...q.from,...q.to,q.date,q.returnDate])assert.ok(decoded(clean).includes(part));
  assert.doesNotMatch(decoded(clean),/private|token|include|QA/);
  const pair=googleFarePage(q,out);
  assert.match(decoded(pair),/QA.*123/);
  assert.notEqual(pair,googleFarePage(q,{...out,number:'QA321'}));
  for(const change of [{adults:1},{cabin:2},{nonstop:false},{to:['BBB']},{returnDate:undefined}]){
    assert.notEqual(googleFarePage({...q,...change}),clean.href);
  }
});

test('collect only matching visible prices and never pair a search minimum with a return or sum two quotes',()=>{
  assert.deepEqual([out.departure,out.arrival,out.minutes,out.total],['2035-12-31T23:30','2036-01-01T00:45',75,1280]);
  const preview=flightCards(q,[out],undefined,undefined,googleFarePage)[0].offers[0];
  assert.equal(preview.price,undefined);
  assert.equal(preview.startingPrice,1280);
  assert.equal(preview.priceBasis,'2 人往返起价');
  assert.equal(preview.returnSegments,undefined);
  assert.equal(flightCards(q,[out])[0].offers[0].startingPrice,undefined);
  const matches=googleRows(q,{form:selected,rows:[back]},out);
  const offer=flightCards(q,[out],[matches],undefined,googleFarePage)[0].offers[0];
  assert.equal(offer.price,1395);
  assert.equal(offer.startingPrice,undefined);
  assert.equal(offer.priceBasis,'2 人往返总价');
  assert.equal(offer.sourceUrl,googleFarePage(q,out));
  assert.equal(offer.returnSegments[0].arrival,'2036-01-07T13:50');
  assert.equal(googleRows(q,{form,rows:[{...departure,number:'QB543'}]})[0].number,undefined);
  for(const invalid of [{controls:['Round trip','Business']},{controls:['One way','Economy']},{to:['BBB']},
    {from:['BBB']},{adults:'1'},{fees:'1'},{fees:undefined},{depart:'Mon, Dec 30'},{back:''},{returning:true}]){
    assert.deepEqual(googleRows(q,{form:{...form,...invalid},rows:[numbered]}),[]);
  }
  for(const invalid of [{price:'HK$1,279'},{price:'$1,280'},{route:'AAA–DDD'},{route:'BBB–AAA'},
    ...['round trip total','From','11:30 PM','December 31','Nonstop','1 hr 15 min','Select flight'].map(s=>({label:departure.label.replace(s,'wrong')}))]){
    assert.deepEqual(googleRows(q,{form,rows:[{...numbered,...invalid}]}),[]);
  }
  for(const doc of [{form,rows:[back]},{form:{...selected,selected:'AAA–CCC'},rows:[back]},
    {form:selected,rows:[{...back,route:'CCC–AAA'}]},{form:selected,rows:[{...back,label:back.label.replace('January 7','January 8')}]}]){
    assert.deepEqual(googleRows(q,doc,out),[]);
  }
});

test('first public price is read without opening any detail, even before page load, and redirects are rejected',async()=>{
  const target=googleFarePage(q);
  let href=target,clicks=0,wait,permission;
  const shown={offsetWidth:12,offsetHeight:14};
  const button={...shown,getAttribute:()=>null,click:()=>{clicks++}};
  const li={innerText:'Fixture Air\nAAA–BBB\nNonstop\nHK$1,280',querySelector:s=>s.startsWith('button')?button:null};
  const link={...shown,ariaLabel:departure.label,closest:()=>li};
  const document={body:{innerText:'Prices include required taxes + fees for 2 adults.'},
    querySelectorAll:selector=>selector.startsWith('li ')?[link,{...link,offsetWidth:0}]:
      selector.startsWith('input')?[['Where from? AAA'],['Where to? BBB CCC'],['Departure',form.depart],['Return',form.back]]
        .map(([ariaLabel,value])=>({...shown,ariaLabel,value})):
      selector.startsWith('button')?[{...shown,ariaLabel:'2 passengers'}]:
      selector.includes('combobox')?form.controls.map(innerText=>({...shown,innerText})):[]};
  const page={cdp:async(name,args)=>{if(args)permission=args;return {targetInfo:{browserContextId:'test'}}},
    goto:async(url,opts)=>{assert.equal(url,target);wait=opts.waitUntil},
    waitForFunction:async()=>true,evaluate:(fn,options)=>runInNewContext('('+fn+')(options)',{options,URL,document,location:{href}})};
  const data=await readGooglePage(page,target);
  assert.equal(clicks,0);
  assert.equal(wait,'commit');
  assert.equal(permission.setting,'denied');
  assert.equal(permission.permission.name,'geolocation');
  assert.equal(googleRows(q,data).length,1);
  // The desired departure is ninth, below the eight-disclosure limit.
  // The earlier flights must not be opened, even when already visible.
  const earlier={...link,ariaLabel:departure.label.replace('11:30 PM','11:30 AM')};
  let opened=false;
  const late={...link,closest:()=>({...li,
    querySelector:s=>s.startsWith('button')?{...shown,getAttribute:()=>String(opened),click:()=>{opened=true}}:null,
    querySelectorAll:()=>[{...shown,innerText:'QA 123'}]})};
  const fields=document.querySelectorAll;
  document.querySelectorAll=s=>s.startsWith('li ')?[...Array(8).fill(earlier),late]:fields(s);
  const detailed=await readGooglePage(page,target,true,[18,24]);
  assert.equal(detailed.rows[8].number,'QA123');
  assert.equal(clicks,0);
  for(href of [target.replace('www.google.com.hk','example.org'),googleFarePage({...q,adults:1}),target.replace('/search','/booking')]){
    assert.equal(await readGooglePage(page,target),undefined);
  }
});

test('Ego streams the first fare and each pair before later searches, enriching re-ordered rows by itinerary',async()=>{
  const stages=[],scripts=[];
  const docs=[{form,rows:[departure,other]}, {form,rows:[other,numbered]},
    {form:selected,rows:[back]}, {form:selected,rows:[{...back,price:'HK$1,398',label:back.label.replace('1395','1398'),number:'QA124'}]},
    {form:{...selected,selected:'AAA–CCC'},rows:[{...back,route:'CCC–AAA',carrier:'QB',number:'QB126'}]}];
  const run=async(_,[,,source])=>{
    scripts.push(source);
    if(source.includes('task.finish'))return {};
    if(!source.includes('QUANDECK_PRICES'))throw Error('unexpected fallback');
    if(scripts.length===2)assert.equal(stages[0][0].startingPrice,1280);
    if(scripts.length===4)assert.equal(stages.at(-1)[0].price,1395);
    if(scripts.length===5)assert.equal(stages.at(-1)[0].returnSegments[0].number,'QA124');
    return marked(docs.shift());
  };
  const result=await egoFlights(q,{run,binary:'ego-browser',progress:cards=>stages.push(cards.flatMap(c=>c.offers))});
  assert.equal(docs.length,0);
  assert.equal(scripts.length,6);
  assert.equal(scripts.filter(s=>s.includes('createTaskSpace')).length,1);
  assert.match(scripts.at(-1),/task.finish/);
  assert.ok(scripts[2].includes(googleFarePage(q,out)));
  assert.equal(stages[0][0].flightNumber,'');
  assert.deepEqual(stages.map(s=>s.filter(o=>o.price).length),[0,0,1,1,2]);
  assert.deepEqual(result.cards.map(c=>[c.to,c.offers[0].flightNumber,c.offers[0].price]),[['BBB','QA123',1398],['CCC','QB125',1395]]);
  assert.equal(result.url,googleFarePage(q));
});

test('check the requested times before shortlisting or disclosing prices, including late results beyond the first eight',async()=>{
  const query={...q,departureHours:[18,24],returnHours:[12,18]};
  const early=Array.from({length:10},(_,i)=>({...departure,number:'QA'+(300+i),
    label:departure.label.replace('11:30 PM','8:'+String(10+i)+' AM')}));
  const redEye={...back,price:'HK$750',label:back.label.replace('1395','750').replace('12:30 PM','2:30 AM')};
  const priced={...back,number:'QA124'};
  const docs=[{form,rows:[...early,departure,other]},{form,rows:[other,...early,numbered]},
    {form:selected,rows:[redEye,priced]},
    {form:{...selected,selected:'AAA–CCC'},rows:[{...priced,route:'CCC–AAA',carrier:'QB',number:'QB126'}]}];
  const stages=[],scripts=[];
  const run=async(_,[,,script])=>{
    if(script.includes('task.finish'))return {};
    scripts.push(script);
    return marked(docs.shift());
  };
  const result=await egoFlights(query,{binary:'ego-browser',run,progress:cards=>stages.push(cards.flatMap(c=>c.offers))});
  assert.equal(docs.length,0);
  assert.ok(scripts[1].includes('[18,24]'));
  assert.ok(scripts[2].includes(googleFarePage(query,out)));
  for(const offers of stages)for(const offer of offers){
    assert.equal(offer.departure,out.departure);
    assert.equal(offer.startingPrice,undefined);
    if(offer.price)assert.equal(offer.returnSegments[0].departure,'2036-01-07T12:30');
  }
  assert.deepEqual(result.cards.flatMap(c=>c.offers.map(o=>o.price)),[1395,1395]);
});

test('a timed departure and its return can both arrive after the first, out-of-window paint',async()=>{
  const query={...q,departureHours:[18,24],returnHours:[12,18]};
  const morning={...numbered,label:departure.label.replace('11:30 PM','8:30 AM')};
  const dawn={...back,number:'QA401',label:back.label.replace('12:30 PM','4:30 AM')};
  const docs=[{form,rows:[morning]},{form,rows:[morning,numbered,other]},
    {form:selected,rows:[dawn]},{form:selected,rows:[dawn,{...back,number:'QA124'}]},
    {form:{...selected,selected:'AAA–CCC'},rows:[{...back,route:'CCC–AAA',carrier:'QB',number:'QB126'}]}];
  const scripts=[];
  const run=async(_,[,,script])=>{
    if(script.includes('task.finish'))return {};
    scripts.push(script);
    return marked(docs.shift());
  };
  const r=await egoFlights(query,{binary:'ego-browser',run});
  assert.equal(docs.length,0);
  assert.ok(scripts[1].includes('[18,24]')&&scripts[3].includes('[12,18]'));
  assert.deepEqual(r.cards.flatMap(c=>c.offers.map(o=>[o.flightNumber,o.returnSegments?.[0]?.number,o.price])),
    [['QA123','QA124',1395],['QB125','QB126',1395]]);
});

test('one-way fares are directly comparable and a browser handoff never triggers a retry or cleanup round',async()=>{
  const query={...q,returnDate:undefined};
  const single={form:{...form,back:undefined,controls:['One way','Economy']},
    rows:[numbered,other].map(r=>({...r,label:r.label.replace(' round trip total','')}))};
  let calls=0;
  const result=await egoFlights(query,{binary:'ego-browser',run:async()=>{calls++;return marked(single)}});
  assert.equal(calls,2);
  assert.equal(result.cards.length,2);
  assert.equal(result.cards[0].offers[0].priceBasis,'2 人单程总价');
  assert.equal(result.cards[0].offers[0].price,1280);
  calls=0;
  const stopped=await egoFlights(q,{binary:'ego-browser',run:async()=>++calls===1?marked({form,rows:[numbered]}):{stderr:'[user_control]'}});
  assert.equal(calls,2);
  assert.match(stopped.message,/交还/);
  assert.equal(stopped.cards[0].offers[0].startingPrice,1280);
});

test('a connection needs a continuous itinerary, two verified flight numbers and a matching layover',()=>{
  const mixed={...q,nonstop:false};
  const transfer={route:'AAA–BBB',via:'DDD',price:'HK$1,500',carrier:'QA',
    label:'From 1500 Hong Kong dollars round trip total. 1 stop flight with Fixture Air. Leaves Origin at 8:00 AM on Monday, December 31 and arrives at Destination at 2:00 PM on Monday, December 31. Total duration 6 hr. Layover (1 of 1) is a 2 hr layover at DDD Airport in Test City. Select flight'};
  const itinerary={...transfer,codes:['QA123','QA222'],points:[
    {clock:'8:00 AM',port:'AAA'},{clock:'10:00 AM',port:'DDD'},{clock:'12:00 PM',port:'DDD'},{clock:'2:00 PM',port:'BBB'}]};
  assert.deepEqual(googleRows(q,{form,rows:[itinerary]}),[]);
  const [lead]=googleRows(mixed,{form,rows:[transfer]});
  const unpaired=flightCards(mixed,[lead],undefined,undefined,googleFarePage)[0].offers[0];
  assert.deepEqual([unpaired.stops,unpaired.via,unpaired.startingPrice,unpaired.segments],[1,'DDD',1500,undefined]);
  const [option]=googleRows(mixed,{form,rows:[itinerary]});
  assert.equal(option.legs[0].arrival,'2035-12-31T10:00');
  assert.equal(option.legs[1].departure,'2035-12-31T12:00');
  const pairedResult=flightCards(mixed,[option],[googleRows(mixed,{form:selected,rows:[back]},option)],undefined,googleFarePage)[0].offers[0];
  assert.equal(pairedResult.segments.length,2);
  assert.equal(pairedResult.price,1395);
  assert.equal(pairedResult.stops,1);
  assert.equal(pairedResult.sourceUrl,googleFarePage(mixed,option));
  for(const edit of [{codes:['QA111','QB123']},{codes:['QA123']},{via:'EEE'},
    {label:itinerary.label.replace('2 hr layover','3 hr layover')},
    {points:itinerary.points.map((p,i)=>i===1?{...p,port:'CCC'}:p)}]){
    const [invalid]=googleRows(mixed,{form,rows:[{...itinerary,...edit}]});
    assert.equal(invalid.legs,undefined);
    assert.equal(invalid.number,undefined);
  }
});

test('partial public quotes survive an unavailable fallback and never upgrade unrelated schedules',async()=>{
  const initial={form,rows:[numbered,other]},offered={form:selected,rows:[{...back,number:'QA124'}]};
  const priceDocs=[initial,offered,null];
  const stages=[];
  const run=async(_,[,,script])=>{
    if(script.includes('QUANDECK_PRICES'))return marked(priceDocs.shift());
    if(script.includes('QUANDECK_SCHEDULE'))return {stdout:'QUANDECK_SCHEDULE {"primary":"p1","documents":[]}'};
    if(script.includes('QUANDECK_FLIGHTS'))return {stdout:'QUANDECK_FLIGHTS []'};
    if(script.includes('task.finish'))return {};
    throw Error('Unexpected query');
  };
  const result=await egoFlights(q,{run,binary:'ego-browser',progress:cards=>stages.push(cards)});
  assert.equal(priceDocs.length,0);
  assert.equal(stages[0][0].offers[0].startingPrice,1280);
  assert.equal(result.cards[0].offers[0].price,1395);
  assert.equal(result.cards[1].offers[0].startingPrice,1280);
  assert.equal(result.cards[1].offers[0].price,undefined);
  assert.match(result.message,/1 个往返总价/);
});
