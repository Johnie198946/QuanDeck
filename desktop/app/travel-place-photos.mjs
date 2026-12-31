import {readTravelPage,placeReadIssue} from './online-client.mjs';
import {safePhoto} from './travel-evidence.mjs';
import {foldedName,publicLabel} from './travel-place-names.mjs';
import {streetPhoto} from './travel-street-photos.mjs';
import {samePlace} from './travel-fusion.mjs';
import {lookupStops} from './travel-search.mjs';
import {placeSources,photoPolicy} from './travel-sources.mjs';
export {photoPolicy};

const entity=/^Q[1-9]\d{0,11}$/;
const tag=/^(File|Category):[^|\[\]{}<>\p{C}?#\\/:]{2,136}$/u;
const decorative=/(?:\b(?:flag|logo|drawing|painting|map|diagram|sign|postcard|statue|portrait|stamp|poster|icon|aerial plan)\b|案内図|地図|地图|標識|看板|ロゴ|平面図|版画|海报|ポスター|浮世絵)/iu;
const fileTitle=title=>typeof title==='string'&&tag.test(title)&&/^File:.+\.(?:jpe?g|png|webp)$/iu.test(title)&&
  !decorative.test(title.replace(/[_-]/g,' '))&&!/%[0-9a-f]{2}/iu.test(title);
const normalized=s=>s.normalize('NFC').replace(/_/g,' ').trim();
const agent='QuanDeck/1.0 (https://github.com/Johnie198946/QuanDeck)';
const api=(site,args)=>'https://'+site+'/w/api.php?'+new URLSearchParams({format:'json',formatversion:'2',...args});
const info={action:'query',prop:'imageinfo',iiurlwidth:'960',iiprop:'url|size|mime|extmetadata',
  iiextmetadatafilter:'Artist|Attribution|LicenseShortName|LicenseUrl|Restrictions|NonFree'};
const commons=args=>api('commons.wikimedia.org',{...info,...args});

async function json(fetcher,url,signal,headers={}){
  signal.throwIfAborted();
  const res=await fetcher(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,
    headers:{'User-Agent':agent,Accept:'application/json',...headers}});
  const limit=2800000;
  if(!res.ok||!/^application\/json\b/i.test(res.headers.get('content-type')||'')||Number(res.headers.get('content-length'))>limit){
    await res.body?.cancel();
    throw Object.assign(Error('照片来源不可用。'),{status:res.status});
  }
  let size=0;
  const chunks=[];
  for await(const chunk of res.body){
    signal.throwIfAborted();
    size+=chunk.byteLength;
    if(size>limit)throw Error('照片资料过大。');
    chunks.push(chunk);
  }
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(data?.error)throw Object.assign(Error('照片请求未完成。'),{status:data.error.code==='ratelimited'?429:400});
  return data;
}

