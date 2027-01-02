import {journalArt,journalLayout} from './travelJournal';
import {journalStyle} from './journalStyle';
import {fieldCover,fieldDrawer,fieldPlayback,fieldReel,fieldResources,fieldStrip,type FieldImage,type FieldPaper} from './fieldJournal';
import {fieldJournalStyle} from './fieldJournalStyle';
import {tripBrief} from './tripBrief';
import {tripHighlights} from './tripPace';
import type {PendingItinerary} from './projections/pendingItinerary';
import {currentReminder} from './tripReminders';
import {visitPin} from './maps/personalPin';
import {paperStructure} from './workStructures';
import {paperParagraphs,readWorkBlock} from './workPaper';
import {workPublication} from './workPublication';
import {documentSpans,readableDocument} from './documentText';
import {publicationBlock,printedParagraph,printedText,writtenStyle} from './publicationBlocks';
import {photoCredit,type PublicationOptions} from './sentencePublication';
import {personalCovers,publicationPictures,tripPhotoLimit,notePhotos} from './tripPublicationPictures';
import {guideIdentity,mapLabels,mapNotes,publicationPortrait,type PublicationGuides,type PublishedGuide} from './tripPublicationGuides';
import {visitMapUrl} from './maps/readingPlace';
export {tripImageUrls,tripPhotoLimit} from './tripPublicationPictures';
import {sentencePrintStyle} from './sentencePrintStyle';
import type {KnowledgeNote} from './knowledgeNotes';
import {timeWindow} from './travelTime';
import {itineraryText,documentAppendix,generatedHandbook,publicHours,mapCardFacts,catalogMapHint,guideHeader,dayHeading,daySubject,travelDay,modeName,pointUrl,planResult,subjectCover,tripPhotos,type TravelPhotoRef} from './travelStudio';
import {atlasBadge} from './atlasCredit';
import {protectedCover} from './tripCardCovers';
import {printSketch} from './tripSketch';
import {routeOptions,overviewDrawing} from './maps/itineraryMap';
import {dayMapRoute,dailyJourney,directions,legNotice,walkingMap} from './maps/studioRoute';
import {isRaster} from './exportImages';
import {usableOpenPoint} from './maps/publicTrip';
import {printTrip,handbookOverview} from './maps/printTrip';
import {publicImageLink} from './outcomePictures';
import {travelMapsUrl} from './travelRoute';
import {tripChecks} from './studioConnections';
import {tripRows,csvTravel,byItem,type TripTable} from './studioTable';
import {railCoverage,optionalCosts,stayCaution,stayReferences,money,priceBasis,expenseType,sumExpenses,categoryTotals} from './studioBudget';

