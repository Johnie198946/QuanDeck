// Look up public data by the local names in the returned itinerary.
// No requests contain the prompt, personal notes, cookies or credentials.
import {regularPage,laterServices} from './travel-departures.mjs';
import {bathArticle,usefulImage,describeScene,completeNamedPhotos,namedCovers,assortedPhotos} from './travel-albums.mjs';
import {datedRailSearch,pricePublishedServices} from './travel-connections.mjs';
import {publicName,publicStops} from './travel-locations.mjs';
import {depictedPhotos,galleryName} from './note-place-guide.mjs';
import {seasonFiles,snowPattern} from './travel-season.mjs';
const home='https://timetables.jreast.co.jp',ua='QuanDeck (https://github.com/Johnie198946/QuanDeck)';
const refs=new Map();
const Plain=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
const pathOnly=(s,p)=>{try{let u=new URL(s,p);return u.origin===home&&/^\/(\d{4}\/)?(timetable(-v)?|train)\//.test(u.pathname)&&u.pathname.endsWith('.html')?u.href:''}catch{return ''}};
const jp=x=>String(x||'').normalize('NFKC').replace(/[\x00-\x1f<>{}/\\|[\]?#@]/g,'').slice(0,58).trim();
const min=x=>/^\d\d:\d\d$/.test(x)?Number(x.slice(0,2))*60+Number(x.slice(3)):NaN;
const clean=s=>jp(s).replace(/\s+/g,'').replace(/(?:駅|站)$/u,'');

// Fixed public tourism publisher, like railway timetables. Only article
// numbers obtained from this trip's sources or the same guide may be read.
// No guessed page IDs, cookies, third-party redirects, search or login paths.
const guideArticle=/^https:\/\/www\.town\.mishima\.fukushima\.jp\/site\/kankou\/[0-9]{1,10}\.html$/;
export async function tourismArticle(url,signal){
 if(typeof url!=='string'||!guideArticle.test(url)&&!bathArticle(url))return;
 return {page:url,html:await publicText(url,5100,signal)};
}
async function publicText(url,ms=6900,signal){
 const loc=new URL(url);
 if(loc.protocol!=='https:'||!regularPage(loc.href)&&!guideArticle.test(loc.href)&&!bathArticle(loc.href)&&!['transit.yahoo.co.jp','ja.wikipedia.org','zh.wikipedia.org','en.wikipedia.org','th.wikipedia.org','www.wikidata.org','commons.wikimedia.org','www.japan47go.travel','timetables.jreast.co.jp','www8.cao.go.jp','www.kate.co.jp','shogawa-yuran.co.jp','overpass.private.coffee','overpass-api.de'].includes(loc.host)||loc.username||loc.password)throw Error('非公开资料地址');
 const memo=refs.get(loc.href);
 if(memo&&Date.now()-memo.time<600000)return memo.result;
 const request=(async()=>{
  const ac=AbortSignal.timeout(ms);
  const res=await fetch(loc,{redirect:'error',credentials:'omit',headers:{'User-Agent':ua},signal:signal?AbortSignal.any([signal,ac]):ac});
  if(!res.ok)throw Error('资料暂时不可用');
  const chunks=[];let size=0;for await(const v of res.body){size+=v.length;if(size>2700000)throw Error('页面过大');chunks.push(v)}
  const a=Buffer.concat(chunks);
  return new TextDecoder(loc.pathname.endsWith('.csv')?'shift_jis':'utf-8').decode(a)
 })();
 if(refs.size>=96)refs.delete(refs.keys().next().value);
 refs.set(loc.href,{time:Date.now(),result:request});
 try{return await request}catch(e){refs.delete(loc.href);throw e}
}
const obj=async(url,sig)=>JSON.parse(await publicText(url,7200,sig));
function safePhoto(url){
 try{const u=new URL(url);if(['upload.wikimedia.org','thumb.wikimedia.org'].includes(u.hostname)&&u.protocol==='https:'&&u.pathname.startsWith('/wikipedia/commons/')&&!u.port&&!u.username&&!u.password){u.search='';return u.href}}catch{}
 return ''
}
const positiveXY=p=>p&&Number.isFinite(p.lon)&&Number.isFinite(p.lat)&&Math.abs(p.lon)<=180&&Math.abs(p.lat)<=90&&(p.lon||p.lat)?[p.lon,p.lat]:null;
const wikiQ=(site,p)=>'https://'+site+'.org/w/api.php?'+new URLSearchParams({format:'json',formatversion:'2',action:'query',...p});
// Use the regional suffix to disambiguate same-name parks and shrines.
// Do not assign a search result just because it was the first hit.
function regionalTitle(local,region,candidates){
 const key=q=>jp(q).replace(/\s+/g,'').replace(/電車(?=.{1,15}線$)/,'電鉄');
 const city=japanStation(key(region),[]),name=key(local);
 const allowed=candidates.filter(t=>{
  const m=key(t).match(/^(.+)\(([^()]+)\)$/);
  if(!m)return key(t)===name;
  const district=m[2].replace(/[都道府県郡区市町村]$/,'');
  return m[1]===name&&(city.includes(m[2])||district.length>=2&&city.includes(district))
 });
 return allowed.length===1?allowed[0]:''
}
// A link to a branch sometimes redirects to its parent company. Its gallery
// and coordinates then describe other cities, even if the queried title was exact.
export function sameGallerySubject(query,canonical,region=''){
 // Wikipedia often redirects the full royal designation of Thai temples
 // to their short title. Strip the honorific only, never a branch or city.
 const key=v=>galleryName(jp(v)).replace(/[\s・-]/g,'');
 return !!key(query)&&(key(query)===key(canonical)||!!regionalTitle(query,region,[canonical]));
}
async function disambiguate(all,places,matched,signal){
 const pending=all.filter(pair=>!matched.some(v=>v.index===pair.index)&&pair.name.length>=3&&pair.name.length<=25&&!/ホテル|旅館|レストラン/.test(pair.name)).slice(0,6);
 const extra=[];
 for(const pair of pending){
  if(signal?.aborted)break;
  const word=pair.name.split(/[\s　]+/).at(-1);
  try{
   const obj1=await obj(wikiQ('ja.wikipedia',{list:'search',srsearch:'intitle:'+word,srlimit:'7',srprop:''}),signal);
   const title=regionalTitle(pair.name,places[pair.index]?.[2],(obj1?.query?.search||[]).map(z=>z.title).filter(v=>v!==pair.name));
   if(title&&title!==pair.name)extra.push({...pair,name:title,variant:title});
  }catch{}
 }
 return extra
}
// Query the prefecture-qualified title in the same batch as the station.
// A bare station name can resolve to a disambiguation page OR a namesake in
// a different prefecture. Only accept a qualifier present in the source POI.
export function stationArticle(name,region){
 if(!/^[一-鿿ぁ-んァ-ヶ々ー]{1,20}駅$/.test(name))return '';
 const district=japanStation(jp(region).replace(/^日本[\s、,·]*/,''),[]).match(/^(?:北海道|東京都|大阪府|京都府|[一-鿿々]{2,3}県)/)?.[0];
 return district?name+' ('+district+')':'';
}
export async function gallery(places,signal,winter=false){
 const output=[],pairs=places.slice(0,21).map((p,index)=>({id:p?.[0],name:jp(p?.[6]||p?.[1]),origin:jp(p?.[1]),index})).filter(x=>x.name);
 const languages=new Map();
 for(const pair of pairs){
  const local=pair.name;
  const site=/[\u0E00-\u0E7F]/.test(local)?'th':
    /[ぁ-んァ-ヶ]|[駅見宮橋湯沢銀宿渓込邸楽島ヶ]/.test(local)||/[県郡]|温泉|東京|日本/.test(places[pair.index]?.[2])?'ja':
    /[\u4e00-\u9fa5]/.test(local)?'zh':'en';
  if(!languages.has(site))languages.set(site,[]);
  const variant=local.replace(/(?:ビューポイント|展望台|观景点|観景台|撮影ポイント|ビュースポット|觀景台|拍摄点| viewpoint)$/i,'').trim();
  const specific=site==='ja'&&stationArticle(local,places[pair.index]?.[2]);
  languages.get(site).push({...pair,variant,specific})
 }
 await Promise.all([...languages].map(async ([lang,group])=>{
  async function look(all){
  const titles=[...new Set(all.flatMap(p=>[p.name,p.specific,p.variant]).filter(Boolean))].slice(0,48);
  const url=wikiQ(lang+'.wikipedia',{prop:'coordinates|pageimages|info|pageprops',titles:titles.join('|'),redirects:'1',piprop:'name|thumbnail',pithumbsize:'540',inprop:'url',pilimit:'40',colimit:'40'});
  const result=await obj(url,signal).catch(()=>null);
  const {pages=[],redirects=[],normalized=[]}=result?.query||{};
  const byTitle=(s,region)=>{
   const normal=normalized.find(q=>q.from===s)?.to||s;
   const key=redirects.find(r=>r.from===normal)?.to||normal;
   if(!sameGallerySubject(normal,key,region))return;
   return pages.find(p=>p.title===key&&p.pageid&&!p.missing&&!p.invalid&&!Object.hasOwn(p.pageprops||{},'disambiguation'))
  };
  for(let pair of all){
   const region=places[pair.index]?.[2];
   const exact=pair.specific&&byTitle(pair.specific,region)||byTitle(pair.name,region);
   const page=exact||byTitle(pair.variant,region);
   if(!page||!page.fullurl)continue;
   const precise=!!exact;
   const xy=precise?positiveXY(page.coordinates?.[0]):null;
   output.push({index:pair.index,id:pair.id,query:pair.name,matched:page.title,reference:page.fullurl,precise,xy,image:safePhoto(page.thumbnail?.source),filename:jpFile(page.pageimage),entity:page.pageprops?.wikibase_item});
  }
  }
  await look(group);
  if(lang==='ja'){
    const aux=await disambiguate(group,places,output,signal);
    if(aux.length)await look(aux)
  }
 }));
 output.sort((a,b)=>a.index-b.index);
 // If the article has no geotag, query only the exact linked Wikidata subject.
 const missed=output.filter(v=>(!v.xy||!v.filename)&&v.precise&&/^Q\d{1,11}$/.test(v.entity));
 if(missed.length){
  const wd=await obj('https://www.wikidata.org/w/api.php?'+new URLSearchParams({action:'wbgetentities',format:'json',ids:missed.map(x=>x.entity).join('|'),props:'claims'}),signal).catch(()=>null);
  for(const v of missed){
   const claims=wd?.entities?.[v.entity]?.claims;
   if(!claims||claims.P576?.length)continue;
   const points=claims.P625?.filter(p=>p.rank!=='deprecated'&&p.mainsnak?.datavalue?.value?.globe?.endsWith('/Q2'))||[];
   if(points.length===1){const p=points[0].mainsnak.datavalue.value;v.xy=positiveXY({lon:p.longitude,lat:p.latitude});v.geo='https://www.wikidata.org/wiki/'+v.entity}
   const img=claims.P18?.find(p=>p.rank!=='deprecated')?.mainsnak?.datavalue?.value;if(!v.filename&&typeof img==='string')v.filename=jpFile(img)
  }
 }
 if(winter)await seasonFiles(output,places,obj,signal&&AbortSignal.any([signal,AbortSignal.timeout(6200)])).catch(()=>{});
 return creditGallery(output,places,signal,obj);
}
async function creditGallery(output,places,signal,read){
 const files=[...new Set(output.flatMap(v=>[v.filename,v.seasonFile].filter(Boolean).map(f=>'File:'+f)))];
 if(files.length){
  const query=await read(wikiQ('commons.wikimedia',{prop:'imageinfo',titles:files.join('|'),iiprop:'extmetadata|url',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl|Attribution|Categories|ObjectName|ImageDescription',iiurlwidth:600}),signal).catch(()=>null);
  const norm=n=>String(n||'').normalize('NFC').replaceAll('_',' ').trim();
  for(const v of output){
   for(const name of [v.seasonFile,v.filename].filter(Boolean)){
   const page=query?.query?.pages?.find(p=>norm(p.title)===norm('File:'+name));
   const info=page?.imageinfo?.[0],meta=info?.extmetadata,lic=Plain(meta?.LicenseShortName?.value),artist=Plain(meta?.Artist?.value||meta?.Attribution?.value);
   if(!usefulImage(page,places[v.index]?.[3])){if(name===v.filename)delete v.image;continue}
   const pageUrl=info?.descriptionurl;
   const licence=String(meta?.LicenseUrl?.value||'').replace(/^http:\/\//,'https://').replace(/^\/\//,'https://');
   if(!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/i.test(pageUrl)||!/^(?:CC BY(-SA)? [\d.]+|CC0|Public domain|PD)\b/i.test(lic)||(!artist&&/^CC BY/i.test(lic)))continue;
   v.credit={page:pageUrl,lic,author:artist.slice(0,160)||'Wikimedia Commons',license:licence.startsWith('https://creativecommons.org/')?licence:pageUrl};
   const thumb=safePhoto(info.thumburl)||(name===v.filename?v.image:'');
   if(!thumb){delete v.credit;continue}
   v.image=thumb;v.filename=name;
   if(name===v.seasonFile)v.season='winter';
   break
   }
   delete v.seasonFile;
  }
 }
 return output.map(v=>({...v,image:v.credit?v.image:''}))
}
function jpFile(s){return typeof s==='string'&&s.length<240&&!/[|<>\n#]/.test(s)&&/\.(jpe?g|png|webp)$/i.test(s)?s:''}

// A translated title can identify a picture, never the coordinates of a
// branch or lookout. Only follow the encyclopaedia's own title mappings.
function leadPage(query,title){
 if(!query||!title)return;
 for(const key of ['normalized','converted','redirects']){
  const next=query[key]?.find(r=>r.from===title);
  if(next?.tofragment!==undefined)return;
  if(next)title=next.to;
 }
 const page=query.pages?.find(p=>p.title===title&&p.pageid>0&&!p.missing&&!p.invalid);
 if(page&&!Object.hasOwn(page.pageprops||{},'disambiguation'))return page;
}
const regionKey=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s_.,()"'-]+/g,'');
const labels=page=>[page?.title,page?.langlinks?.[0]?.title].filter(publicName);
export async function regionalCovers(places,signal,read=obj){
 const rows=places.filter(r=>publicName(r[1])&&publicName(r[2])).slice(0,9);
 const result=new Map(),files=[];
 // Batch both spellings with the city. Never send the activity or note.
 const [zh,en]=await Promise.all(['zh','en'].map(async lang=>{
  const titles=[...new Set(rows.flatMap(r=>[r[1],r[2],r[6]]).filter(s=>publicName(s)&&!s.includes('|')&&
    (lang==='zh'?/\p{Script=Han}/u.test(s):!/\p{Script=Han}/u.test(s))))];
  if(!titles.length)return;
  const data=await read(wikiQ(lang+'.wikipedia',{prop:'pageprops|langlinks|pageimages|extracts',
    exintro:1,explaintext:1,exlimit:20,exchars:620,piprop:'name|thumbnail',pithumbsize:540,pilimit:30,
    lllang:lang==='zh'?'en':'zh',lllimit:50,converttitles:1,redirects:1,titles:titles.join('|')}),signal).catch(()=>null);
  return data?.query;
 }));
 const lead=s=>leadPage(/\p{Script=Han}/u.test(s)?zh:en,s);
 for(const [index,[id,name,region,,,,local]] of rows.entries()){
  const city=lead(region);
  const regions=[...new Set([region,...labels(city)])];
  const scope={regions,names:[]};
  result.set(id,scope);
  for(const label of new Set([local,name].filter(publicName))){
   const page=lead(label);
   if(!page||!page.extract||page===city||regions.includes(page.title))continue;
   const intro=page.extract.slice(0,440);
   const converted=zh?.converted?.find(r=>r.from===label)?.to||label;
   if(!sameGallerySubject(converted,page.title,region)&&
      !regionKey(intro.slice(0,145)).includes(regionKey(converted)))continue;
   if(!regions.some(s=>regionKey(intro+' '+page.title).includes(regionKey(s))))continue;
   scope.names=labels(page);
   scope.intro=intro.slice(0,145);
   const filename=jpFile(page.pageimage);
   if(!filename)continue;
   files.push({id,index,filename,image:safePhoto(page.thumbnail?.source)});
   break;
  }
 }
 // City articles may use a long administrative name. Restrict shorter
 // names to labels of that same entity, never the last word of a city.
 const missing=rows.filter(row=>!files.some(file=>file.id===row[0]));
 const cityId=row=>lead(row[2])?.pageprops?.wikibase_item;
 const ids=[...new Set(missing.map(cityId).filter(id=>/^Q\d{1,11}$/.test(id)))];
 if(ids.length&&!signal.aborted){
  const data=await read('https://www.wikidata.org/w/api.php?'+new URLSearchParams({
    action:'wbgetentities',format:'json',ids:ids.join('|'),props:'labels|aliases',languages:'en'}),signal).catch(()=>null);
  for(const row of missing){
   const entry=data?.entities?.[cityId(row)];
   const extra=[entry?.labels?.en,...entry?.aliases?.en||[]].map(e=>e?.value)
    .filter(s=>publicName(s)&&s.length>=4).slice(0,6);
   const scope=result.get(row[0]);
   scope.regions=[...new Set([...scope.regions,...extra])];
  }
 }
 for(const v of await creditGallery(files,rows,signal,read)){
  if(!v.credit||!v.image)continue;
  result.get(v.id).photo={url:v.image,page:v.credit.page,caption:rows[v.index][1],
    credit:v.credit.author,license:v.credit.license,lic:v.credit.lic};
 }
 return result;
}
const rows=html=>[...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>[...m[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(td=>td[1]));
const hrefs=(html,base)=>[...String(html).matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)].map(m=>({url:pathOnly(m[1],base),name:Plain(m[2])})).filter(x=>x.url);
const timeVal=v=>/^[012]\d[0-5]\d$/.test(v)?v.slice(0,2)+':'+v.slice(2):'';
function trainDetails(html){
 const number=rows(html).find(r=>Plain(r[0])==='列車番号');
 const train=Plain(number?.[1]);
 const times=rows(html).filter(r=>r[0]?.includes('/timetable/list')&&/\d{2}:\d\d\s*(?:着|発)/.test(Plain(r[1]))).map(r=>{
  const t=Plain(r[1]);return {stop:clean(Plain(r[0])),arr:t.match(/(\d{2}:\d\d)\s*着/)?.[1]||'',dep:t.match(/(\d{2}:\d\d)\s*発/)?.[1]||'',platform:Plain(r[2]).normalize('NFKC')}
 });
 return {train,times}
}
function linePairs(html,from,to){
 const table=rows(html).map(r=>r.map(Plain));
 const id=table.find(r=>r[0]==='列車番号');
 const ix=table.findIndex(r=>clean(r[0])===from&&r[1]==='発');
 if(!id||ix<0)return [];
 const a=table[ix],y=table.find((r,i)=>i>ix&&clean(r[0])===to&&r[1]==='着'),b=y||table.find((r,i)=>i>ix&&clean(r[0])===to&&r[1]==='発');
 if(!b)return [];
 return id.map((train,i)=>({train,dep:timeVal(a[i]),arr:y?timeVal(b[i]):'',departAtTarget:!y?timeVal(b[i]):''})).filter(v=>v.dep&&(v.arr||v.departAtTarget))
}
function service(record,from,to){
 const i=record.times.findIndex(r=>r.stop===from&&r.dep);
 if(i===-1)return;
 const t=record.times.find((r,k)=>k>i&&r.stop===to&&r.arr);
 if(t)return {train:record.train,dep:record.times[i].dep,arr:t.arr,departAtTarget:t.dep,platform:record.times[i].platform,out:t.platform}
}
function searchURL(name){return home+'/cgi-bin/st_search.cgi?'+new URLSearchParams({ekimei:name,mode:'0'})}
async function departures(from,signal){
 const link=searchURL(from),q=await publicText(link,4500,signal);
 const v=hrefs(q,link).find(h=>/\/timetable\/list\d+\.html$/.test(h.url)&&clean(h.name.split('(')[0])===from);
 if(!v)return [];
 const s=await publicText(v.url,4900,signal);
 return rows(s).filter(r=>r.length===6&&r[2].includes('/timetable/')).map(r=>({label:Plain(r[0])+Plain(r[1]),direction:Plain(r[1]),station:v.url,weekday:hrefs(r[2],v.url)[0]?.url,holiday:hrefs(r[3],v.url)[0]?.url,lineDay:hrefs(r[4],v.url)[0]?.url,lineHoliday:hrefs(r[5],v.url)[0]?.url}))
}
function keyLine(url){return String(url||'').match(/timetable-v\/(\d+[du])[\d]+\.html/)?.[1]||''}
function departureDetails(html,hour,base){
 const t=[...html.matchAll(/<tr\b[^>]*id="time_(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi)].find(m=>+m[1]===+hour.slice(0,2));
 if(!t)return '';
 return hrefs(t[2],base).find(x=>x.name.startsWith(hour.slice(3))&&x.url.includes('/train/'))?.url||''
}
async function holidays(signal){
 const csv=await publicText('https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv',5000,signal);
 const ids=new Map();
 for(const line of csv.split(/\r?\n/)){
  const m=line.match(/^(\d{4})\/(\d\d?)\/(\d\d?),(.+)/);if(m)ids.set(m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'),m[4])
 }
 return ids
}
function japanStation(a,places){
 const found=places.find(v=>clean(v[1])===clean(a));
 const token=String(found?.[6]||a||'').replace(/(?:火车站|铁路站|车站|車站)$/, '駅');
 return clean(token).replace(/[东见宫桥县汤庄泷驿泽岛滨广线户后关冈长]/g,k=>
   ({'东':'東','见':'見','宫':'宮','桥':'橋','县':'県','汤':'湯','庄':'荘','泷':'滝','驿':'駅','泽':'沢','岛':'島','滨':'浜','广':'広','线':'線','户':'戸','后':'後','关':'関','冈':'岡','长':'長'})[k]||k)
}
async function operator({from,to,day,after,kind}){
 const signal=AbortSignal.timeout(12000);
 const dates=await holidays(signal).catch(()=>new Map());
 const services=await listedWindows([after,after,'train','',from,to,'','','','plan'],day,[],dates,signal);
 return services.filter(s=>s.checkedRoute&&s.forDay===day&&s.serviceDay==='listed'&&s.dep>=after&&s.arr>s.dep&&
   pathOnly(s.url,home)&&(!kind||kind==='regular'||(kind==='bullet'?/新幹線/:/特急/).test(s.train+' '+s.boardName)))
   .map(s=>({dep:s.dep,arr:s.arr,train:s.train,line:s.boardName,timetable:day+' JR 东日本时刻表',operator:true,url:s.url}));
}
export const nextDirectTrains=input=>laterServices(input,{read:publicText,holidays,normalize:japanStation,operator});
async function railCheck(leg,date,places,evidence,hols,signal){
 const [, , mode,,start,end,,,,kind]=leg;
 if(mode!=='train'||!start||!end||!Number.isFinite(min(leg[0])))return;
 const from=japanStation(start,places),to=japanStation(end,places);
 if(!from||!to||from===to)return;
 const supplied=String(leg[8]||'').split(/[,，;、\s]+/).map(id=>evidence.find(v=>v[0]===id)?.[2]).filter(Boolean).map(v=>pathOnly(v,home)).filter(Boolean);
 const all=evidence.map(s=>pathOnly(s[2],home)).filter(Boolean),paths=[...new Set([...supplied,...all])];
 const ref=paths.filter(u=>u.includes('/timetable-v/')),detail=paths.filter(u=>u.includes('/train/'));
 const shortStation=s=>/^[一-鿿々ヶぁ-んァ-ヶー０-９0-9]{1,14}$/u.test(s)&&!/酒店|饭店|附近|市区|旅馆|住处|住宿|待定|预留|未定/.test(s);
 if(!shortStation(from)||!shortStation(to))return;
 const holiday=hols.get(date)||'',isHoliday=!!holiday||[0,6].includes(new Date(date+'T12:00Z').getUTCDay());
 const finish=(t,url,checkedRoute=true)=>{
  const ver=url.match(/\/(\d{2})(\d\d)\//);
  return {...t,url,from,to,holiday,calendar:isHoliday?'周末或节假日':'平日',month:ver?'20'+ver[1]+'-'+ver[2]:'',forDay:date,
   claimedDep:leg[0],claimedArr:leg[1],reference:kind==='reference'||kind==='dated',
   exact:t.dep===leg[0],mismatch:!!(t.arr&&leg[0]===t.dep&&leg[1]!==t.arr),checkedRoute}
 };
 for(const u of detail.filter(u=>supplied.includes(u)).slice(0,3)){
  const s=await publicText(u,5000,signal).catch(()=>''),pair=directService(s,from,to,leg[0]);
  if(pair&&pair.dep===leg[0]){
   const checked=await datedService(s,u,pair,from,to,date,signal);
   return finish(checked,checked.url)
  }
 }
 const routes=await departures(from,signal).catch(()=>[]);
 // A station can serve dozens of lines. Only read the cited route or an unambiguous small station.
 const cited=r=>[r.lineHoliday,r.lineDay].some(line=>ref.some(u=>keyLine(u)&&keyLine(line)===keyLine(u)))||[r.holiday,r.weekday].some(x=>supplied.includes(x));
 const ordered=routes.filter(cited);
 if(routes.length<=4)ordered.push(...routes.filter(r=>!cited(r)));
 let nearby;
 for(let r of ordered.slice(0,4)){
  const line=isHoliday?r.lineHoliday:r.lineDay,station=isHoliday?r.holiday:r.weekday;
  if(!station||!line)continue;
  const possible=linePairs(await publicText(line,4700,signal).catch(()=>''),from,to);
  if(!possible.length)continue;
  const when=min(leg[0]);
  const pair=possible.find(t=>t.dep===leg[0])||possible.filter(t=>min(t.dep)>=when-40&&min(t.dep)<when+150).sort((a,b)=>Math.abs(when-min(a.dep))-Math.abs(when-min(b.dep)))[0];
  if(!pair)continue;
  const st=await publicText(station,5000,signal).catch(()=>''),train=departureDetails(st,pair.dep,station);
  if(train){
   const s=await publicText(train,4500,signal).catch(()=>''),actual=columnService(s,from,to,pair.train,pair.dep);
   if(actual&&actual.train===pair.train&&actual.dep===pair.dep){
    const checked=await datedService(s,train,actual,from,to,date,signal);
    const res=finish({...checked,station:r.station},checked.url);
    if(res.exact)return res;
    if(!nearby||!nearby.checkedRoute||Math.abs(when-min(nearby.dep))>Math.abs(when-min(res.dep)))nearby=res;
    continue
   }
  }
  if(pair.arr&&!nearby)nearby=finish({...pair,station:r.station},line,false);
 }
 return nearby
}
// When the first day found no public media, run the full plan's second
// attempt during drafting. The route, schedules and map points still use
// the final days. The result is single-use and scoped to this request.
export function itineraryGallery(signal,load=gallery){
 let pending;
 return async(places,stop,winter,moreDays)=>{
   const key=JSON.stringify([winter,places]);
   const next=pending;
   pending=undefined;
   stop.throwIfAborted();
   if(!moreDays&&next?.key===key)return next.reply;
   const media=await load(places,stop,winter);
   if(moreDays&&!media.length&&!signal.aborted&&!stop.aborted&&places.length&&
     places.every(p=>publicName(p[6]||p[1])&&publicName(p[2]))){
     const retry=AbortSignal.any([signal,AbortSignal.timeout(24500)]);
     pending={key,reply:load(places,retry,winter).catch(()=>[])};
   }
   return media;
 };
}
export async function enrich(shape,signal,progress=()=>{},winter=false,previousPoints=[],{placesOnly=false,onMedia,loadGallery=gallery,moreDays=false}={}){
 const list=a=>Array.isArray(a)?a.filter(Boolean):[];
 const places=list(shape?.places).filter(Array.isArray),evidence=list(shape?.sources).filter(Array.isArray),days=list(shape?.days).slice(0,60);
 const date=(i)=>new Date(Date.parse(shape.start+'T12:00Z')+86400000*i).toISOString().slice(0,10);
 const out={at:new Date().toISOString(),media:[],rail:[],windows:[],holidays:[],feed:''};
 const busTask=placesOnly?undefined:operatorLookups(evidence.map(v=>v?.[2]),signal).then(v=>{out.bus=v.tables;out.ships=v.ships;if(v.tables.length||v.ships.length)progress('bus',v.tables.length+v.ships.length)}).catch(()=>{});
 winter=!!winter||snowPattern.test([shape.title,shape.answer,...days.map(d=>d.name)].join(" "));
 const mediaSignal=placesOnly?AbortSignal.any([signal,AbortSignal.timeout(5000)]):signal;
 const photoTask=loadGallery(places,mediaSignal,winter&&!placesOnly,moreDays).then(v=>{out.media=v;progress('media',v.filter(p=>p.image).length)}).catch(()=>{});
 const isJP=evidence.some(r=>/\.jreast\.co\.jp|\.go\.jp|\.or\.jp|\.lg\.jp/.test(r[2]))||/日本/.test(shape.area||'');
 // Both use the same disambiguated media. Album reads needn't wait for map pins.
 const pointsTask=photoTask.then(()=>{
   if(!signal.aborted)onMedia?.(out.media);
   return publicStops(shape,out.media,isJP,japanStation,signal,undefined,obj,previousPoints,publicText)
 })
   .then(points=>{out.points=points;progress('points',points.length)}).catch(()=>{});
 if(!placesOnly&&isJP&&days.length&&Number.isFinite(Date.parse(shape.start+'T12:00Z'))){
   const fares=datedRailSearch(days,shape.start,places,japanStation,publicText,signal,progress).catch(()=>()=>[]);
   const hols=await holidays(signal).catch(()=>new Map());
   if(hols.size)out.feed='https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html';
   const tasks=[];
   days.forEach((d,i)=>{
    const day=date(i);if(hols.has(day))out.holidays.push({day,label:hols.get(day)});
    if(Array.isArray(d.events))d.events.forEach((leg,k)=>{if(leg?.[2]==='train'&&tasks.length<20)tasks.push([leg,day,i,k])})
   });
   async function worker(){
    while(tasks.length&&!signal.aborted){
     const [leg,day,i,k]=tasks.shift();
     if(leg?.[9]==='plan'&&out.windows.length<7){
      const services=await listedWindows(leg,day,places,hols,signal).catch(()=>[]);
      if(services.length){
       out.windows.push({i,k,day,from:leg[4],to:leg[5],start:leg[0],end:leg[1],services});continue
      }
     }
     const pair=await railCheck(leg,day,places,evidence,hols,signal).catch(()=>null);
     if(pair){out.rail.push({...pair,i,k});progress('rail',out.rail.length)}
    }
   }
   await Promise.all([worker(),worker()]);
   const alternatives=connectionAlternates(out,days,AbortSignal.any([signal,AbortSignal.timeout(7100)]));
   const [resolveFares]=await Promise.all([fares,pointsTask]);
   out.tickets=resolveFares(out.points||[]);
   await Promise.all([alternatives,pricePublishedServices(shape,out,japanStation,publicText,signal).catch(()=>{})]);
 }
 await Promise.all([photoTask,busTask,pointsTask]);
 return {...out,rail:out.rail.sort((a,b)=>a.i-b.i||a.k-b.k)}
}
export {regionalTitle,timeVal,linePairs,service,trainDetails,departureDetails,clean,safePhoto,japanStation,keyLine}


// Read the operator's published matrix without turning alternating T1/T2 cells into one list.
export function kateTables(html,url){
 const results=[];
 for(const m of html.matchAll(/<table\b[^>]*class="timetable"[^>]*>([\s\S]*?)<\/table>/ig)){
  const index=[...m[1].matchAll(/<th class="(dep_box|arr_box)"[^>]*>[\s\S]*?<span class="name[^"]*">([^<]{1,96})<\/span>/gi)].map(v=>({at:v[1]==='dep_box'?'dep':'arr',name:Plain(v[2])}));
  if(index.length<2||index.length>25)continue;
  const grid=[];
  for(const line of m[1].matchAll(/<tr class="time"[^>]*>([\s\S]*?)<\/tr>/gi)){
   const times=[...line[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)].filter(v=>!v[1].includes('company')).map(v=>Plain(v[2]).match(/^\d{1,2}:[0-5]\d$/)?.[0]?.padStart(5,'0')||'');
   if(times.length!==index.length||times.filter(Boolean).length<2)continue;
   grid.push(times)
  }
  if(grid.length&&index.some(z=>z.at==='dep')&&index.some(z=>z.at==='arr'))results.push({index,grid:grid.slice(0,130),url,at:new Date().toISOString()});
 }
 return results
}
export async function buses(addresses,signal){
 const urls=[...new Set(addresses)].filter(str=>typeof str==='string'&&/^https:\/\/www\.kate\.co\.jp\/(?:(?:ja|en|cn|tw|ko|zh-cn|zh-tw)\/)?timetable\/detail\/[a-zA-Z0-9_-]{1,10}\/?$/.test(str));
 const result=[],seen=new Set();
 for(const u of urls.slice(0,12)){
  if(signal.aborted)break;
  const address=u.replace(/\/(?:ja|en|cn|tw|ko|zh-cn|zh-tw)\/timetable\//,'/timetable/').replace(/\/?$/,'/');
  if(seen.has(address.toLowerCase()))continue;
  if(seen.size>=4)break;seen.add(address.toLowerCase());
  const html=await publicText(address,6000,signal).catch(()=>'');
  if(html)result.push(...kateTables(html,address))
 }
 return result
}

const shipURL='https://shogawa-yuran.co.jp/timetable/';
// The heading specifies the service period, including one that straddles the new year.
export function seasonalTables(html,url=shipURL){
 const result=[],text=Plain(html).normalize('NFKC');
 const limit=text.match(/大牧港では[^。]{1,110}下船出来ません/)?.[0]||'';
 for(const m of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/ig)){
  const prev=Plain(html.slice(Math.max(0,m.index-450),m.index)).normalize('NFKC');
  const span=prev.match(/([春夏秋冬通常]+ダイヤ)\s*[\(（]\s*(\d+)月(\d+)日[~〜～](\d+)月(\d+)日\s*[\)）]\s*$/);
  if(!span)continue;
  const matrix=rows(m[1]).map(r=>r.map(v=>Plain(v).normalize('NFKC')));
  const h=matrix.map(r=>r.filter(v=>/港[発着]$/.test(v))).find(r=>r.length===4);
  if(!h||!h.every((s,i)=>s.endsWith(i%2?'着':'発')))continue;
  const grid=matrix.map(r=>r.filter(v=>/^\d{1,2}:[0-5]\d$/.test(v)).map(v=>v.padStart(5,'0'))).filter(r=>r.length===4);
  if(!grid.length)continue;
  for(let i=0;i<4;i+=2){
   const index=h.slice(i,i+2).map((n,j)=>({at:j?'arr':'dep',name:n.slice(0,-1)}));
   result.push({mode:'boat',url,at:new Date().toISOString(),index,grid:grid.map(v=>v.slice(i,i+2)),
    period:{label:span[1],start:+span[2]*100+Number(span[3]),end:+span[4]*100+Number(span[5])},limitedLanding:!!limit});
  }
 }
 return result
}
export async function vessels(addresses,signal){
 if(!addresses.some(url=>typeof url==='string'&&/^https:\/\/shogawa-yuran\.co\.jp\/timetable\/?(?:#.*)?$/.test(url)))return [];
 const html=await publicText(shipURL,6500,signal).catch(()=>'');
 return seasonalTables(html)
}
export async function operatorLookups(links,signal){
 const [bus,boat]=await Promise.all([buses(links,signal),vessels(links,signal)]);
 return {tables:bus,ships:boat}
}

// The edition date in a JR URL and the train's actual operating calendar differ.
// Read only the operator's own date field. An absent date never confirms a train.
// A date marked "other" links to the same service running with a
// different schedule or platform. The default table is not valid that day.
function scheduledDate(html,date){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||!String(html).includes('このページに表示されている時刻で運転する日'))return {};
 const [y,m,d]=date.split('-').map(Number);
 for(const calendar of String(html).matchAll(/<table\b[^>]*class=['"]calendar-month['"][^>]*>([\s\S]*?)<\/table>/ig)){
  if(Plain(calendar[1].match(/<caption[^>]*>([\s\S]*?)<\/caption>/i)?.[1])!==y+'年'+m+'月')continue;
  for(const cell of calendar[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/ig)){
   if(Plain(cell[2])!==String(d))continue;
   const cls=cell[1].match(/class=['"]([^'"]+)['"]/i)?.[1]?.split(/\s+/)||[];
   if(cls.includes('other')){
    const links=[...cell[2].matchAll(/<a\b[^>]*\bhref=["'](\d{4,9}\.html)["'][^>]*>\s*(\d{1,2})\s*<\/a>/ig)];
    return {other:links.length===1&&+links[0][2]===d?links[0][1]:''};
   }
   return {value:cls.includes('ok')?'listed':cls.includes('ng')?'unlisted':''};
  }
 }
 return {};
}
export function publishedDay(html,date){
 return scheduledDate(html,date).value||'';
}
export async function datedService(html,url,pair,from,to,date,signal,read=publicText){
 const cell=scheduledDate(html,date);
 const fallback={...pair,url,serviceDay:cell.value||''};
 if(cell.other===undefined)return fallback;
 if(!cell.other||!/^https:\/\/timetables\.jreast\.co\.jp\/(?:\d{4}\/)?train\/\d+\/\d+\.html$/.test(url))return fallback;
 const target=new URL(cell.other,url).href;
 if(target===url)return fallback;
 const linked=await read(target,4200,signal).catch(()=>'');
 if(publishedDay(linked,date)!=='listed')return fallback;
 const actual=columnService(linked,from,to,pair.train,pair.dep);
 // Never transfer a platform or fare from a different departure.
 if(!actual)return {...fallback,serviceDay:'unlisted'};
 return {...actual,url:target,serviceDay:'listed'};
}

// Pick the station table containing this exact train link. Results from other lines
// are never mixed in, even if the departure minute or the train number matches.
export function neighbourURLs(stationHTML,base,selected){
 const list=[];
 for(const m of stationHTML.matchAll(/<tr\b[^>]*id="time_(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi)){
  const hour=m[1].padStart(2,'0');
  for(const a of hrefs(m[2],base)){
   const minute=a.name.match(/^([0-5]\d)/)?.[1];
   if(minute&&a.url?.includes('/train/'))list.push({dep:hour+':'+minute,url:a.url})
  }
 }
 if(!list.some(t=>t.url===selected.url&&t.dep===selected.dep))return null;
 const others=list.filter(t=>t.url!==selected.url).map(t=>({...t,gap:min(t.dep)-min(selected.dep)})).filter(t=>Math.abs(t.gap)<=230);
 return [others.filter(t=>t.gap>0).sort((a,b)=>a.gap-b.gap)[0],others.filter(t=>t.gap<0).sort((a,b)=>b.gap-a.gap)[0]].filter(Boolean)
}
async function nearbyServices(pair,signal){
 const full=await publicText(pair.url,4700,signal);
 const stop=hrefs(full,pair.url).find(x=>x.url?.match(/\/timetable\/list\d+\.html$/)&&clean(x.name)===pair.from)?.url;
 if(!stop)return [];
 const html=await publicText(stop,4900,signal);
 const routes=rows(html).filter(r=>r.length===6&&r[2].includes('/timetable/'));
 const day=pair.calendar==='平日'?2:3;
 const candidate=routes.map(r=>hrefs(r[day],stop)[0]?.url).filter(Boolean);
 if(candidate.length>6)return [];
 let neighbours;
 for(const table of candidate){
  const s=await publicText(table,3200,signal).catch(()=>'');
  neighbours=neighbourURLs(s,table,pair);
  if(neighbours)break
 }
 const out=[];
 for(const t of neighbours||[]){
  const detail=await publicText(t.url,3700,signal).catch(()=>'');
  const srv=directService(detail,pair.from,pair.to,t.dep);
  if(!srv||srv.dep!==t.dep||!srv.train||!srv.arr||min(srv.arr)<=min(srv.dep))continue;
  const checked=await datedService(detail,t.url,srv,pair.from,pair.to,pair.forDay,signal);
  if(checked.serviceDay!=='listed')continue;
  out.push({...checked,from:pair.from,to:pair.to,forDay:pair.forDay,calendar:pair.calendar,month:pair.month,holiday:pair.holiday,reference:true,checkedRoute:true})
 }
 return out
}
export async function connectionAlternates(out,days,signal){
 const points=out.rail.filter(r=>r.checkedRoute&&r.exact&&r.reference&&r.url?.includes('/train/')&&r.serviceDay==='listed');
 const prior=points.filter(r=>['flight','boat','train','bus'].includes(days[r.i]?.events?.[r.k-1]?.[2]));
 const order=prior.sort((a,b)=>Number(days[b.i]?.events?.[b.k+1]?.[2]==='train')-Number(days[a.i]?.events?.[a.k+1]?.[2]==='train'));
 for(const t of order.slice(0,3)){
  if(signal.aborted)break;
  const options=await nearbyServices(t,signal).catch(()=>[]);
  if(options.length)t.options=options
 }
}


// A planning window is not a train reservation. Resolve only station boards
// naming that exact destination. Large interchanges can have dozens of lines.
export function matchingBoards(routes,to,dateOff){
 const day=dateOff?'holiday':'weekday',line=dateOff?'lineHoliday':'lineDay';
 const found=[],seen=new Set();
 for(const r of routes){
  // Express names do not necessarily end with 線. A separate direction
  // cell also prevents matching a partial suffix of a different city.
  const sign=String(r.direction||String(r.label||'').split('線').at(-1)).normalize('NFKC').split('方面')[0];
  const names=sign.split(/[、・,\/()→\s]/).filter(Boolean).map(clean);
  if(!names.includes(to)||!r[line]||!r[day]||seen.has(r[line]))continue;
  seen.add(r[line]);found.push({station:r[day],matrix:r[line],board:r.station})
 }
 return found.slice(0,2)
}
// Some through trains change number. Never join columns or use the 発
// at an intermediate stop as its 着. Require both stops in one column.
export function columnService(html,from,to,expected,dep){
 const table=rows(html),numbers=table.find(r=>Plain(r[0])==='列車番号');
 if(!numbers||!expected||!dep)return;
 for(let i=1;i<numbers.length;i++){
  if(Plain(numbers[i])!==expected)continue;
  const cells=table.filter(r=>r[0]?.includes('/timetable/list')).map(r=>{
   const t=Plain(r[2*i-1]);
   return {stop:clean(Plain(r[0])),arr:t.match(/(\d{2}:\d\d)\s*着/)?.[1]||'',dep:t.match(/(\d{2}:\d\d)\s*発/)?.[1]||'',platform:Plain(r[2*i]).normalize('NFKC').slice(0,16)}
  });
  const v=service({train:expected,times:cells},from,to);
  if(v&&v.dep===dep&&min(v.arr)>min(dep)&&min(v.arr)<1440)return v
 }
}
// When rereading an amended itinerary, look in every column of the
// published service. A train can change number at the departure station.
export function directService(html,from,to,dep){
 const cells=rows(html).find(r=>Plain(r[0])==='列車番号');
 if(!cells||cells.length<2||cells.length>12)return;
 const matches=new Map();
 for(const train of new Set(cells.slice(1).map(Plain))){
  if(!/^[0-9A-Z]{2,12}$/.test(train))continue;
  const pair=columnService(html,from,to,train,dep);
  if(pair)matches.set(train,pair);
 }
 if(matches.size===1)return matches.values().next().value;
}
export function departuresInWindow(matrix,board,station,from,to,start){
 const pairs=linePairs(matrix,from,to),selected=[];
 const times=pairs.filter(x=>min(x.dep)>=min(start)&&min(x.dep)<=min(start)+100&&/^[0-9A-Z]{2,12}$/.test(x.train));
 for(const item of times){
  const url=departureDetails(board,item.dep,station);
  if(!url||selected.some(y=>y.url===url&&y.train===item.train))continue;
  selected.push({dep:item.dep,train:item.train,url});
  if(selected.length>=6)break
 }
 return selected
}
export async function listedWindows(leg,date,places,hols,signal){
 if(leg?.[2]!=='train'||leg[9]!=='plan'||!Number.isFinite(min(leg[0]))||!Number.isFinite(min(leg[1])))return [];
 const from=japanStation(leg[4],places),to=japanStation(leg[5],places);
 if(!from||!to||from===to||[from,to].some(s=>!/^[一-鿿々ヶぁ-んァ-ヶー０-９0-9]{1,14}$/u.test(s)||/酒店|饭店|附近|市区|旅馆|住处|住宿|待定|预留|未定/.test(s)))return [];
 const holiday=hols.get(date)||'',off=!!holiday||[0,6].includes(new Date(date+'T12:00Z').getUTCDay());
 const board=await departures(from,signal),result=[];
 for(const r of matchingBoards(board,to,off)){
  if(signal.aborted)break;
  const [matrix,station]=await Promise.all([r.matrix,r.station].map(url=>publicText(url,5900,signal).catch(()=>'')));
  const list=departuresInWindow(matrix,station,r.station,from,to,leg[0]);
  for(const x of list){
   if(signal.aborted||result.length>=3)break;
   const html=await publicText(x.url,4200,signal).catch(()=>'');
   const pair=columnService(html,from,to,x.train,x.dep);
   if(!pair)continue;
   const v=await datedService(html,x.url,pair,from,to,date,signal);
   if(v.serviceDay!=='listed')continue;
   if(result.some(y=>y.train===v.train&&y.dep===v.dep))continue;
   const ver=x.url.match(/\/(\d{2})(\d\d)\//);
   result.push({...v,from,to,station:r.board,boardName:board.find(y=>[y.lineDay,y.lineHoliday].includes(r.matrix))?.label,calendar:off?'周末或节假日':'平日',holiday,forDay:date,
    checkedRoute:true,serviceDay:'listed',reference:true,month:ver?'20'+ver[1]+'-'+ver[2]:''})
  }
 }
 return result.sort((a,b)=>a.dep.localeCompare(b.dep))
}

export async function coverAlternatives(place,aliases,article,signal,areas){
 if(article?.entity){
  const direct=await depictedPhotos(url=>obj(url,signal),article.entity,file=>usefulImage(file,place[3])).catch(()=>[]);
  if(direct.length)return direct.map(({url,source,credit})=>({url,page:source,credit,caption:place[1]}));
 }
 return signal.aborted?[]:namedCovers(place,aliases,obj,signal,areas);
}
// Query only the Commons category attached to the matched article. An image of
// another result in the same town is never used to fill gaps in this gallery.
export async function commonsPictures(subjects,signal,records=[]) {
 const result=new Map();
 const work=subjects.filter(p=>(p.precise||p.scene)&&/^Q\d{1,11}$/.test(p.entity)).slice(0,18);
 const identifiers=new Set(work.map(v=>v.id));
 const more=completeNamedPhotos(records.filter(v=>!identifiers.has(v.place[0])),result,obj,signal);
 if(!work.length){await more;return result}
 const wiki=await obj('https://www.wikidata.org/w/api.php?'+new URLSearchParams({action:'wbgetentities',format:'json',ids:work.map(x=>x.entity).join('|'),props:'sitelinks',sitefilter:'commonswiki'}),signal).catch(()=>({}));
 async function next(){
  while(work.length&&!signal.aborted){
   const p=work.shift();
   const kind=records.find(x=>x.place[0]===p.id)?.place[3];
   const direct=await depictedPhotos(url=>obj(url,signal),p.entity,file=>usefulImage(file,kind)).catch(()=>[]);
   const named=direct.map(({url,source,credit})=>({url,page:source,credit,caption:describeScene(p.matched,decodeURIComponent(source).split('/').at(-1))}));
   result.set(p.id,assortedPhotos(named));
   if(result.get(p.id).length>=10)continue;
   const category=wiki.entities?.[p.entity]?.sitelinks?.commonswiki?.title;
   if(!/^Category:[^|{}\[\]<>#]{2,100}$/.test(category))continue;
   const query=wikiQ('commons.wikimedia',{generator:'categorymembers',gcmtitle:category,gcmtype:'file',gcmlimit:'24',
     prop:'imageinfo',iiprop:'extmetadata|url|size',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl|Attribution|Categories|ObjectName|ImageDescription',iiurlwidth:'960'});
   const data=await obj(query,signal).catch(()=>null),photos=[];
   for(const file of data?.query?.pages||[]){
    const info=file.imageinfo?.[0],meta=info?.extmetadata;
    const url=safePhoto(info?.thumburl),page=info?.descriptionurl;
    if(!url||!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/i.test(page)||info.width<480||info.height<320||
       !usefulImage(file,kind)||!jpFile(file.title)||/map\b|flag|diagram|地図|平面図|図面|logo|satellite|drawing|postcard|poster|広告|案内図/i.test(file.title))continue;
    const lic=Plain(meta?.LicenseShortName?.value),artist=Plain(meta?.Artist?.value||meta?.Attribution?.value);
    const link=String(meta?.LicenseUrl?.value||'').replace(/^http:\/\//,'https://').replace(/^\/\//,'https://');
    if(!/^(?:CC BY(-SA)? [\d.]+|CC0|Public domain|PD)\b/i.test(lic)||(!artist&&/^CC BY/i.test(lic)))continue;
    photos.push({url,page,caption:describeScene(p.matched,file.title),credit:artist.slice(0,160)||'Wikimedia Commons',lic,
      license:link.startsWith('https://creativecommons.org/')?link:page});
   }
   result.set(p.id,assortedPhotos([...named,...photos]));
  }
 }
 await Promise.all([more,next(),next()]);
 return result;
}