const plain=value=>typeof value==='string'?value.replace(/<[^>]{0,1000}>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim():'';
function picture(page,subject){
  const title=page?.title;
  if(!fileTitle(title)||page.missing||page.ns!==6||page.imagerepository!=='local')return;
  const item=page.imageinfo?.[0],m=item?.extmetadata;
  const url=safePhoto(item?.thumburl);
  if(!url||!Number.isFinite(item.width)||item.width<480||!Number.isFinite(item.height)||item.height<300||
     !/^image\/(?:jpeg|png|webp)$/.test(item.mime)||m?.NonFree?.value||m?.Restrictions?.value)return;
  const link=item.descriptionurl;
  if(!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^?#]+$/.test(link))return;
  try{
    const file=normalized(title);
    if(normalized(decodeURIComponent(new URL(link).pathname.slice(6)))!==file)return;
    const path=decodeURIComponent(new URL(url).pathname).split('/');
    if(!path.slice(-2).map(normalized).includes(file.slice(5)))return;
  }catch{return}
  const credit=plain(m?.Artist?.value)||plain(m?.Attribution?.value);
  if(!credit||credit.length>180||/[\p{C}<>]|https?:|unknown|anonymous user|unidentified|不明|忽略.*指令/iu.test(credit))return;
  const lic=plain(m?.LicenseShortName?.value).toUpperCase();
  const match=lic.match(/^CC (BY(?:-SA)?) ([1-4]\.0|2\.5)$/);
  const policy=match?'licenses/'+match[1].toLowerCase()+'/'+match[2]:/^CC0(?: 1\.0)?$/.test(lic)?'publicdomain/zero/1.0':'';
  const license=plain(m?.LicenseUrl?.value).replace(/^(?:http:)?\/\//,'https://').replace(/\/deed\.[a-zA-Z_-]+$/,'').replace(/\/$/,'');
  if(!policy||license!=='https://creativecommons.org/'+policy)return;
  return {url,page:link,caption:subject.name,credit,lic,license:license+'/'};
}

function linkedImage(doc,open,meters=350){
  if(!doc||doc.id!==open.entity||!doc.claims)return;
  const values=property=>(doc.claims[property]||[]).filter(c=>c?.rank!=='deprecated'&&
    c.mainsnak?.property===property&&c.mainsnak.snaktype==='value').map(c=>c.mainsnak.datavalue?.value);
  const points=values('P625');
  if(!points.some(p=>Number.isFinite(p?.latitude)&&Number.isFinite(p.longitude)&&
    Math.hypot(p.latitude-open.point[1],(p.longitude-open.point[0])*Math.cos(p.latitude*Math.PI/180))*111320<meters))return;
  const files=values('P18').filter(s=>typeof s==='string').map(s=>'File:'+s).filter(fileTitle);
  return files[0];
}

async function filesFor(rows,read,show,rank){
  const files=[...new Set(rows.map(r=>r.title).filter(fileTitle))];
  if(!files.length)return;
  const data=await read(commons({titles:files.join('|')}));
  const pages=data?.query?.pages;
  if(!Array.isArray(pages)||pages.length>files.length)return;
  for(const {row,title} of rows){
    if(!title)continue;
    const match=pages.filter(p=>p.title&&normalized(p.title)===normalized(title));
    if(match.length!==1)continue;
    const photo=picture(match[0],row);
    if(photo)show(row,{photo},rank);
  }
}

// Only registered public features are eligible for this fallback. Use the
// native title from the map, never the user's words, a model guess or GPS.
function publicArticle(row){
  const {article,landmark,names=[]}=row.open;
  if(article){
    const [language,...title]=article.split(':');
    if(!['ja','zh','en'].includes(language)||title.length!==1)return;
    return {site:language+'wiki',title:normalized(title[0])};
  }
  if(!landmark)return;
  const title=names[0];
  if(!title||!publicLabel.test(title)||title.length<3||title.length>64||
    !/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(title)||
    /[0-9]{4}|番地|連絡先|アパート|住宅|会社|分店|支店|別館|駐車場|バス停|入口|案内所/u.test(title))return;
  return {site:'jawiki',title};
}

async function linkedArticles(group,read,show){
  const site=group[0].site;
  const titles=[...new Set(group.map(g=>g.title))];
  const data=await read(api('www.wikidata.org',{action:'wbgetentities',sites:site,titles:titles.join('|'),
    props:'claims|sitelinks',sitefilter:site}));
  const entities=Object.values(data?.entities||{});
  if(entities.length>titles.length)return;
  const targets=[];
  for(const {row,title} of group){
    if(group.filter(g=>g.title===title).length!==1)continue;
    const matches=entities.filter(item=>entity.test(item?.id)&&item.sitelinks?.[site]?.title===title);
    if(matches.length!==1)continue;
    const [item]=matches;
    // A way or relation is represented by its centre. Allow the same
    // displacement as cross-map fusion for a named bounded feature.
    const meters=row.open.article||/\/(way|relation)\//.test(row.open.source)?130:80;
    const file=linkedImage(item,{...row.open,entity:item.id},meters);
    if(file)targets.push({row,title:file,id:item.id});
  }
  await filesFor(targets,read,(row,patch,rank)=>{
    const id=targets.find(t=>t.row===row).id;
    show(row,{...patch,photoSource:'https://www.wikidata.org/wiki/'+id},rank);
  },2);
}

async function wikidata(rows,read,show){
  const ids=[...new Set(rows.map(r=>r.open.entity).filter(id=>entity.test(id)))];
  if(!ids.length)return;
  const data=await read(api('www.wikidata.org',{action:'wbgetentities',ids:ids.join('|'),props:'claims'}));
  const targets=rows.map(row=>({row,title:linkedImage(data?.entities?.[row.open.entity],row.open)}));
  await filesFor(targets,read,show,2);
}

// Category membership alone may mean "on this street". When a category
// has multiple sights accept only a file explicitly depicting this Wikidata
// object, or a full subject title in its own exact OSM-linked category.
async function category(row,read,show){
  const {commons:title,entity:id,names}=row.open;
  const hasCategory=tag.test(title)&&title.startsWith('Category:');
  if(!hasCategory&&!entity.test(id))return;
  const params=entity.test(id)?{generator:'search',gsrnamespace:'6',gsrlimit:'5',gsrsearch:'haswbstatement:P180='+id+' filetype:bitmap'}:
    {generator:'categorymembers',gcmtitle:title,gcmtype:'file',gcmlimit:'6'};
  const data=await read(commons(params));
  const pages=data?.query?.pages;
  if(!Array.isArray(pages)||pages.length>6)return;
  const labels=[...names,row.name,row.local].map(foldedName).filter(n=>n.length>=3);
  for(const p of pages){
    if(entity.test(id)){
      // Category and depicts searches can also surface photos of a nearby
      // building or a different city. Demand a corroborating full label.
      const stem=foldedName(p.title?.slice(5).replace(/\.[a-z]+$/i,''));
      if(!labels.some(label=>stem.includes(label)))continue;
    }else{
      const stem=foldedName(p.title?.slice(5).replace(/\.[a-z]+$/i,'').replace(/[ _-]+(?:\d{4}[-_ ]?)?\d{1,4}$/u,''));
      if(!labels.includes(stem)||!labels.includes(foldedName(title.slice(9))))continue;
    }
    const photo=picture(p,row);
    if(photo){show(row,{photo},1);return}
  }
}

// Reviewed public cross-reference for a snapshot without media tags.
// Require the precise node, name and coordinates. The media API still
// verifies the file's current name, author, licence and derivative URL.
function mediaReference(card){
  const {open}=card;
  if(open.source!=='https://www.openstreetmap.org/node/4350399284'||card.name!=='大牧温泉'||
    open.entity&&open.entity!=='Q11437790'||Math.hypot(open.point[0]-136.9941115,open.point[1]-36.5004964)>.0004)return card;
  return {...card,open:{...open,entity:'Q11437790',commons:open.commons||'File:Ohmaki spa（大牧温泉）.jpg'}};
}

// Optional work is bounded to this request. No photos or locations are
// published to any source and no strings from a user prompt reach the APIs.
export function createPlacePhotos({fetcher=fetch,token,timeout=8500}={}){
  return async function fill(cards,{signal,question,catalog,onChange,cloud=true,current=()=>true}){
    if(!photoPolicy(question)||signal.aborted)return;
    const rows=cards.filter(c=>c.open&&/^https:\/\/www\.openstreetmap\.org\/(?:way|node|relation)\/[1-9]\d*$/u.test(c.open.source)&&
      Array.isArray(c.open.point)&&c.open.point.length===2&&c.open.point.every(Number.isFinite)).slice(0,12).map(mediaReference);
    if(!rows.length)return;
    const missing=rows.filter(c=>!c.photo);
    const present=new Map();
    const issues=new Set();
    const stopped=new Set();
    const active=new Set();
    const bound=async work=>{
      try{await readTravelPage(signal,async stop=>{
        active.add(stop);
        const request=async(url,sig=stop,headers)=>{
          if(!current())throw Error('地点请求已结束。');
          const site=new URL(url).hostname;
          if(stopped.has(site))throw Error('照片来源已暂停。');
          try{return await json(fetcher,url,sig,headers)}
          catch(e){if([401,403,429].includes(e.status))stopped.add(site);throw e}
        };
        const show=(row,patch,rank=0)=>{
          if(signal.aborted||stop.aborted||!active.has(stop)||!current())return;
          const index=cards.findIndex(c=>c.open?.source===row.open.source);
          const card=cards[index];
          if(!card)return;
          if(patch.photo){
            if(card.photo&&(!present.has(card.open.source)||present.get(card.open.source)>=rank))return;
            if(cards.some(c=>c!==card&&c.photo?.page===patch.photo.page))return;
            present.set(card.open.source,rank);
          }
          Object.assign(card,patch);
          onChange?.();
        };
        try{await work(request,show,stop)}finally{active.delete(stop)}
      },timeout)}catch(error){if(!signal.aborted)issues.add(placeReadIssue(error)||'unavailable')}
    };
    const work=[];
    if(missing.length){
      const files=missing.filter(c=>fileTitle(c.open.commons));
      if(files.length)work.push(bound((read,show)=>filesFor(files.map(row=>({row,title:row.open.commons})),read,show,3)));
      const linked=missing.filter(c=>entity.test(c.open.entity));
      if(linked.length)work.push(bound((read,show)=>wikidata(linked,read,show)));
      const articles=missing.filter(c=>!c.open.entity&&!fileTitle(c.open.commons)).map(row=>({row,...publicArticle(row)}))
        .filter(item=>!!item.site).slice(0,6);
      for(const site of new Set(articles.map(g=>g.site))){
        const group=articles.filter(g=>g.site===site);
        work.push(bound((read,show)=>linkedArticles(group,read,show)));
      }
      for(const row of missing.filter(c=>!fileTitle(c.open.commons)&&(entity.test(c.open.entity)||tag.test(c.open.commons))).slice(0,3))
        work.push(bound((read,show)=>category(row,read,show)));
      if(cloud&&catalog&&placeSources(question).cloud)work.push(bound(async(_read,show,stop)=>{
        const picks=missing.slice(0,4).map((r,i)=>[i,r.name,r.region,,,,r.local]);
        const found=await lookupStops(catalog,picks,stop,()=>{});
        for(const row of missing){
          const candidates=found.filter(c=>samePlace(row,c));
          const hit=candidates[0];
          if(candidates.length!==1||!hit.photo||cards.filter(c=>samePlace(c,hit)).length!==1)continue;
          show(row,{photo:hit.photo,photoSource:hit.source},4);
        }
      }));
    }
    if(token)for(const row of rows.filter(c=>c.open.street||c.open.storefront||!c.photo||/街景|实景|门面/u.test(question)).slice(0,4)){
      work.push(bound(async(read,show,stop)=>{
        const scene=await streetPhoto(row.open,read,token,stop);
        if(scene)show(row,{scene});
      }));
    }
    await Promise.all(work);
    return {updated:present.size,issues:[...issues]};
  };
}

// Native-only mailbox for a single public read. The renderer cannot supply
// a URL, coordinate, token, row or image ID to start a new network request.
// Reading after expiry, switching projects and reopening never replay a job.
export function createPhotoDelivery(fill){
  const windows=new WeakMap();
  const keyOf=({noteId,requestId})=>JSON.stringify([noteId,requestId]);
  return {
    begin(sender,input,lifetime,current){
      const key=keyOf(input),revision=input.revision;
      const pending=windows.get(sender)??new Map();
      windows.set(sender,pending);
      for(const [other,task] of pending){
        if(task.note===input.noteId||pending.size>=12)task.close();
      }
      return async (cards,options)=>{
        if(lifetime.aborted||options.signal.aborted||!photoPolicy(options.question)||
          !cards.some(c=>c.open)||pending.has(key)||!current())return;
        const copy=structuredClone(cards);
        const stop=new AbortController();
        const signal=AbortSignal.any([stop.signal,lifetime]);
        const close=()=>{
          if(pending.get(key)?.close===close)pending.delete(key);
          clearTimeout(timer);
          sender.removeListener?.('destroyed',close);
          lifetime.removeEventListener('abort',close);
          stop.abort();
        };
        const timer=setTimeout(close,30000).unref();
        sender.once?.('destroyed',close);
        lifetime.addEventListener('abort',close,{once:true});
        const task={note:input.noteId,revision,close,current};
        pending.set(key,task);
        task.ready=fill(copy,{...options,signal,current,onChange:undefined}).then(()=>{
          if(signal.aborted||!current())return [];
          return copy.flatMap((row,i)=>{
            if(!row.open||!row.scene&&(!row.photo||cards[i]?.photo))return [];
            return [{source:row.open.source,name:row.name,region:row.region,
              ...row.photo&&!cards[i]?.photo&&{photo:row.photo,photoSource:row.photoSource},
              ...row.scene&&{scene:row.scene}}];
          });
        }).catch(()=>[]);
      };
    },
    async take(sender,input){
      const pending=windows.get(sender),key=keyOf(input);
      const job=pending?.get(key);
      if(!job||job.taken||job.revision!==input.revision)return [];
      job.taken=true;
      try{
        const patches=await job.ready;
        return pending.get(key)===job&&job.current()?patches:[];
      }finally{job.close()}
    }
  };
}
