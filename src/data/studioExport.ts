import {journalArt,journalLayout} from './travelJournal';
import {journalStyle} from './journalStyle';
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
import {photoCredit} from './sentencePublication';
import {sentencePrintStyle} from './sentencePrintStyle';
import type {KnowledgeNote} from './knowledgeNotes';
import {timeWindow} from './travelTime';
import {itineraryText,documentAppendix,publicHours,guideHeader,dayHeading,daySubject,travelDay,modeName,pointUrl,planResult,subjectCover,tripPhotos,type TravelPhotoRef} from './travelStudio';
import {routeOptions} from './maps/itineraryMap';
import {tripMapOverview,dayMapRoute,dailyJourney,directions,legNotice,walkingMap} from './maps/studioRoute';
import {isRaster} from './exportImages';
import {usableOpenPoint} from './maps/publicTrip';
import {printTrip} from './maps/printTrip';
import {publicImageLink} from './outcomePictures';
import {travelMapsUrl} from './travelRoute';
import {tripChecks} from './studioConnections';
import {tripRows,csvTravel,byItem,type TripTable} from './studioTable';
import {railCoverage,optionalCosts,stayCaution,stayReferences,money,priceBasis,expenseType,sumExpenses,categoryTotals} from './studioBudget';

const esc=(s?:string)=>String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const link=(name:string,href:string)=>publicImageLink(href)?'<a target="_blank" rel="noreferrer noopener" href="'+esc(href)+'">'+esc(name)+'</a>':esc(name);
const para=(s?:string)=>s?'<p>'+esc(s)+'</p>':'';
function renderDocument(text:string,images?:ReadonlyMap<string,string>){
  return documentSpans(text).map(span=>{
    if(span.card){
      const {fields,id}=span.card;
      return publicationBlock(readWorkBlock(id,fields),printedText,{images,offline:!!images},[]);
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
function costIndex({ledger}:TripTable){
  const {prices,missing,totals,passes}=ledger;
  if(!prices.length&&!missing.length)return '';
  const stays=stayReferences(missing);
  const comparison=passes.map(p=>'<details><summary>'+esc(p.name)+' · '+esc(p.start)+' 至 '+esc(p.end)+'</summary>'+
    para('按已查到的单程低价试算，自填和未报价不参与比较。未确认覆盖的车段按单买计。铁路单买 '+p.currency+' '+p.single.toLocaleString()+'，通票 '+p.cost.toLocaleString()+' + 另付 '+(p.single-p.covered).toLocaleString()+'，共 '+p.withPass.toLocaleString())+
    para(p.detail)+link('适用范围与限制 ↗',p.source)+
    '<details><summary>逐段核对</summary>'+p.details.map(r=>'<small>'+esc(r.day)+' · '+esc(r.label)+'　'+r.low.toLocaleString()+'　'+(r.included?'覆盖':'另付')+'</small>').join('')+'</details>'+
    p.windows.map(w=>'<small>'+esc(w.start)+' 至 '+esc(w.end)+' · '+w.count+' 段 · 覆盖 '+esc(p.currency)+' '+w.covered.toLocaleString()+' · 另付 '+w.extra.toLocaleString()+' · 共 '+w.withPass.toLocaleString()+' · 比单买 '+(w.ratio>0?'+':'')+(w.ratio*100).toFixed(1)+'%</small>').join('')+'</details>').join('');
  return '<aside class="ledger"><b>费用参考</b>'+(ledger.allRails?'<small>'+esc(railCoverage(ledger))+'</small>':'')+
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
// A generated handbook stores the author's own cards in its appendix.
// Do not fetch hidden cards from an old generated body or an earlier discussion.
function notePhotos(note:KnowledgeNote){
  const {studio,body,projectTripPlan:plan}=note;
  const linked=!!plan&&studio&&planResult(studio)&&studio.generated?.body===body&&!studio.manual;
  return documentSpans(linked?documentAppendix(studio):body)
    .flatMap(s=>s.card?.fields.media?.pictures||[]).filter(p=>publicImageLink(p.url));
}
export const tripPhotoLimit=30_000_000;
export function tripImageUrls(note:KnowledgeNote,{places,rows}=tripRows(note)){
  const cover=note.studio&&subjectCover(places,note.studio.seed);
  const galleries=places.flatMap(p=>p.profile.photos.slice(0,8).map((shot,i)=>({i,url:shot.url})));
  const cards=notePhotos(note);
  return [cover?.photo.url||((note.studio?.kind==='travel'||note.projectTripPlan)&&cards[0]?.url),...rows.map(r=>r.photo?.url),
    ...cards.map(p=>p.url),...galleries.sort((a,b)=>a.i-b.i).map(p=>p.url)]
    .filter((url):url is string=>!!url);
}
export function exportStudio(note:KnowledgeNote,format:'md'|'csv'|'html',images?:ReadonlyMap<string,string>){
  return renderStudio(note,format,images);
}

// The reader can display a marked proposal. A file export always starts
// with the real note and never accepts a proposal parameter.
export function journalReadingCopy(note:KnowledgeNote,proposal?:PendingItinerary){
  const local=routeOptions(note.projectTripPlan,note.studio).localOnly;
  return renderStudio(proposal?{...note,projectTripPlan:proposal.plan}:note,'html',local?new Map():undefined,proposal);
}

function renderStudio(note:KnowledgeNote,format:'md'|'csv'|'html',images?:ReadonlyMap<string,string>,proposal?:PendingItinerary){
  const imageSource=(url:string)=>{
    const source=publicImageLink(url);
    if(!source)return '';
    if(!images)return esc(source);
    const data=images.get(source);
    return isRaster(data)?data:'';
  };
  const {title,body,projectTripPlan:plan,studio}=note;
  if(format==='html'&&studio?.work&&studio.kind!=='travel'&&!plan)return workPublication(note,{images,offline:!!images});
  if(format==='md'&&!plan)return '# '+title+'\n\n'+readableDocument(body);
  const start=plan?.schedule?.startDate;
  const result=proposal?.result??(studio&&planResult(studio));
  const report=tripRows(note,result);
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
    return ['# '+title,readableDocument(itineraryText(note)),section('两站之间的路线',approaches),section('衔接与备选',handoffs),section('还需确认',alerts.map(x=>'- 第 '+x.day+' 天 · '+x.why)),
      section('费用依据',[railCoverage(ledger),...scenarios,...prices].filter(Boolean)),section('住宿试算',references),section('通票比较',comparison),section('待询价',waiting)].filter(Boolean).join('\n\n');
  }
  // An alternative cover can only use a photo still credited in the gallery.
  // Repeated placements count against the same byte limit as the first pass.
  let spare=images?tripPhotoLimit-tripImageUrls(note,report).reduce((n,u)=>n+imageSource(u).length,0):0;
  function available(shot:TravelPhotoRef){
    const src=imageSource(shot.url);
    return !!src&&src.length<=spare;
  }
  let cover=studio&&subjectCover(places,studio.seed);
  if(studio&&images&&(!cover||!imageSource(cover.photo.url))){
    const ready=places.map(p=>({...p,profile:{...p.profile,photos:p.profile.photos.filter(available)}}));
    cover=subjectCover(ready,studio.seed);
    if(cover)spare-=imageSource(cover.photo.url).length;
  }
  const layout=journalLayout(studio?.journalLayout).id;
  const highlights=plan?tripHighlights(plan,places,studio?.favorites??[]):[];
  const options=routeOptions(plan,studio);
  const overview=plan&&tripMapOverview(plan.days,places,options);
  const hubs=overview?.itinerary?.nodes?.map(({day,label})=>
    '<li><a href="#day'+day+'">D'+(day+1)+' · '+esc(label)+'</a></li>').join('');
  const routeIndex=hubs?'<section id="overview"><h2>全程路线图</h2><div class="route">'+printTrip(overview)+'<ol>'+hubs+'</ol></div></section>':'';
  const chapters=plan?.days.map((d,i)=>{
    const path=dailyJourney(d.items,places),{stops,visitIds}=path;
    const route=dayMapRoute(d.items,i,options,path);
    const walk=walkingMap(d.items,path);
    const rows=visitIds.map(id=>d.items.findIndex(item=>item.id===id));
    const firstRide=d.items.find(v=>v.visitTime&&['train','bus'].includes(v.journey?.mode||''));
    const date=travelDay(start,i);
    const changeTime=firstRide&&date?'<small class="departure">首段公共交通计划 '+esc(date)+' '+esc(firstRide.visitTime?.start)+
      ' 出发。打开地图后，将「立即出发」改为相应日期和当地时间。</small>':'';
    const key=stops.map((p,k)=>{
      const target=rows[k];
      const visit=target>=0?'<a href="#day'+i+'-item'+target+'" aria-label="第 '+(k+1)+' 站 '+esc(p.label)+'">'+esc(p.label)+'</a>':esc(p.label);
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
        ...(info?.citations||j?.sources||[]).map(([,name,url])=>link(name||'来源',url))].filter(Boolean);
      return '<section id="day'+i+'-item'+k+'"'+(highlights[i].includes(item.id)?' class="landmark"':'')+'><time>'+esc(time)+'<small>'+basis+'</small></time><div>'+
        (transfer?'<small class="'+(transfer.risk?'risk':'')+'">'+esc(transfer.text)+'</small>':'')+
        (shot&&src&&position>=0?'<a class="activity-pic" href="#site'+position+'"><img loading="lazy" referrerpolicy="no-referrer" src="'+src+'" alt="'+esc(shot.caption)+'"></a>':'')+
        (item.reviewAddress?'<small class="risk">地址已更新，请核对步行时间和营业时段</small>':'')+
        (item.reviewTime?'<small class="risk">安排有变，需复核备注和费用</small>':'')+
        '<b>'+esc(item.title)+'</b>'+para(transit)+
        (info?.connection?'<small class="'+(info.connection.slack<0||info.connection.tight?'risk':'')+'">'+esc(info.connection.text)+'</small>'+
          (info.connection.alternate?'<small>'+link(info.connection.backup+' ↗',info.connection.alternate.url)+'</small>':''):'')+
        (j&&j.mode!=='visit'?para(modeName[j.mode]+'　'+[j.from,j.to].filter(Boolean).join(' → ')):'')+para(info?.body??item.body)+para(item.travelerNote?'我的备注 · '+item.travelerNote:'')+para(info?.caution)+
        (price?para(money(price)+' / '+priceBasis[price.unit]):para(info?.fare??j?.fare))+para(j?.backup?'备选 · '+j.backup:'')+'<div class="links">'+paths.join('')+'</div></div></section>';
    }).join('');
    const issues=alerts.filter(row=>row.day===i+1);
    const advice=[d.advice?.food,d.advice?.base,currentReminder(d,i,result)].map(para).join('');
    // A single usable pin gives an ordered list, not a geographic path.
    // For long days let the timetable lead and keep each link within reach.
    const longList=stops.length>6&&stops.filter(p=>usableOpenPoint(p)).length<2;
    const stopLinks='<ol>'+key+'</ol>';
    const legend=longList?'<details class="stop-links"><summary>查看 '+stops.length+' 站的地图链接</summary>'+stopLinks+'</details>':stopLinks;
    const pathMap=(key?'<div class="route">'+printTrip(route,{day:i,rows})+legend+'</div>':'')+
      (walk?link('Google 地图 · 全程步行 ↗',walk):'')+changeTime;
    const detail=(issues.length?'<aside class="risk">'+issues.map(x=>para(x.why)).join('')+'</aside>':'')+
      parts+(advice?'<aside class="daily-advice">'+advice+'</aside>':'')+dayCost(report,i);
    const heading='<h2>'+esc(dayHeading(d,i,start))+'</h2>';
    const folio='<header><small>DAY '+String(i+1).padStart(2,'0')+'</small><a href="#top">返回目录 ↑</a></header>';
    const sectionTitle=layout==='zen'?'<div class="chapter-title">'+heading+leadStops+'</div>':heading+leadStops;
    const timetable=layout==='rail'?'<div class="notebook">'+detail+'</div>':
      layout==='film'?'<div class="frames">'+detail+'</div>':detail;
    const routeLast=longList||layout==='island'||layout==='rail';
    const dayRoute=pathMap?'<div id="route'+i+'">'+pathMap+'</div>':'';
    const jump=dayRoute&&routeLast?'<a class="day-route" href="#route'+i+'">当日路线 ↓</a>':'';
    const chapter=folio+sectionTitle+jump+(routeLast?timetable+dayRoute:dayRoute+timetable);
    return '<article id="day'+i+'">'+chapter+'</article>';
  }).join('')||'';
  const sites=places.map((p,i)=>{
    const v=p.profile,personal=visitPin(plan,p.point);
    const more=(v.links||[]).filter(([,url])=>publicImageLink(url)&&!p.sources.some(s=>s[2]===url));
    // A portable copy must remain legible even without the browser cache.
    // Keep the exact subject, source and credit for images that need a network.
    const external:string[]=[];
    const pictures=v.photos.slice(0,8).filter(v=>publicImageLink(v.url)).map((shot,k)=>{
      const src=imageSource(shot.url),page=publicImageLink(shot.page);
      const license=shot.license?'<small>'+link(shot.lic||'许可',shot.license)+'</small>':'';
      if(!src){
        external.push('<li>'+link((shot.caption||p.name+' · 图 '+(k+1))+' ↗',shot.url)+
          '<small>'+esc(shot.credit)+(page?'　'+link('原页 ↗',page):'')+'</small>'+license+'</li>');
        return '';
      }
      return '<div><a target="_blank" rel="noreferrer noopener" href="'+esc(page||shot.url)+'"><img loading="lazy" alt="'+esc(shot.caption)+
        '" src="'+src+'"><small>'+esc(shot.credit)+'</small></a>'+license+'</div>';
    }).join('');
    const morePhotos=external.length?'<details class="online"><summary>联网看原图 · '+external.length+
      ' 张</summary><ul>'+external.join('')+'</ul></details>':'';
    const data=[['怎么玩',v.play||p.summary],['简介',v.intro],['由来',v.history],['适合季节',v.season],['开放时间',publicHours(v)],
      ['费用',v.fee],['交通',v.transport],['预约',v.booking],['提醒',v.tips]];
    return '<article id="site'+i+'"><header><small>'+esc([p.region,p.kind].filter(Boolean).join(' · '))+'</small>'+
      '<a href="#top">返回目录 ↑</a></header><h2>'+esc(p.name)+'</h2>'+link((personal?'我的坐标 · ':'')+(v.address||p.local||p.name)+' ↗',pointUrl(personal||p.point))+
      '<figure>'+pictures+'</figure>'+morePhotos+'<dl>'+data.filter(([,v])=>v).map(([h,text])=>'<dt>'+h+'</dt><dd>'+esc(text)+'</dd>').join('')+
      '</dl><div class="links">'+p.sources.map(([,name,url])=>link(name||'原文',url)).join('')+
      more.map(([name,url])=>link(name,url)).join('')+'</div></article>';
  }).join('');
  const linked=!!plan&&!!result&&studio?.generated?.body===body&&!studio.manual;
  const text=linked?[changed,lead,...changed?[]:result.shape.assumptions].filter(Boolean).join('\n'):body;
  const travel=studio?.kind==='travel'||!!plan;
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
  const selected=new Set(studio?.favorites);
  const planned=new Set(plan?.days.flatMap(d=>d.items.map(v=>v.journey?.placeKey)));
  const wishes=places.flatMap((p,i)=>selected.has(p.key)&&!planned.has(p.key)?['<a href="#site'+i+'">'+esc(p.name)+'</a>']:[]);
  const wishlist=wishes.length?'<nav class="wishlist"><b>还想去</b><div>'+wishes.join('')+'</div></nav>':'';
  const site=cover?'#site'+places.findIndex(p=>p.key===cover.place.key):'';
  const keepsake=!!cover&&!!coverSrc&&(layout==='island'||layout==='rail'||layout==='zen');
  const coverCredit=cover&&coverSrc&&!keepsake?'<a href="'+site+'">'+esc(cover.place.name)+' ↗</a>':
    cardCover&&coverSrc?'<small class="card-credit">'+photoCredit(cardCover)+'</small>':'<small>封面插画</small>';
  const photo=coverSrc?'<img referrerpolicy="no-referrer" alt="'+esc(cover?.photo.caption||cardCover?.subject)+'" src="'+coverSrc+'">':'';
  const picture=keepsake?journalArt(layout)+'<a class="keepsake" href="'+site+'">'+photo+
    '<span>'+esc(cover!.place.name)+' ↗</span></a>':photo||journalArt(layout);
  const masthead='<div class="mast"><span>'+esc(detailsLine)+'</span><h1'+(layout==='zen'&&displayTitle.length>18?' class="long"':'')+'>'+esc(displayTitle)+'</h1></div>';
  const jacket=layout==='rail'?'<div class="print">'+picture+coverCredit+'</div>'+masthead:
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
  const gallery=places.map((p,i)=>'<a href="#site'+i+'">'+esc(p.name)+'</a>').join('');
  const check=plan?checks:result?.shape.check;
  const index=links?'<nav class="index"><b>每日行程</b>'+(hubs?'<a class="map-link" href="#overview">全程路线图 ↘</a>':'')+'<div>'+links+'</div></nav>':'';
  const bodyCopy='<div class="note-body">'+renderDocument(text,images)+'</div>';
  const introduction=layout==='film'?index+bodyCopy:bodyCopy+index;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${esc(title)}</title><meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${images?'data:':'https:'}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}body{font:16px/1.75 system-ui,sans-serif;color:#19211f;max-width:1020px;margin:2.5% auto;padding:0 min(5%,44px) 60px;overflow-wrap:anywhere}
h1,h2{line-height:1.36;letter-spacing:-.02em;margin:.35em 0 .65em}h1{font-size:clamp(30px,4vw,43px)}h2{font-size:26px}p,dd{white-space:pre-wrap;margin:.4em 0}
section{display:grid;grid-template-columns:min(32%,126px) 1fr;gap:1em;padding:1.1em 0;border-bottom:1px solid #e1e5e3;break-inside:avoid}
a{color:#225953;text-decoration-thickness:1px;text-underline-offset:4px}time{font-variant-numeric:tabular-nums;font-size:14px}
nav,aside{padding:1em 1.25em;border-radius:16px;background:#f5f6f4;margin:1em 0}nav a{display:inline-block;margin:3px 1.25em 3px 0}
figure{margin:1em 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(44%,173px),1fr));gap:12px}figure:empty{display:none}figure>div{min-width:0}
.online{font-size:14px;margin:12px 0 22px;color:#356258}.online summary{cursor:pointer}.online ul{padding-left:1.35em}
.online li{padding:4px 0;break-inside:avoid}.online small{display:inline-block;margin-left:1em}
img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px}small{display:block;font-size:12px;color:#5d6b64}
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
</style><body id="top" class="${travel?'journal':'document'}"${travel?' data-layout="'+layout+'"':''}>${heading}${introduction}${wishlist}
${routeIndex}
${check?.length?'<aside><b>出发前核对</b>'+check.map(para).join('')+'</aside>':''}
${chapters}${linked?'<div class="note-body">'+renderDocument(appendix,images)+'</div>':''}
${costIndex(report)}
${gallery?'<nav><b>地点与实景</b><br>'+gallery+'</nav>':''}${sites}</body></html>`;
}