const esc=(s?:string)=>String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const link=(name:string,href:string)=>publicImageLink(href)?'<a target="_blank" rel="noreferrer noopener" href="'+esc(href)+'">'+esc(name)+'</a>':esc(name);
const para=(s?:string)=>s?'<p>'+esc(s)+'</p>':'';
function printVisitGuide(region:string,{local,visit}:PublishedGuide,base:(string|undefined)[],offline:boolean){
  const seen=new Set(base.filter(Boolean).map(t=>t!.trim()));
  function fresh(text?:string){
    if(!text||seen.has(text.trim()))return '';
    seen.add(text.trim());
    return text;
  }
  const refs=(date:string,rows:[string,string][])=>{
    const links=rows.map(([label,url])=>link(label+' ↗',url));
    if(rows.some(([,url])=>/\.wiki(?:pedia|voyage)\.org\//.test(url)))
      links.push(link('维基百科与维基导游贡献者 · 摘编自公开资料 · CC BY-SA 4.0','https://creativecommons.org/licenses/by-sa/4.0/'));
    return '<div class="links"><span>'+esc(date)+' 核对</span>'+[...new Set(links)].join('')+'</div>';
  };
  let out='';
  if(local?.stops?.length){
    const steps=local.stops.map(([name,body])=>'<li><strong>'+esc(name)+'</strong>'+para(fresh(body))+'</li>').join('');
    out+='<div class="site-guide"><h3>游览顺序'+(local.duration?'<small>建议留出 '+esc(local.duration)+'</small>':'')+'</h3>'+
      para(fresh(local.reason))+'<ol>'+steps+'</ol>'+para(fresh(local.choice))+para(fresh(local.tips))+
      refs(local.checked,local.references)+'</div>';
  }
  if(!visit||offline)return out;
  const {location,gallery}=visit;
  const rows=[['当地吃喝',visit.food],['活动',visit.activity],['怎么去',visit.transit],
    ['住哪里',visit.stay],['注意事项',visit.caution]];
  const sources=[...visit.references];
  if(gallery)sources.push(gallery);
  if(location){
    const label=mapLabels[location.scope];
    rows.splice(3,0,[label,location.label+mapNotes[location.scope]]);
    sources.push(['在地图查看'+label,visitMapUrl(location,region)],
      ['位置出处 · '+location.system+' · 经度 '+location.xy[0]+'，纬度 '+location.xy[1],location.source]);
    if(location.source.startsWith('https://www.openstreetmap.org/'))
      sources.push(['© OpenStreetMap contributors · ODbL','https://www.openstreetmap.org/copyright']);
  }
  const details=rows.filter(([,text])=>fresh(text)).map(([title,text])=>'<dt>'+esc(title)+'</dt><dd>'+esc(text)+'</dd>').join('');
  return out+'<div class="site-guide"><h3>吃住与出行</h3><dl>'+details+'</dl>'+
    refs(new Date(visit.checked*1000).toLocaleDateString('zh-CN'),sources)+'</div>';
}
function renderDocument(text:string,media:PublicationOptions){
  return documentSpans(text).map(span=>{
    if(span.card){
      const {fields,id}=span.card;
      return publicationBlock(readWorkBlock(id,fields),printedText,media,[]);
    }
    const source=text.slice(span.start,span.end);
    if(span.code)return '<pre>'+esc(source)+'</pre>';
    return paperParagraphs(source).map(section=>{
      if(!section.trim())return '';
      if(paperStructure({id:'',type:'p',text:section}))return printedParagraph(section);
      return section.split(/\r?\n/).map(line=>{
        const h=line.match(/^ {0,3}(#{1,6})[ \t]+(.+)$/);
        if(!h)return printedParagraph(line);
        const tag='h'+h[1].length;
        return '<'+tag+'>'+printedText(h[2])+'</'+tag+'>';
      }).join('');
    }).join('');
  }).join('');
}
function costIndex({ledger}:TripTable,field=false){
  const {prices,missing,totals,passes}=ledger;
  if(!prices.length&&!missing.length)return '';
  const stays=stayReferences(missing);
  const comparison=passes.map(p=>'<details><summary>'+esc(p.name)+' · '+esc(p.start)+' 至 '+esc(p.end)+'</summary>'+
    para('按已查到的单程低价试算，自填和未报价不参与比较。未确认覆盖的车段按单买计。铁路单买 '+p.currency+' '+p.single.toLocaleString()+'，通票 '+p.cost.toLocaleString()+' + 另付 '+(p.single-p.covered).toLocaleString()+'，共 '+p.withPass.toLocaleString())+
    para(p.detail)+link('适用范围与限制 ↗',p.source)+
    '<details><summary>逐段核对</summary>'+p.details.map(r=>'<small>'+esc(r.day)+' · '+esc(r.label)+'　'+r.low.toLocaleString()+'　'+(r.included?'覆盖':'另付')+'</small>').join('')+'</details>'+
    p.windows.map(w=>'<small>'+esc(w.start)+' 至 '+esc(w.end)+' · '+w.count+' 段 · 覆盖 '+esc(p.currency)+' '+w.covered.toLocaleString()+' · 另付 '+w.extra.toLocaleString()+' · 共 '+w.withPass.toLocaleString()+' · 比单买 '+(w.ratio>0?'+':'')+(w.ratio*100).toFixed(1)+'%</small>').join('')+'</details>').join('');
  return '<aside class="ledger"'+(field?' id="expenses"':'')+'><b>费用参考</b>'+(ledger.allRails?'<small>'+esc(railCoverage(ledger))+'</small>':'')+
    totals.map(x=>'<p>'+esc(money(x))+' / '+priceBasis[x.unit]+'　'+x.count+' 笔'+(optionalCosts(prices,x)?'（含备用）':'')+'</p>'+para(optionalCosts(prices,x))+
      categoryTotals(prices,x).map(t=>'<small>'+expenseType[t.category]+' · '+t.count+' 笔　'+esc(money(t))+'</small>').join('')).join('')+
    '<small>分币种、按计费单位小计。已填的个人预算计入小计，待询价和备选通票不计入。</small>'+
    (stays.length?'<p><b>住宿试算</b></p>'+stays.map(r=>'<small>'+esc(r.title)+'　'+link('来源 ↗',r.url)+'</small>'+
      '<p>'+esc(r.calculation)+'　<b>'+esc(r.amount)+'</b></p>').join('')+'<small>'+stayCaution+'</small>':'')+comparison+
    (missing.length?'<details><summary>待询价 · '+missing.length+' 项</summary>'+
      missing.map(r=>'<a href="#day'+r.i+'">'+esc(r.day)+' · '+expenseType[r.category]+' · '+esc(r.label)+'</a>'+(r.lead?'<small>'+esc(r.lead)+' '+(r.leadUrl?link('参考 ↗',r.leadUrl):'')+'</small>':'')).join('<br>')+'</details>':'')+'</aside>';
}
function dayCost({ledger}:TripTable,i:number){
  const rows=ledger.prices.filter(r=>r.i===i);
  return rows.length?'<aside class="ledger"><b>当日参考</b>　'+sumExpenses(rows).map(x=>esc(money(x))+' / '+priceBasis[x.unit]).join(' · ')+
    rows.map(row=>'<p><span>'+expenseType[row.category]+' · '+esc(row.label)+'</span>　'+
      (row.source?link(money(row)+' ↗',row.source):esc(money(row)))+' / '+priceBasis[row.unit]+
      '<small>'+esc(row.note)+'</small></p>').join('')+'</aside>':'';
}
export function exportStudio(note:KnowledgeNote,format:'md'|'csv'|'html',images?:ReadonlyMap<string,string>,guides?:PublicationGuides,covers?:ReadonlyMap<string,string>,paper?:FieldPaper){
  return renderStudio(note,format,{images,guides,covers,paper});
}

// Web copies can still link to online photos. Local-only selections must
// be embedded or omitted. A file never accepts a pending proposal.
export function linkedHandbook(note:KnowledgeNote,local:ReadonlyMap<string,string>,guides?:PublicationGuides,covers?:ReadonlyMap<string,string>,paper?:FieldPaper){
  return renderStudio(note,'html',{local,guides,covers,paper});
}
export function journalReadingCopy(note:KnowledgeNote,proposal?:PendingItinerary,local?:ReadonlyMap<string,string>,guides?:PublicationGuides,covers?:ReadonlyMap<string,string>,
  {paper,reduceMotion}:{paper?:FieldPaper;reduceMotion?:boolean}={}){
  const offline=routeOptions(note.projectTripPlan,note.studio).localOnly;
  return renderStudio(proposal?{...note,projectTripPlan:proposal.plan}:note,'html',{images:offline?local??new Map():undefined,proposal,local,guides,covers,paper,reduceMotion});
}

type HandbookOptions={images?:ReadonlyMap<string,string>;proposal?:PendingItinerary;local?:ReadonlyMap<string,string>;
  guides?:PublicationGuides;covers?:ReadonlyMap<string,string>;paper?:FieldPaper;reduceMotion?:boolean};
function renderStudio(note:KnowledgeNote,format:'md'|'csv'|'html',{images,proposal,local,guides,covers,paper,reduceMotion}:HandbookOptions){
  const {title,body,projectTripPlan:plan,studio}=note;
  if(format==='html'&&studio?.work&&studio.kind!=='travel'&&!plan)return workPublication(note,{images,offline:!!images});
  const selected=new Set(studio?.favorites);
  const planned=new Set(plan?.days.flatMap(d=>d.items.map(v=>v.journey?.placeKey)));
  const wishesOnly=(p:TripTable['places'][number])=>selected.has(p.key)&&!planned.has(p.key);
  if(format==='md'&&!plan){
    const base='# '+title+'\n\n'+readableDocument(body);
    if(studio?.kind!=='travel'||!selected.size)return base;
    const wishes=tripRows(note).places.filter(wishesOnly).map(p=>markdownPlace(p));
    return wishes.length?[base,'## 想去清单',...wishes].join('\n\n'):base;
  }
  const start=plan?.schedule?.startDate;
  const result=proposal?.result??(studio&&planResult(studio));
  const report=tripRows(note,result,format==='html'?publicationPortrait(note,guides):undefined);
  if(format==='csv')return csvTravel(report);
  const {places}=report,details=byItem(report);
  const {notice:changed,lead,checks}=guideHeader(plan,result);
  const alerts=plan?tripChecks(plan,result):[];
  if(format==='md'){
    const {ledger,rows}=report;
    const cite=(url?:string)=>url&&publicImageLink(url)?' · <'+url+'>':'';
    const scenarios=ledger.totals.flatMap(x=>{
      const note=optionalCosts(ledger.prices,x);
      return note?['- '+priceBasis[x.unit]+' · '+note+' · 含备用 '+money(x)]:[];
    });
    const prices=ledger.prices.map(x=>'- '+x.day+' · '+expenseType[x.category]+' · '+x.label+
      ' · '+money(x)+' / '+priceBasis[x.unit]+' · '+x.note+cite(x.source));
    const comparison=ledger.passes.map(p=>'- '+p.name+' · '+p.start+' 至 '+p.end+' · 单买 '+p.currency+' '+p.single+
      ' · 票价 '+p.cost+' + 另付 '+(p.single-p.covered)+' = '+p.withPass+cite(p.source));
    const references=stayReferences(ledger.missing).map(x=>'- '+x.title+'　'+x.calculation+'　'+x.amount+'　'+x.url);
    if(references.length)references.push(stayCaution);
    const waiting=ledger.missing.map(x=>'- '+x.day+' · '+expenseType[x.category]+' · '+x.label+(x.lead?'　'+x.lead+' '+(x.leadUrl||''):''));
    const handoffs=rows.filter(r=>r.connection||r.service).map(r=>{
      const v=r.service,c=r.connection;
      return '- '+[r.date,r.time,r.name,v?.train||v?.line,v?.platform&&'出发站台 '+v.platform,
        v?.out&&'到达站台 '+v.out,c?.text].filter(Boolean).join(' · ')+cite(r.ref)+(r.caution?'　'+r.caution:'')+
        (c?.alternate?'\n  - '+c.backup+cite(c.alternate.url):'');
    });
    const section=(name:string,lines:string[])=>lines.length?'## '+name+'\n'+lines.join('\n'):'';
    const approaches=rows.flatMap(r=>r.approach&&publicImageLink(r.approach)?
      ['- 第 '+(r.i+1)+' 天 '+(r.time||'')+' '+r.name+' · 从上一站出发 <'+r.approach+'>']:[]);
    // An auto-generated itinerary used to keep facts only for the places
    // still on the wish list. Include the scheduled public stops in day order.
    const stops=new Set(rows.flatMap(({position:p,item})=>
      generatedHandbook(note)&&item.journey?.mode==='visit'&&p?.profile.catalogAt&&p.sources[0]?.[0]==='atlas'&&
      !p.capture&&!p.point.personalPin&&!item.map?.from?.personalPin&&!visitPin(plan,p.point)?[p]:[]));
    return ['# '+title,readableDocument(itineraryText(note)),section('两站之间的路线',approaches),section('衔接与备选',handoffs),section('还需确认',alerts.map(x=>'- 第 '+x.day+' 天 · '+x.why)),
      section('费用依据',[railCoverage(ledger),...scenarios,...prices].filter(Boolean)),section('住宿试算',references),section('通票比较',comparison),section('待询价',waiting),
      section('地点指南',[...stops].map(p=>markdownPlace(p,plan))),
      section('还想去',places.filter(wishesOnly).map(p=>markdownPlace(p,plan)))].filter(Boolean).join('\n\n');
  }
  const pictures=publicationPictures(note,report);
  if(pictures.offline&&!images)images=local??new Map();
  const media:PublicationOptions={images:images??local,offline:!!images,localImages:pictures.local};
  function imageSource(url:string){
    const source=publicImageLink(url);
    if(!source)return '';
    const data=media.images?.get(source);
    if(isRaster(data))return data;
    return media.offline||pictures.local.has(source)?'':esc(source);
  }
  // A linked photo can disappear after export. Give its first view, the
  // cover and the daily thumbnail one shared, clearly labelled print. Only
  // numeric selectors and locally drawn SVG paths enter the style sheet.
  const prints=new Map<TripTable['places'][number],number>();
  function printSlot(p:TripTable['places'][number]|undefined,src:string){
    if(!src.startsWith('https:')||!p?.profile.catalogAt||
      p.point.personalPin||visitPin(plan,p.point)||protectedCover(p))return '';
    if(!prints.has(p))prints.set(p,prints.size);
    return ' data-print="'+prints.get(p)+'"';
  }
  // An alternative cover can only use a photo still credited in the gallery.
  // Repeated placements count against the same byte limit as the first pass.
  let remaining=tripPhotoLimit-pictures.urls.reduce((n,u)=>n+(media.images?.get(publicImageLink(u)||'')?.length??0),0);
  const personalImages=new Map<string,string>();
  if(!proposal&&covers?.size)for(const [place,{key}] of personalCovers(note,places)){
    const data=covers.get(key);
    if(isRaster(data)&&data.startsWith('data:image/jpeg;')&&data.length<=remaining){
      personalImages.set(place,data);
      remaining-=data.length;
    }
  }
  let spare=images?remaining:0;
  function available(shot:TravelPhotoRef){
    const src=imageSource(shot.url);
    return !!src&&src.length<=spare;
  }
  let cover=studio&&subjectCover(places,studio.seed,plan);
  if(studio&&images&&(!cover||!imageSource(cover.photo.url))){
    const ready=places.map(p=>({...p,profile:{...p.profile,photos:p.profile.photos.filter(available)}}));
    cover=subjectCover(ready,studio.seed,plan);
    if(cover)spare-=imageSource(cover.photo.url).length;
  }
  const travel=studio?.kind==='travel'||!!plan;
  const layout=journalLayout(studio?.journalLayout).id;
  const field=travel&&layout==='field'?fieldResources(paper):undefined;
  const hasDirectory=!!(plan?.days.length||places.length);
  const back=field&&hasDirectory?'#contents':'#top';
  const highlights=plan?tripHighlights(plan,places,studio?.favorites??[]):[];
  const options=routeOptions(plan,studio);
  const journeys=plan?.days.map(d=>dailyJourney(d.items,places))??[];
  // Keep the original label for map links, transit stops and custom pins.
  // Only display a translated name for a visit bound to that exact card.
  const visitLabels=journeys.map(path=>path.stops.map((point,index)=>{
    const item=path.activities[index]?.[0],link=item?.journey;
    const place=item&&details.get(item)?.position;
    return !point.personalPin&&link?.mode==='visit'&&place&&place.key===link.placeKey&&
      place.turn===link.turn&&point.label===place.local&&item.title===place.name?place.name:point.label;
  }));
  const overview=plan&&handbookOverview(overviewDrawing(plan.days,journeys,places,options),plan.days,journeys,visitLabels);
  const routeIndex=overview?'<section id="overview"><h2>'+overview.title+'</h2><div class="route">'+overview.body+'</div></section>':'';
  const chapters=plan?.days.map((d,i)=>{
    const path=journeys[i],{stops,visitIds}=path;
    const route=dayMapRoute(d.items,i,options,path);
    const walk=walkingMap(d.items,path);
    const rows=visitIds.map(id=>d.items.findIndex(item=>item.id===id));
    const firstRide=d.items.find(v=>v.visitTime&&['train','bus'].includes(v.journey?.mode||''));
    const date=travelDay(start,i);
    const changeTime=firstRide&&date?'<small class="departure">首段公共交通计划 '+esc(date)+' '+esc(firstRide.visitTime?.start)+
      ' 出发。打开地图后，将「立即出发」改为相应日期和当地时间。</small>':'';
    const key=stops.map((p,k)=>{
      const target=rows[k];
      const title=esc(visitLabels[i][k]);
      const visit=target>=0?'<a href="#day'+i+'-item'+target+'" aria-label="第 '+(k+1)+' 站 '+title+'">'+title+'</a>':title;
      const pin=details.get(d.items[target])?.position;
      const building=pin?.pinLabel?.startsWith('按建筑定位')&&pin.point.label===p.label;
      return '<li>'+visit+(building?' <small>'+esc(pin?.pinLabel)+'</small>':'')+' <span>'+link(p.personalPin?'我的坐标 ↗':usableOpenPoint(p)?'地图 ↗':'待定位 · 按名称查找 ↗',travelMapsUrl(p))+'</span></li>';
    }).join('');
    const focus=d.items.flatMap((item,k)=>highlights[i].includes(item.id)?
      ['<a href="#day'+i+'-item'+k+'">'+esc(item.title)+'</a>']:[]);
    const leadStops=focus.length?'<div class="day-lead"><small>今日重点</small>'+focus.join('<span> / </span>')+'</div>':'';
    const parts=d.items.map((item,k)=>{
      const j=item.journey,href=directions(item);
      const time=timeWindow(item,'待排');
      const position=places.findIndex(p=>p.key===j?.placeKey);
      const info=details.get(item),service=info?.service,price=info?.price;
      let shot=info?.photo;
      if(images&&shot&&!imageSource(shot.url)){
        // Use the same selection rules as this activity, never a neighbouring venue.
        shot=tripPhotos(info?.position,item).find(available);
        if(shot)spare-=imageSource(shot.url).length;
      }
      const src=shot&&imageSource(shot.url);
      const basis=service?info.basis:j?.basis==='dated'?'日期有出处':j?.basis==='reference'?'参考时刻':'建议时段';
      const transit=service?[service.train||service.line,service.platform&&'出发站台 '+service.platform,service.out&&'到达站台 '+service.out].filter(Boolean).join(' · '):'';
      const transfer=legNotice(item,d.items[k-1]);
      const approach=info?.approach;
      const paths=[approach?link('从上一站出发 ↗',approach):'',position>=0?'<a href="#site'+position+'">地点详情</a>':'',
        ...(info?.changes?info.changes.map(p=>link(p.label+' ↗',p.url)):[href?link(j?.mode==='visit'?'打开地图 ↗':'查路线 ↗',href):'']),
        info?.photo&&!src&&publicImageLink(info.photo.url)?link('查看实景原图 ↗',info.photo.url):'',
        ...(info?.citations||j?.sources||[]).map(([id,name,url])=>link(
          id==='atlas'&&name===item.title&&url.startsWith('https://www.openstreetmap.org/')?'地图原页 ↗':name||'来源',url))].filter(Boolean);
      return '<section id="day'+i+'-item'+k+'"'+(highlights[i].includes(item.id)?' class="landmark"':'')+'><time>'+esc(time)+'<small>'+basis+'</small></time><div>'+
        (transfer?'<small class="'+(transfer.risk?'risk':'')+'">'+esc(transfer.text)+'</small>':'')+
        (shot&&src&&position>=0?'<a class="activity-pic" href="#site'+position+'"><img loading="lazy" referrerpolicy="no-referrer"'+printSlot(places[position],src)+' src="'+src+'" alt="'+esc(shot.caption)+'"></a>':'')+
        (item.reviewAddress?'<small class="risk">地址已更新，请核对步行时间和营业时段</small>':'')+
        (item.reviewTime?'<small class="risk">安排有变，需复核备注和费用</small>':'')+
        '<b>'+esc(item.title)+'</b>'+para(transit)+
        (info?.connection?'<small class="'+(info.connection.slack<0||info.connection.tight?'risk':'')+'">'+esc(info.connection.text)+'</small>'+
          (info.connection.alternate?'<small>'+link(info.connection.backup+' ↗',info.connection.alternate.url)+'</small>':''):'')+
        (j&&j.mode!=='visit'?para(modeName[j.mode]+'　'+[j.from,j.to].filter(Boolean).join(' → ')):'')+para(info?.body??item.body)+para(item.travelerNote?'我的备注 · '+item.travelerNote:'')+para(info?.caution)+
        (price?para(money(price)+' / '+priceBasis[price.unit]):para(info?.fare??j?.fare))+para(j?.backup?'备选 · '+j.backup:'')+'<div class="links">'+paths.join('')+'</div></div></section>';
    }).join('');
    const issues=alerts.filter(row=>row.day===i+1);
    const advice=[['餐饮',d.advice?.food],['住宿',d.advice?.base],['提醒',currentReminder(d,i,result)]]
      .map(([label,text])=>text?.trim()?'<p><strong>'+label+'</strong>'+esc(text)+'</p>':'').join('');
    // A lone visit already links to its exact map from the timetable. Do not
    // repeat the same destination on an otherwise empty grid and in a key.
    const single=d.items.length===1&&stops.length===1&&d.items[0].journey?.mode==='visit'&&
      !stops[0].personalPin&&usableOpenPoint(stops[0])&&!details.get(d.items[0])?.position?.pinLabel&&
      directions(d.items[0])===travelMapsUrl(stops[0]);
    // A single usable pin gives an ordered list, not a geographic path.
    // For long days let the timetable lead and keep each link within reach.
    const longList=stops.length>6&&stops.filter(p=>usableOpenPoint(p)).length<2;
    const stopLinks='<ol>'+key+'</ol>';
    const legend=longList?'<details class="stop-links"><summary>查看 '+stops.length+' 站的地图链接</summary>'+stopLinks+'</details>':stopLinks;
    const pathMap=(key&&!single?'<div class="route">'+printTrip(route,{day:i,rows})+legend+'</div>':'')+
      (walk?link('Google 地图 · 全程步行 ↗',walk):'')+changeTime;
    const detail=(issues.length?'<aside class="risk">'+issues.map(x=>para(x.why)).join('')+'</aside>':'')+
      parts+(advice?'<aside class="daily-advice">'+advice+'</aside>':'')+dayCost(report,i);
    const heading='<h2>'+esc(dayHeading(d,i,start))+'</h2>';
    const folio='<header><small>DAY '+String(i+1).padStart(2,'0')+'</small><a href="'+back+'">返回目录 ↑</a></header>';
    const sectionTitle=layout==='zen'?'<div class="chapter-title">'+heading+leadStops+'</div>':heading+leadStops;
    const timetable=layout==='rail'?'<div class="notebook">'+detail+'</div>':
      layout==='film'?'<div class="frames">'+detail+'</div>':detail;
    const routeLast=longList||layout==='island'||layout==='rail';
    const dayRoute=pathMap?'<div id="route'+i+'">'+pathMap+'</div>':'';
    const jump=dayRoute&&routeLast?'<a class="day-route" href="#route'+i+'">当日路线 ↓</a>':'';
    const chapter=folio+sectionTitle+jump+(routeLast?timetable+dayRoute:dayRoute+timetable);
    return '<article id="day'+i+'">'+chapter+'</article>';
  }).join('')||'';
  // Reuse a few public, already selected pictures. No additional requests,
  // private covers or new source choices for the decorative opening spread.
  const spread:FieldImage[]=[];
  let spreadBytes=Math.min(1_500_000,images?spare:remaining);
  const sites=places.map((p,i)=>{
    const v=p.profile,personal=visitPin(plan,p.point);
    const more=(v.links||[]).filter(([,url])=>publicImageLink(url)&&!p.sources.some(s=>s[2]===url));
    // A portable copy must remain legible even without the browser cache.
    // Keep the exact subject, source and credit for images that need a network.
    const external:string[]=[];
    const gallery=v.photos.slice(0,8).filter(v=>publicImageLink(v.url)).map((shot,k)=>{
      const src=imageSource(shot.url),page=publicImageLink(shot.page);
      const license=shot.license?'<small>'+link(shot.lic||'许可',shot.license)+'</small>':'';
      if(!src){
        external.push('<li>'+link((shot.caption||p.name+' · 图 '+(k+1))+' ↗',shot.url)+
          '<small>'+esc(shot.credit)+(page?'　'+link('原页 ↗',page):'')+'</small>'+license+'</li>');
        return '';
      }
      if(field&&!k&&spread.length<3&&!personal&&!protectedCover(p)&&(!plan||!wishesOnly(p))&&
        src.length<=spreadBytes&&!spread.some(s=>s.src===src)){
        spread.push({name:p.name,position:i,src});
        spreadBytes-=src.length;
      }
      const art=k===0?printSlot(p,src):'';
      const badge=atlasBadge(shot);
      const description=badge&&shot.caption&&!shot.caption.includes(badge)?shot.caption:'';
      return '<div><a target="_blank" rel="noreferrer noopener" href="'+esc(page||shot.url)+'"><img loading="lazy"'+art+' alt="'+esc(shot.caption)+
        '" src="'+src+'"><small>'+esc([badge,description,shot.credit].filter(Boolean).join(' · '))+'</small></a>'+license+'</div>';
    }).filter(Boolean);
    const own=personalImages.get(p.key);
    if(own)gallery.unshift('<div><img loading="lazy" alt="'+esc(p.name)+'" src="'+own+'"><small>我的照片</small></div>');
    const morePhotos=external.length?'<details class="online"><summary>联网看原图 · '+external.length+
      ' 张</summary><ul>'+external.join('')+'</ul></details>':'';
    // A new, hand-written card has no catalogue ID. A drawing can accompany
    // its text without disclosing a photo from the owner's album.
    const handwritten=p.capture&&!p.capture.parent&&!p.capture.url&&!p.capture.pin&&!p.capture.google&&
      !p.point.placeId&&!p.point.personalPin&&!v.mapMarker&&!p.capture.album?.hidden.length;
    const illustration=!gallery.length&&!personal&&(handwritten||v.catalogAt&&!protectedCover(p))?
      '<div class="place-print">'+printSketch(p.kind,p.name,p.sources[0]?.[2])+'<small>示意图</small></div>':'';
    const map=mapCardFacts(p,plan);
    const hint=!personal&&catalogMapHint(p);
    const mapLabel=hint?[p.local!==p.name&&p.local,hint].filter(Boolean).join(' · '):
      (personal?'我的坐标 · ':'')+(map&&!map.address?'在地图查看位置':v.address||p.local||p.name);
    const data=[['看点',map?map.reason:v.catalogAt&&v.fit?.reason!==v.play?v.fit?.reason:''],
      [map?'地图信息':'怎么玩',map?.details??(v.play||p.summary)],['方位参考',map?.position?.text],['简介',v.intro],['由来',v.history],
      ['适合季节',v.season],['开放时间',map?.hours??publicHours(v)],['费用',v.fee],['交通',v.transport],
      ['预约',v.booking],['提醒',map?.guidance??v.tips]];
    const extra=guides?.get(guideIdentity(p));
    const guide=extra&&!personal?printVisitGuide(p.region,extra,data.map(([,text])=>text),pictures.offline||!!v.localPicturesOnly):'';
    return '<article id="site'+i+'"'+(illustration||gallery.length===1?' class="illustrated"':'')+'><header><small>'+esc([p.region,p.kind].filter(Boolean).join(' · '))+'</small>'+
      '<a href="'+back+'">返回目录 ↑</a></header><h2>'+esc(p.name)+'</h2>'+link(mapLabel+' ↗',pointUrl(personal||p.point))+
      '<figure>'+(gallery.join('')||illustration)+'</figure>'+morePhotos+'<dl>'+data.filter(([,v])=>v).map(([h,text])=>'<dt>'+h+'</dt><dd>'+esc(text)+'</dd>').join('')+
      '</dl>'+guide+'<div class="links">'+p.sources.map(([id,name,url])=>link(map&&id==='atlas'?(map.snapshot||'查看地图记录'):name||'原文',url)).join('')+
      (map?.position?link('方位参考 · '+map.position.name,map.position.url):'')+
      more.map(([name,url])=>link(name,url)).join('')+'</div></article>';
  }).join('');
  const linked=generatedHandbook(note);
  const text=linked?[changed,lead,...changed?[]:result?.shape.assumptions??[]].filter(Boolean).join('\n'):body;
  const cardCover=travel&&!cover?notePhotos(note)[0]:undefined;
  const coverSrc=cover?imageSource(cover.photo.url):cardCover&&imageSource(cardCover.url);
  const brief=studio?.kind==='travel'?(plan?studio.trip:tripBrief(studio)):undefined;
  const days=plan?.days.length||brief?.days||0;
  const first=start||brief?.start;
  const dates=first&&days?[first,days>1&&travelDay(first,days-1)].filter(Boolean).join(' — '):'';
  const count=plan?.days.reduce((total,d)=>total+d.items.length,0);
  const detailsLine=[proposal?'旅行手记 · 草案':'旅行手记',dates||brief?.when,days&&days+' 天',count&&count+' 项安排'].filter(Boolean).join('　/　');
  const destination=brief?.destination||result?.shape.area;
  const displayTitle=travel&&!linked&&!studio?.fromExisting&&destination&&(title===studio?.seed||title===body)&&title.length>20?
    destination+'旅行手记':title||destination||'旅行手记';
  const wishes=places.flatMap((p,i)=>wishesOnly(p)?['<a href="#site'+i+'">'+esc(p.name)+'</a>']:[]);
  const directory=field?' id="contents"':'';
  const wishlist=wishes.length?'<nav class="wishlist"'+(!plan?.days.length?directory:field?' id="wishes"':'')+'><b>'+(count?'还想去':'想去清单')+'</b><div>'+wishes.join('')+'</div></nav>':'';
  const site=cover?'#site'+places.findIndex(p=>p.key===cover.place.key):'';
  const keepsake=!!cover&&!!coverSrc&&(layout==='island'||layout==='rail'||layout==='zen');
  const coverCredit=cover&&coverSrc&&!keepsake?'<a href="'+site+'">'+esc(cover.place.name)+' ↗</a>':
    cardCover&&coverSrc?'<small class="card-credit">'+photoCredit(cardCover)+'</small>':'<small>封面插画</small>';
  const photo=coverSrc?'<img referrerpolicy="no-referrer"'+printSlot(cover?.place,coverSrc)+' alt="'+esc(cover?.photo.caption||cardCover?.subject)+'" src="'+coverSrc+'">':'';
  const picture=keepsake?journalArt(layout)+'<a class="keepsake" href="'+site+'">'+photo+
    '<span>'+esc(cover!.place.name)+' ↗</span></a>':photo||(field?.backdrop?'<div class="field-mist" aria-hidden="true"></div>':journalArt(layout));
  const masthead=field?fieldCover(displayTitle,detailsLine,hasDirectory):'<div class="mast"><span>'+esc(detailsLine)+'</span><h1'+(layout==='zen'&&displayTitle.length>18?' class="long"':'')+'>'+esc(displayTitle)+'</h1></div>';
  const reel=field&&!reduceMotion&&cover&&coverSrc?fieldReel(spread,spreadBytes,coverSrc,places.findIndex(p=>p.key===cover.place.key)):'';
  const jacket=field?(reel||picture+coverCredit)+masthead+(reduceMotion?'':fieldPlayback):layout==='rail'?'<div class="print">'+picture+coverCredit+'</div>'+masthead:
    layout==='zen'?'<div class="silk">'+picture+coverCredit+'</div>'+masthead:
    layout==='film'?'<div class="reel">'+picture+coverCredit+'</div>'+masthead:
    layout==='island'?picture+masthead+'<i class="postmark" aria-hidden="true">BON<br>VOYAGE</i>'+coverCredit:
    picture+masthead+coverCredit;
  const appendix=linked?documentAppendix(studio):'';
  const heading=travel?'<div class="cover">'+jacket+'</div>':'<h1>'+esc(title)+'</h1>';
  const links=plan?.days.map((d,i)=>{
    const date=travelDay(start,i);
    const focus=d.items.filter(t=>highlights[i].includes(t.id)).map(t=>t.title).join(' · ');
    const label=daySubject(d.title,date);
    const row='<span>'+esc(label||focus||d.items[0]?.title||'待安排')+
      (label&&focus&&focus!==label?'<small>'+esc(focus)+'</small>':'')+'</span>';
    return '<a href="#day'+i+'"><time>'+esc(date?date.slice(5).replace('-',' / '):'第 '+(i+1)+' 天')+'</time>'+row+'</a>';
  }).join('')||'';
  const gallery=places.map((p,i)=>wishesOnly(p)?'':'<a href="#site'+i+'">'+esc(p.name)+'</a>').join('');
  const check=plan?checks:result?.shape.check;
  const index=links?'<nav class="index"'+directory+'><b>每日行程</b>'+(overview?'<a class="map-link" href="#overview">'+overview.title+' ↘</a>':'')+'<div>'+links+'</div></nav>':'';
  const bodyCopy='<div class="note-body">'+renderDocument(text,media)+'</div>';
  const artwork=[...prints].map(([p,id])=>{
    const svg=printSketch(p.kind,p.name,p.sources[0]?.[2]);
    return 'img[data-print="'+id+'"]{--place-art:url("data:image/svg+xml,'+encodeURIComponent(svg)+'")}';
  }).join('\n');
  const introduction=layout==='film'?index+bodyCopy:bodyCopy+fieldStrip(spread)+index;
  const edge=field&&overview?'<a class="field-edge" href="#overview">'+overview.title+'</a>':'';
  const placeIndex=gallery?'<nav'+(!links&&!wishlist?directory:field?' id="places"':'')+'><b>地点指南</b><br>'+gallery+'</nav>':'';
  const costs=costIndex(report,!!field);
  const drawer=field&&hasDirectory?fieldDrawer(links,overview?.title,!!wishlist,!!gallery,!!costs):'';
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${esc(title)}</title><meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${images?'data:':local?.size||personalImages.size||artwork||field?.backdrop?'data: https:':'https:'}; ${field?.face?'font-src data:; ':''}style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}body{font:16px/1.75 system-ui,sans-serif;color:#19211f;max-width:1020px;margin:2.5% auto;padding:0 min(5%,44px) 60px;overflow-wrap:anywhere}
h1,h2{line-height:1.36;letter-spacing:-.02em;margin:.35em 0 .65em}h1{font-size:clamp(30px,4vw,43px)}h2{font-size:26px}p,dd{white-space:pre-wrap;margin:.4em 0}
section{display:grid;grid-template-columns:min(32%,126px) 1fr;gap:1em;padding:1.1em 0;border-bottom:1px solid #e1e5e3;break-inside:avoid}
a{color:#225953;text-decoration-thickness:1px;text-underline-offset:4px}time{font-variant-numeric:tabular-nums;font-size:14px}
nav,aside{padding:1em 1.25em;border-radius:16px;background:#f5f6f4;margin:1em 0}nav a{display:inline-block;margin:3px 1.25em 3px 0}
figure{margin:1em 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(44%,173px),1fr));gap:12px}figure:empty{display:none}figure>div{min-width:0}
.place-print{position:relative;max-width:425px;break-inside:avoid}
.place-print svg{display:block;width:100%;border-radius:12px}
.journal article figure .place-print small,article figure .place-print small{position:absolute;left:12px;top:12px;border-radius:6px;padding:3px 8px;background:#142626db;color:white;font:500 12px/1.6 system-ui}
#overview li a{display:block;line-height:1.45;padding-block:5px}
#overview li a small{margin-top:4px;font-size:13px;text-decoration:none}
@media(min-width:770px),print and (min-width:600px){
  .journal article.illustrated,.illustrated{display:flow-root}
  .journal article.illustrated figure:not(:empty),article.illustrated figure{float:left;width:43%;margin:20px 30px 16px 0}
  article.illustrated dl{margin-top:20px;grid-template-columns:4.4em minmax(0,1fr)}
  article.illustrated .online{margin-top:20px;overflow-wrap:anywhere}
  article.illustrated .links,article.illustrated .site-guide{clear:both}
}
.online{font-size:14px;margin:12px 0 22px;color:#356258}.online summary{cursor:pointer}.online ul{padding-left:1.35em}
.online li{padding:4px 0;break-inside:avoid}.online small{display:inline-block;margin-left:1em}
img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px}small{display:block;font-size:12px;color:#5d6b64}
/* Linked editions can be read off the network. A failed remote image has
   a printable miniature landscape in Chromium. Keep alt text and the source
   link for readers that do not style failed images. */
${artwork}
img[src^="https:"]{position:relative;overflow:hidden}
.journal .cover a.keepsake img[src^="https:"]{position:relative;inset:auto;z-index:auto}
img[src^="https:"]::before{content:"";position:absolute;inset:0;z-index:1;background:
  var(--place-art,none) center/cover no-repeat,
  radial-gradient(ellipse 78% 54% at 25% 108%,#386d66 0 99%,transparent 100%),
  radial-gradient(ellipse 76% 65% at 89% 101%,#7aa797 0 99%,transparent 100%),
  radial-gradient(circle closest-side at 29% 30%,#eb985f 0 35%,transparent 36%),#e1efe9;
  print-color-adjust:exact;-webkit-print-color-adjust:exact}
img[src^="https:"]::after{content:"示意图 · 联网看照片";position:absolute;bottom:6%;left:6%;z-index:2;
  border-radius:5px;background:#fffffff0;color:#194a43;padding:3px 7px;font:500 12px/1.5 system-ui,sans-serif;letter-spacing:0}
.keepsake img[src^="https:"]::after,.activity-pic img[src^="https:"]::after{content:"示意图";font-size:11px;padding:2px 4px}
.cover>img[src^="https:"]::after,.reel>img[src^="https:"]::after{inset:16px auto auto 16px}
.cover>img[src^="https:"]~a,.reel>img[src^="https:"]~a{max-width:min(80%,calc(100% - 170px))}
@media(max-width:520px){
  .cover>img[src^="https:"]::after,.reel>img[src^="https:"]::after{content:"示意图"}
  .cover>img[src^="https:"]~a,.reel>img[src^="https:"]~a{max-width:calc(100% - 100px)}
}
article{padding-top:3em}header{display:flex;justify-content:space-between;align-items:center;font-size:13px}
header small{font-weight:700;letter-spacing:.08em;color:#9f4021}.links{display:flex;gap:3px 18px;flex-wrap:wrap;font-size:13px}
.route{display:flex;align-items:center;flex-wrap:wrap;gap:20px;break-inside:avoid}.locator{flex:1.6 1 345px}.locator svg{display:block;width:100%;border-radius:16px}
.locator svg a:is(:hover,:focus) rect{fill:#b9431e}.locator svg a{text-decoration:none}section{scroll-margin-top:22px}
section:target{background:#fff7e9;outline:8px solid #fff7e9;border-radius:6px}
.locator small{font-size:10px;margin-top:4px}ol{font-size:14px;flex:1 1 205px;padding-left:2em}li::marker{font-weight:650}.route li{padding:3px 0;overflow-wrap:anywhere}.route li span{display:inline-block;padding-left:5px;font-size:12px;white-space:nowrap}.route li span a{color:#5d6b64}
dl{display:grid;grid-template-columns:5em 1fr;gap:13px}dt{font-weight:650}dd{margin:0}
.departure{margin:12px 0;font-size:13px}.risk{color:#96431e}aside.risk{background:#fef4e7}b{font-size:18px}
a:hover{text-decoration-thickness:2px}.cover{border-radius:12px;background:#203532;position:relative;overflow:hidden;isolation:isolate;display:flex;align-items:end;
 min-height:clamp(245px,37vw,387px);margin:0 0 1.8em;padding:clamp(22px,4.4vw,54px);color:white;break-inside:avoid}
.cover img,.cover .journal-art,.cover:after{position:absolute;inset:0;height:100%;width:100%;z-index:-2;border-radius:0}
.cover:after{content:"";background:linear-gradient(180deg,transparent 19%,#10283130 49%,#061b22df);z-index:-1}
.cover>div{max-width:94%}.cover span{display:block;font-size:13px;font-weight:580;letter-spacing:.11em;margin-bottom:10px}
.cover>small{position:absolute;right:18px;bottom:14px;color:#ffffffc9;font-size:11px}
.cover:has(.journal-art):after{background:linear-gradient(35deg,#08262cef 2%,#08262c88 36%,transparent 63%)}
.cover h1{font-size:clamp(32px,5.15vw,61px);line-height:1.25;font-family:Georgia,"Songti SC","Noto Serif CJK SC",serif}
.cover h1{margin:0;color:white;text-wrap:balance}.cover a{position:absolute;right:16px;top:16px;background:#ffffffe8;text-decoration:none;padding:5px 12px;font-size:13px;border-radius:20px;max-width:80%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.journal{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;color:#1a3533}
.journal .note-body:not(:empty){padding:0 clamp(0px,2vw,24px);line-height:1.94}
.journal .note-body>:first-child{margin-top:0}
.journal .note-body :is(h1,h2,h3),.journal article h2{font-family:Georgia,"Songti SC","Noto Serif CJK SC",serif;font-weight:700}
.journal article{padding-top:clamp(32px,6vw,75px)}
.journal article header{border-top:1px solid #bed1c7;padding-top:19px}
.journal article header small{display:flex;align-items:center;gap:10px;font-size:13px;color:#a04727}
.journal article header small:before{content:"";width:20px;height:2px;background:currentColor}
.journal article header a{text-decoration:none;font-size:12px}
.journal article h2{font-size:clamp(24px,3.3vw,36px);line-height:1.5;margin-bottom:20px}
.journal article section{border-bottom-color:#e3ebe6}
.journal article section time{font-weight:670;color:#315a54}
.journal time small{font-weight:450;margin-top:4px}
.journal .route{margin-bottom:16px}
.journal .links{margin-top:10px}
.site-guide{margin-top:24px;padding:18px 0;border-block:1px solid #a4b4ab66;break-inside:auto}
.site-guide h3{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px;font-size:17px;margin:0 0 10px}
.site-guide h3 small{font-weight:450}
.site-guide ol{padding-left:1.55em}
.site-guide li{margin:10px 0;padding-left:.4em;break-inside:avoid}
.site-guide li::marker{font-weight:650;color:inherit}
.site-guide li p{margin:3px 0}
.site-guide+.site-guide{border-top:0;margin-top:0}
.journal article figure:not(:empty){margin-block:26px;gap:16px}
.journal article figure>div:first-child:nth-last-child(3){grid-column:span 2}
.journal article figure>div:first-child:nth-last-child(3) img{aspect-ratio:16/9}
.journal article figure small{padding-top:6px}
.journal article figure a{text-decoration:none}
.journal article figure a:hover{text-decoration:underline}
nav.index{padding:clamp(19px,3vw,34px);background:#f4f5ef;border-radius:9px;margin:1.7em 0}
nav.index>b{color:#31534a;font-size:15px;letter-spacing:.09em}nav.index div{margin-top:10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:30px}
nav.index a{display:flex;align-items:baseline;margin:0;gap:16px;padding:10px 0;border-top:1px solid #dce4d9;text-decoration:none;color:#15231f}
nav.index a:hover span{text-decoration:underline}nav.index time{flex:none;color:#9e492b;font-size:13px;font-weight:600}
aside.ledger{font-size:14px}.ledger p{border-top:1px solid #e1e5e3;padding:.45em 0;break-inside:avoid}.ledger details{padding-top:.7em}.ledger summary{font-weight:600;cursor:pointer}
@media(max-width:670px){nav.index div{grid-template-columns:1fr}.cover{padding-top:76px}.cover h1{font-size:28px}section{grid-template-columns:1fr;gap:4px}time small{display:inline;margin-left:8px}}
@media print{.cover{min-height:150px;print-color-adjust:exact;-webkit-print-color-adjust:exact}.cover h1{font-size:25px}.cover a{display:none}nav.index a{padding:5px 0}.journal article,article{break-before:page;padding-top:0}body{padding:0;font-size:11pt}header a{display:none}figure{break-inside:avoid}}
.note-body :is(h1,h2,h3,h4,h5,h6){line-height:1.45;margin:1.4em 0 .55em;letter-spacing:-.01em}
.note-body h1{font-size:28px}.note-body h2{font-size:24px}.note-body h3{font-size:21px}.note-body h4{font-size:19px}.note-body h5{font-size:17px}.note-body h6{font-size:16px}
.activity-pic{float:right;width:min(26%,145px);margin:0 0 9px 16px}.activity-pic img{display:block;width:100%;height:auto;aspect-ratio:1.4;object-fit:cover;border-radius:10px}
.note-body pre{white-space:pre-wrap;overflow-wrap:anywhere}
.cover:has(>.card-credit){flex-direction:column;justify-content:flex-end;align-items:flex-start;gap:10px}
.cover>small.card-credit{position:static;max-width:100%;line-height:1.45;color:#fff;overflow-wrap:anywhere}
.cover .card-credit a{color:inherit;position:static;display:inline;white-space:normal;background:none;padding:0}
.note-body :is(figure.story,figure.chart){display:block;break-inside:avoid;margin:26px 0}
.note-body .story:not([data-photo-frame]) img{height:auto;aspect-ratio:auto}
.note-body .story figcaption{font-size:13px;margin-top:8px;color:#52645d}
.note-body .chart{border-block:1px solid #dde4e0;padding:16px 0}
.note-body .chart header{flex-wrap:wrap;gap:6px 16px}.note-body .chart header h4{margin:0}
.note-body .plot{max-width:720px;margin:16px auto;overflow:auto}
.note-body :is(.plot,.story) svg{display:block;width:100%;height:auto}
.note-body .chart figcaption b{font-size:15px}.note-body .chart summary{width:fit-content;cursor:pointer;color:#225953;font-size:14px}
.note-body .scroll{overflow:auto;margin:12px auto;max-width:100%}
.note-body .scroll table{border-collapse:collapse;min-width:100%;font-size:15px}
.note-body .scroll :is(th,td){min-width:6em;padding:8px 12px;border-bottom:1px solid #dce2df;text-align:left}
.note-body .scroll th{background:#f3f6f4}.note-body .checks{list-style:none;padding:0}
.note-body .checks li{display:flex;align-items:baseline;gap:12px}.note-body .checks b{color:#225953}
.note-body .checks .checked span{color:#64726a;text-decoration:line-through}
.note-body .quote{border-left:3px solid #82a79c;margin:20px 0;padding-left:16px;color:#344941}
${writtenStyle}
${(text.includes('quandeck')||appendix.includes('quandeck'))?sentencePrintStyle:''}
${travel?journalStyle:''}
${field?field.css+fieldJournalStyle(reduceMotion):''}
</style><body id="top" class="${travel?'journal':'document'}"${travel?' data-layout="'+layout+'"':''}>${heading}${edge}${introduction}${wishlist}
${routeIndex}
${check?.length?'<aside><b>出发前核对</b>'+check.map(para).join('')+'</aside>':''}
${chapters}${linked?'<div class="note-body">'+renderDocument(appendix,media)+'</div>':''}
${costs}
${placeIndex}${sites}${drawer}</body></html>`;
}

function markdownPlace(p:TripTable['places'][number],plan?:KnowledgeNote['projectTripPlan']){
  const source=publicImageLink(p.sources[0]?.[2]);
  const map=mapCardFacts(p,plan);
  const lines=(map?[map.area,map.reason,map.details,map.position?.text,map.address,map.hours,map.tips]:
    [p.profile.catalogAt&&p.profile.fit?.reason,p.profile.play||p.summary,p.profile.tips]).filter(Boolean);
  if(p.capture){
    const fields=p.capture.fields;
    if(p.region&&!map)lines.unshift(p.region);
    for(const key of ['intro','hours','fee','transport'] as const){
      const text=p.profile[key];
      if(fields.includes(key)&&text)lines.push(text);
    }
  }
  return ['### '+p.name,...new Set(lines),source&&'来源 · <'+source+'>',
    map?.position&&'方位参考 · <'+map.position.url+'>'].filter(Boolean).join('\n\n');
}
