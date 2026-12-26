import {createHash,randomUUID} from 'node:crypto';
import {attachIdeaSource,attachIdeaArticles,findIdeaSources} from './travel-ideas.mjs';
import {publicName} from './travel-locations.mjs';
import {admissionVenue,readBudget} from './travel-budget.mjs';

// A quick edit of this note can recheck a public page directly. Keep only a
// bounded set of public card fields and fingerprints in memory. No user brief,
// draft, web page body, conversation or private profile enters this index.
const recent=new Map();
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fingerprint=page=>digest([page.url,page.title,page.text]);
function forget(key){
  clearTimeout(recent.get(key)?.timer);
  recent.delete(key);
}
function remember(key,record){
  forget(key);
  if(recent.size>=72)forget(recent.keys().next().value);
  recent.set(key,{...record,timer:setTimeout(()=>recent.delete(key),15*60*1000).unref()});
}

// A saved segment may add places while the previous one is being checked.
// Limit both workers and places in flight.
export function planSources(result,{ask,guard,publish,reader,signal,intent,connection}){
  const {planning}=result;
  const seen=new Set(),active=new Set(),jobs=[],pages=new Map(),tickets=new Map(),verified=new Map();
  let busy=0,complete=false;
  const same=(a,b)=>a&&b&&a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[6]===b[6];
  function merge(final,media){
    // Always build in itinerary order, even when a later page arrived first.
    for(const row of final.places){
      const page=pages.get(row[0]);
      if(row[5]||!same(page?.row,row))continue;
      const profile=attachIdeaSource(final,row,page.title,page.url);
      if(!profile)continue;
      for(const k of ['tips','address','hours','transport'])if(page.profile[k])profile[k]=page.profile[k];
      if(page.profile.aliases.length)profile.aliases=[...new Set([...page.profile.aliases,...profile.aliases])].slice(0,2);
    }
    if(complete&&media)attachIdeaArticles(final,media);
  }
  function update(){
    const {shape,ground}=result;
    if(complete)merge(shape,ground?.media);
    planning.sourced=shape.places.filter(r=>r[5]||same(pages.get(r[0])?.row,r)).length;
    planning.sources=!shape.places.length?'skipped':!complete&&seen.size?'running':
      planning.sourced===shape.places.length?'done':complete?'partial':'running';
  }
  function publishPages(){
    update();
    // Preserve any unsaved streamed rows while another day is being drafted.
    const full=result.shape.days.length===planning.total;
    if(!full||active.size>1)publish(full?'checking':'searching',full);
  }
  async function read(url){
    const stop=AbortSignal.any([signal,AbortSignal.timeout(4000)]);
    try{
      const page=await reader(url,{signal:stop,fullArticle:true});
      if(!stop.aborted&&page?.url===url&&page.text)return page;
    }catch{guard()}
  }
  function index(row,withFee){
    return result.noteId&&connection?.connectionId&&digest([result.noteId,connection.connectionId,
      connection.tool,connection.model,row[1],row[2],row[3],row[6],withFee]);
  }
  async function restore(row,key,previous){
    const page=await read(previous.url);
    guard();
    if(recent.get(key)!==previous)return;
    if(!page||previous.digest!==fingerprint(page))return forget(key);
    const {title,url,profile,price,tariff}=previous;
    pages.set(row[0],{row,title,url,profile,price,tariff,read:true});
  }
  async function verify(saved,offer,withFee){
    const {row,title,url,profile}=saved;
    const key=index(row,withFee);
    if(!offer||!key&&!withFee)return;
    const page=await read(url);
    guard();
    if(!page)return;
    saved.read=true;
    const price=offer.fee&&confirmAdmission(row,offer,page);
    if(price)saved.price=price;
    const text=fold(page.title+' '+page.text);
    const named=[row[1],row[6]].some(n=>publicName(n)&&text.includes(fold(n)));
    const translated=publicName(offer.alias)&&latin(offer.alias)&&!latin(row[1])&&
      fold(page.title||'').includes(fold(offer.alias))&&!row[6];
    if(key&&(price||(named||translated)&&locality(text,row[2],offer.city))){
      const {tips,address,hours,transport,aliases}=profile;
      saved.key=key;
      verified.set(key,{digest:fingerprint(page),title,url,profile:{tips,address,hours,transport,aliases},price});
    }
  }
  async function lookup(batch,admission){
    const checks=[];
    for(const row of batch.places){
      const key=index(row,row===admission),previous=key&&recent.get(key);
      if(previous)checks.push(restore(row,key,previous));
    }
    if(checks.length){
      await Promise.all(checks);
      guard();
      batch.places=batch.places.filter(row=>!pages.has(row[0]));
      publishPages();
    }
    const ticket=admission?.[0];
    if(batch.places.length){
      // A page changing must not discard other freshly confirmed sources
      // in its group or ask the agent to quote an already confirmed fee.
      const offers=new Map();
      const found=await findIdeaSources(batch,guide=>ask(guide,undefined,'idea-sources',randomUUID()),
        undefined,{admission:pages.has(ticket)?undefined:ticket,accept:item=>offers.set(item.id,item)}).catch(()=>undefined);
      guard();
      if(found?.length){
        const pending=[];
        for(const row of batch.places){
          const source=batch.sources.find(s=>s[0]===row[5]);
          if(!source)continue;
          const profile=batch.profiles.find(p=>p.id===row[0]);
          const saved={row,title:source[1],url:source[2],profile};
          pages.set(row[0],saved);
          pending.push(verify(saved,offers.get(row[0]),row===admission));
        }
        publishPages();
        await Promise.all(pending);
      }
    }
    return pages.get(ticket)?.price;
  }
  async function run(batch,admission){
    const n=batch.places.length;
    while(active.size>=3||busy+n>6)await Promise.race(active);
    guard();
    busy+=n;
    const job=lookup(batch,admission).catch(()=>undefined).finally(()=>{
      active.delete(job);
      busy-=n;
    });
    active.add(job);
    return job;
  }
  function advance(){
    guard();
    const {shape}=result;
    const missing=shape.places.filter(r=>!r[5]&&!seen.has(r[0])&&publicName(r[1])&&publicName(r[2]));
    for(const row of missing)seen.add(row[0]);
    if(!missing.length){update();return}
    const size=Math.min(3,Math.ceil(missing.length/3));
    for(let i=0;i<missing.length;i+=size){
      const places=missing.slice(i,i+size);
      const profiles=places.map(([id])=>({id,aliases:[],sources:''}));
      const batch={places:structuredClone(places),profiles,sources:[]};
      // At most one simple admission per small group. Keep multi-rate
      // attractions and the rest of the pricing work independent.
      const candidates=size<=2&&planning.flexible&&(planning.total===1||planning.ownStay)&&!special.test(intent)?
        batch.places.filter(row=>!special.test(row[1]+' '+row[3])&&admissionVenue(row)):[];
      const admission=candidates.find(row=>/公园|植物园/.test(row[1]))||candidates[0];
      const job=run(batch,admission).catch(()=>undefined);
      jobs.push(job);
      if(admission)tickets.set(admission[0],{row:admission,job});
    }
    update();
  }
  function ticket(shape,task){
    if(task.category!=='ticket'||task.day||task.continuous||task.fee||task.refs?.length)return;
    const e=shape.days[task.i]?.events[task.k];
    const hit=tickets.get(e?.[7]);
    if(!hit||!same(hit.row,shape.places.find(r=>r[0]===e[7]))||task.label!==hit.row[1]||
      e[2]!=='visit'||e[10]||special.test(e[3]+' '+e[6]))return;
    return hit.job.then(quote=>{
      if(!quote)return;
      const price=[task.key,...quote];
      if(readBudget({prices:[price]},[task],{},intent).prices.length)return price;
    });
  }
  function reference(shape,task){
    if(task.category!=='ticket'||task.refs?.length)return task;
    const id=shape.days[task.i]?.events[task.k]?.[7];
    const page=pages.get(id);
    if(!page?.read||page.url.length>300||page.row[1]!==task.label||!same(page.row,shape.places.find(r=>r[0]===id)))return task;
    // A prior price list is a navigation hint only. The current agent must
    // recheck the applicable date, conditions and amount independently.
    return {...task,refs:page.tariff?[page.tariff,page.url]:[page.url]};
  }
  async function finish(){
    await Promise.all(jobs);
    guard();
    complete=true;
    update();
    publish('checking',true);
  }
  function retain(){
    for(const item of result.budget?.prices||[]){
      if(item.category!=='ticket'||item.source.length>300||/[?#]/.test(item.source))continue;
      const id=result.shape.days[item.i]?.events[item.k]?.[7];
      const saved=pages.get(id),record=verified.get(saved?.key);
      if(!record||item.source===record.url||saved.row[1]!==item.label||
        !same(saved.row,result.shape.places.find(r=>r[0]===id)))continue;
      record.tariff=item.source;
    }
    for(const [key,entry] of verified)remember(key,entry);
  }
  return {advance,finish,merge,update,ticket,reference,retain};
}

// Composite attractions, temples, rides and passes often have multiple
// compulsory charges. Price those separately from the start.
const special=/寄存|储物|行李保管|停车|站台|入浴|温泉|滑雪|游船|索道|导览|讲解|演出|体验费|展览|特展|活动票|夜场|夜游|限时|套票|联票|通票|半价|折扣|优惠|儿童|孩子|小孩|亲子|带娃|学生|老人|老年|长者|团体|会员|居民|免费日|免票日|备用|备选|二次入|child|senior|student|discount|pass\b/i;
export function ordinaryAdmissions(tasks,intent){
  return !special.test(intent)&&tasks.every(t=>t.category==='ticket'&&!t.continuous&&!special.test(t.label+t.hint));
}
const conditional=/仅限|凭证|仅[对限]|每周|周[一二三四五六日末]|节假日|节日期间|淡季|旺季|限量|限免|另[付购收]|另外收费|专享|特定日期|指定日|仅当日|期间|例外|儿童|学生|老年|长者|居民|会员|持证|限定|のみ|に限り|曜日|祝日|期間|小人|子供|会員|別途|有料|除く|\b(?:only|except|seasonal|(?:peak|high|low) season|selected dates?|discount|until|extra charge|surcharge|free for|holidays?|weekends?|students?|children|seniors?|residents?|members?)\b/i;

// Require the cited statement in the venue's own section. A second park
// further down a city guide can have an identical "Tickets: Free" line.
const fold=s=>s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const latin=s=>/^[a-z][a-z '’-]{3,}$/i.test(s);
function locality(text,region,city){
  return text.includes(fold(region))||publicName(city)&&!latin(region)&&latin(city)&&text.includes(fold(city));
}
const districtHeading=/^(\p{Script=Han}{2,8}) (.+)$/u;
function section(lines,index,name){
  for(let k=index;k>=0&&k>=index-7;k--){
    const line=lines[k];
    if(line===name||line.endsWith(' ('+name+')')&&latin(line.split(' (')[0]))
      return !lines.some(other=>other.match(districtHeading)?.[2]===name);
    if(k===index)continue;
    if(conditional.test(line))return false;
    // City guides may prefix a park heading with the district. Require the
    // same district in the very next address, never just a name suffix.
    const heading=line.match(districtHeading);
    if(heading?.[2]===name){
      const district=lines[k+1].match(/^地址:\s*(\p{Script=Han}{2,8}?)[区县市]/u);
      return district?.[1]===heading[1]&&!lines.some(other=>other!==line&&
        (other===name||other.match(districtHeading)?.[2]===name));
    }
    if(line.includes(name)&&/\[photo[^\]]*\]$/i.test(line))continue;
    if(/^(?:地址|住所|开放时间|開園時間|交通|location|address|opening hours|getting there)\s*:/i.test(line))continue;
    // Other headings, prices, and conditional days break the association.
    if(/门票|票价|优惠|入场|免费|入[園場館]料|無料|tickets?|admission|free\b/i.test(line)||
      !/[。！？.!?]$/.test(line)&&line.length<80)return false;
  }
  return false;
}
const complimentary=/^(?:(?:门票|票价|入园|入场|入馆|参观)\s*:?\s*免费(?:开放)?|免费(?:入园|入场|参观|开放|对外开放)|入[園場館]料\s*:\s*無料|(?:admission|entrance|entry|tickets?)(?: fee| price)?(?:\s*:\s*| is )free|free (?:admission|entry))[。.！!]?$/;
function exactAmount(line,amount,currency){
  if(amount===0)return complimentary.test(line);
  const price=line.match(/^(?:普通)?(?:成人门票|成人票|成人|adults?|adult admission)\s*:?\s*(\d+(?:\.\d+)?)\s*(元|円|yuan|jpy|cny|usd|eur|hkd|krw)(?:\/人)?[。.]?$/)||
    line.match(/^(?:ticket price|admission|entrance fee)\s*:\s*(\d+(?:\.\d+)?)\s*(yuan|jpy|cny|usd|eur|hkd|krw) for adults\.?$/);
  if(!price||Number(price[1])!==amount)return false;
  const unit=price[2];
  return ({元:'CNY',円:'JPY',yuan:'CNY'}[unit]||unit.toUpperCase())===currency;
}
function freeDeclaration(sentence,names){
  // The subject must be the venue itself. A branch, a concession inside
  // the park, a different subject or a restricted group changes the rate.
  const current=sentence.match(/^(?:目前|现在|如今的|当前)(.+)$/)?.[1];
  if(!current||conditional.test(current))return false;
  return names.some(name=>{
    if(!current.startsWith(name))return false;
    const parts=current.slice(name.length).split(',');
    if(!/^(?:并|已|现已)?(?:实行|常年|全年)免费对外开放$/.test(parts.pop()))return false;
    return parts.every(p=>/^(?:经(?:投资|全面|重新)?(?:改建|改造|翻新|修缮)(?:后|于\d{4}年竣工)|成为(?:一座)?(?:开放式|敞开式)(?:公园|园区|场馆))$/.test(p));
  });
}
function confirmAdmission(row,{id,url,fee,alias,city},page){
  const [amount,currency,quote]=fee;
  if(id!==row[0]||typeof quote!=='string'||quote.length>100||quote.trim().length<4||
    !Number.isFinite(amount)||amount<0||typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency))return;
  if(page.url!==url)return;
  const lines=page.text.split('\n').map(fold).filter(Boolean);
  const header=fold(page.title+' '+page.text);
  const names=[row[1],row[6]].filter(publicName).map(fold);
  if(!row[6]&&names[0]?.endsWith('园'))names.push(names[0].slice(0,-1)+'園');
  // Only accept translated headings when the page independently names the
  // locality. Never substitute another same-language branch or district.
  if(!locality(header,row[2],city))return;
  if(!row[6]&&!latin(row[1])&&publicName(alias)&&latin(alias))names.push(fold(alias));
  const phrase=fold(quote);
  for(const [i,line] of lines.entries()){
    if(!line.includes(phrase)||conditional.test(lines[i+1]||''))continue;
    const sentence=line.split(/[。！？]/).find(s=>s.includes(phrase));
    const declared=amount===0&&sentence&&phrase.includes('免费对外开放')&&freeDeclaration(sentence,names);
    if(!declared&&(!names.some(n=>section(lines,i,n))||!exactAmount(line,amount,currency)||!exactAmount(phrase,amount,currency)))continue;
    return [amount,amount,currency,'person','常规成人入场'+(amount===0?'免费':'')+'，具体日期待核。原文「'+quote.trim()+'」',url];
  }
}
