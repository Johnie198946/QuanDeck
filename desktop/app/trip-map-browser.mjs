
import {amapBlocked,amapList,amapDetail,readAmapPlans,sameAmapPage} from './trip-amap-web.mjs';

// Public JR West station boards, not train numbers or schedules. Never
// infer a train number from the station ID, platform or timetable URL.
async function verifyWest(task,result) {
  const station=name=>name?.replace(/[站駅]$/u,'').trim();
  const boards={'大阪':{local:'2796011001',airport:'2796076004',express:'2796076002'},'京都':{local:'2784011001'}};
  const rides=[];
  for(const [i,card] of result.cards.entries()){
    const m=card.expanded?.detail.match(/(\d{1,2})月(\d{1,2})日/);
    if(!m)continue;
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts();
    const jp=Object.fromEntries(parts.map(p=>[p.type,p.value]));
    const day=jp.year+String(m[1]).padStart(2,'0')+String(m[2]).padStart(2,'0');
    // A month/day alone cannot identify next year's service.
    if(day!==jp.year+jp.month+jp.day)continue;
    for(const [j,step] of card.expanded.steps.entries()){
      const from=station(step.from?.name),to=station(step.to?.name);
      if(!boards[from]||step.mode!=='rail'||!step.from.time||!step.to?.time)continue;
      const service=step.description.normalize('NFKC');
      const key=/HARUKA|はるか|くろしお|黑潮|黒潮/i.test(service)?'airport':/雷鸟|サンダーバード|Thunderbird/i.test(service)?'express':
        /JR京都[线線]|JR Kyoto/i.test(service)?'local':undefined;
      const board=key&&boards[from][key];
      if(board)rides.push({i,j,day,board,from,to,dep:step.from.time,arr:step.to.time,platform:step.from.platform?.match(/\d+/)?.[0]});
    }
  }
  if(!rides.length)return;
  const rail=await task.newPage();
  const base='https://timetable.jr-odekake.net/station-timetable/';
  await rail.goto(base+rides[0].board+'?date='+rides[0].day,{timeout:9500,waitUntil:'domcontentloaded'});
  const verified=await rail.evaluate(async rides=>{
    if(location.origin!=='https://timetable.jr-odekake.net')return [];
    const cache=new Map();
    function doc(path){
      if(!cache.has(path))cache.set(path,fetch(path,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(5500)})
        .then(r=>r.ok?r.text():'').then(html=>new DOMParser().parseFromString(html,'text/html')).catch(()=>null));
      return cache.get(path);
    }
    const results=[];
    for(let i=0;i<rides.length;i+=3)await Promise.all(rides.slice(i,i+3).map(async ride=>{
      const {board,day,dep,arr,from,to,platform}=ride;
      const table=await doc('/station-timetable/'+board+'?date='+day);
      if(!table?.body.textContent.includes(from+'駅'))return;
      const [hour,min]=dep.split(':').map(Number);
      const row=[...table.querySelectorAll('tr')].find(x=>Number(x.cells[0]?.textContent.trim())===hour);
      const matches=[...row?.querySelectorAll('a[href*="/train-timetable/"]')||[]].filter(a=>
        a.querySelector('.minute')&&Number(a.querySelector('.minute').textContent)===min&&
        (!platform||a.querySelector('.platform_number')?.textContent.trim()===platform));
      if(matches.length!==1)return;
      const link=new URL(matches[0].getAttribute('href'),location.origin);
      if(link.origin!==location.origin||!/^\/train-timetable\/\d+$/.test(link.pathname)||link.search!=='?date='+day)return;
      const trip=await doc(link.pathname+link.search);
      if(!trip)return;
      const rows=[...trip.querySelectorAll('tr')].map(tr=>[...tr.cells].map(c=>c.textContent.replace(/\s/g,'')));
      const number=rows.find(r=>r[0]==='列車番号')?.[1];
      const start=rows.findIndex(r=>r[0]===from&&r[1]?.includes(dep+'発'));
      const end=rows.findIndex((r,i)=>i>start&&r[0]===to&&r[1]?.includes(arr+'着'));
      if(start>=0&&end>start&&/^[0-9]{1,6}[A-Z]{0,3}$/i.test(number||''))
        results.push({i:ride.i,j:ride.j,number,source:link.href});
    }));
    return results;
  },rides);
  for(const {i,j,number,source} of verified){
    const step=result.cards[i]?.expanded?.steps?.[j];
    if(step)Object.assign(step,{number,source});
  }
}

export function amapPanel(){
  const text=document.body.innerText;
  if(/扫码登录|验证后继续|登录后继续|拖动到最右边|验证码拦截|滑动下方滑块|验证失败，点击框体重试/i.test(text))return {partial:true};
  const visible=el=>el.getClientRects().length>0;
  const select=(root,selector)=>[...root?.querySelectorAll(selector)||[]].filter(visible);
  const value=(root,selector)=>select(root,selector)[0]?.innerText?.trim();
  const ignore='[class*="avatar" i],[class*="logo" i],[class*="qrcode" i],[class*="nearby" i],[class*="around" i],[class*="recommend" i],[class*="advert" i]';
  const container='.poi-detail,.poi-detail-panel,[class*="poidetail" i],[class*="placedetail" i],[class*="poipage" i],.poi-info';
  const title='h1,.name,.poi-name,[class*="poiname" i],[class*="placename" i]';
  const panels=select(document,container).filter(el=>!el.closest(ignore));
  const panel=panels.find(el=>value(el,title))||panels.find(el=>value(el,'h2,h3,.title'));
  const name=value(panel,title)||value(panel,'h2,h3,.title');
  const address=value(panel,'[class*="address" i]'),category=value(panel,'[class*="category" i],[class*="poi-type" i],[class*="poitype" i]');
  const description=value(panel,'[class*="desc" i],[class*="intro" i]'),hours=value(panel,'.open-time,.business-hours,[class*="opentime" i],[class*="businesshour" i]');
  const rating=value(panel,'[class*="rating" i],[class*="score" i]')?.match(/\d(?:\.\d)?/)?.[0];
  const images=[];
  if(name)for(const img of select(panel,'img,[style*="background-image"]')){
    if(img.closest(ignore))continue;
    const url=img.dataset.src||img.currentSrc||img.src||img.style.backgroundImage.match(/url\(["']?([^'")]+)["']?\)/)?.[1];
    if(!url||url.length>2048||/^(data|blob):/.test(url)||(img.naturalWidth||img.offsetWidth)<80||(img.naturalHeight||img.offsetHeight)<60)continue;
    const group=img.closest('[class*="comment" i],[class*="review" i],[class*="merchant" i],[class*="business" i]');
    const business=!!group&&/merchant|business/i.test(group.className);
    images.push({url:url.replace(/^http:/,'https:'),business,credit:group&&!business?'用户评价':img.alt?.slice(0,95)});
    if(images.length>=120)break;
  }
  const selector='.route-plan,.bus-plan,.route-list-item,.plan-item,.route-item,.planlist_wrap .plan,.planlist_wrap .plan_item,[class*="routePlanItem"],[class*="planItem"]';
  const cards=select(document,selector).filter(x=>!x.querySelector(selector)&&/\d+\s*(?:分钟|小时)/.test(x.innerText)).slice(0,8).map(x=>{
    const steps=select(x,'.route-step,.bus-step,.plan-step,.line-item,[class*=routeStep]').slice(0,30).map(s=>{
      const service=value(s,'.line-name,.bus-name,.step-name,[class*=lineName]')||s.innerText.split('\n')[0];
      const badge=select(s,'.line-name,.line-color,[class*=lineColor]')[0];
      const mode=/步行/.test(service)?'walking':/地铁|轨道|列车|火车|城际|高铁/.test(service)?'rail':
        /轮渡|渡轮/.test(service)?'ferry':/摩托/.test(service)?'motorcycling':/骑行|自行车/.test(service)?'bicycling':
        /驾车|开车|自驾|打车/.test(service)?'driving':/公交|巴士|路/.test(service)?'bus':'transit';
      return {mode,info:[service],from:{name:value(s,'.start-stop,.departure-stop')},to:{name:value(s,'.end-stop,.arrival-stop')},
        style:{vehicle:service,color:badge&&getComputedStyle(badge).backgroundColor},duration:s.innerText.match(/(?:\d+\s*(?:分钟|小时)\s*)+/)?.[0]};
    });
    const summary=x.innerText.slice(0,1200);
    return {text:summary,expanded:{heading:summary,detail:summary,steps}};
  });
  return {name,address,category,description,hours,rating,images,cards};
}

// Code is constant. The sole user-controlled value is passed as a JSON
// string, never interpreted as a selector, a command, or browser script.
export function mapBrowserScript(name,input) {
  const url=new URL(input.url);
  if(input.provider==='amap'&&input.kind==='place'&&input.place.parentPoi){
    url.pathname='/place/'+input.place.poi;
    url.search='';
  }
  // “我的位置” is a live geolocation instruction on the AMap web UI. Keep
  // the user's source unchanged and query its explicit, fixed start pin.
  if(input.provider==='amap'&&input.kind==='route'&&input.stops[0]?.gcj&&
    /^(?:我的位置|当前位置|我的当前位置)$/.test(url.searchParams.get('fname')))
    url.searchParams.set('fname','分享起点');
  if(input.provider==='amap'&&url.hostname==='uri.amap.com')url.searchParams.set('callnative','0');
  if(input.provider==='google'&&input.kind!=='short')url.searchParams.set('hl','zh-CN');
  const key=JSON.stringify(name);
  return [
    'const task=await createTaskSpace('+key+');',
    'const page=task.page("p1");',
    'const input='+JSON.stringify({url:url.href,provider:input.provider,kind:input.kind,poi:input.place?.poi})+';',
    readVenue,directionList,directionDetail,readDirections,verifyWest,amapPanel,amapBlocked,amapList,amapDetail,readAmapPlans,sameAmapPage,
    String.raw`
    async function run(resume=false){
      if(resume){
        if(!sameAmapPage(input,await page.url()))return {moved:true};
      }else await page.goto(input.url,{timeout:20000,waitUntil:'domcontentloaded'});
      const ready=()=>page.waitForFunction(()=>document.querySelector('[role=main] [data-trip-index],[role=main] [role=feed] a[href*="/maps/place/"],[role=main] [data-item-id=address],[role=main] button[jsaction*="heroHeaderImage"],.poi-detail,.poidetail,.poi-info,.bus-plan,.route-plan')||
        document.querySelector('.planlist_wrap .plan,.planlist_wrap .plan_item,.poi-detail-panel,[class*="poidetail" i] h1,[class*="placedetail" i] h1,.planlist_wrap.noresult,[class*="RoutePlanItem_detailLink"]')||
        /扫码登录|验证后继续|拖动到最右边|验证码拦截|滑动下方滑块|找不到路线|无法计算从|登录后继续|can.t find a way/i.test(document.body?.innerText||''),undefined,{timeout:9200}).catch(()=>{});
      await ready();
      if(resume&&!sameAmapPage(input,await page.url()))return {moved:true};
      const final=await page.url();
      const u=new URL(final);
      if(u.protocol!=='https:'||u.username||u.password||u.port)return {};
      if(input.provider==='amap'){
        if(!/^(?:(?:www|ditu|uri|m)\.)?amap\.com$/.test(u.hostname))return {};
        if(resume&&!sameAmapPage(input,final))return {moved:true};
        const moved=async()=>{const next=await page.url();return next!==final&&!sameAmapPage(input,next)};
        const gated=async()=>amapBlocked(await page.snapshot({scope:'full_page'}))||await page.evaluate(amapBlocked);
        if(await gated()){
          // The sign-in sheet can briefly precede a usable route. Give the
          // original page a chance to settle before switching applications.
          await page.waitForFunction(()=>document.body&&!/扫码登录|请先登录|登录后(?:继续|查看路线)|验证后继续|验证码拦截|拖动到最右边|滑动下方滑块|请完成(?:安全|滑块|人机)验证/.test(document.body.innerText),
            undefined,{timeout:1450}).catch(()=>{});
          if(await moved())return {moved:true};
          if(await gated())return {final,partial:true};
          // A disappearing overlay doesn't imply the directions have
          // rendered yet. Keep the same page and wait for its content.
          await ready();
          if(await moved())return {moved:true};
          if(await gated())return {final,partial:true};
        }
        if(input.kind==='route'||/^\/(?:ssr\/)?dir\/?$/.test(u.pathname)){
          const plans=await readAmapPlans(page,amapList,amapDetail);
          if(plans)return {final,...plans};
        }
        return {final,...await page.evaluate(amapPanel)};
      }
      if(!/^(?:(?:www|maps)\.)?google\.(?:com|co\.jp|co\.uk|com\.hk|com\.tw|com\.sg|com\.au|ca|de|fr|it|es|co\.kr|co\.in|cn)$/.test(u.hostname))return {};
      const isRoute=input.kind==='route'||u.pathname.startsWith('/maps/dir/')||await page.evaluate(()=>!!document.querySelector('[data-trip-index]'));
      if(!isRoute)return {final,...await readVenue(page)};
      const result=await readDirections(page,directionList,directionDetail);
      if(result)await verifyWest(task,result).catch(()=>{});
      return {final,...result};
    }
    let data=await run();
    // Short links are resolved and validated in the host first. Wait for
    // control in the same task, without polling the user's page, creating
    // another login tab or taking control from the user.
    if(input.provider==='amap'&&input.kind!=='short'&&data.partial){
      const until=Date.now()+15*60000;
      for(let i=0;i<3&&data.partial&&Date.now()<until;i++){
        await page.cdp('Page.bringToFront').catch(()=>{});
        await task.handOff();
        try{
          const back=await task.waitForControl({interval:500,timeout:Math.max(1,until-Date.now())});
          if(back===false)throw Error('no control');
        }catch{
          data={abandoned:true};
          break;
        }
        data=await run(true);
        if(!data.moved&&!data.partial){
          if(!sameAmapPage(input,await page.url()))data={moved:true};
          else data.returned=true;
        }
      }
    }
    console.log('QD_MAP_DATA '+JSON.stringify(data));`
  ].map(String).join('\n');
}

// Restrict images to this one place's sheet and photo viewer. Results for
// other businesses often remain mounted under a different main region.
export async function readVenue(page) {
  // The shell, the title and the actual cover arrive independently. A
  // placeholder image (or a previous sheet's cover) isn't a ready venue.
  await page.waitForFunction(()=>[...document.querySelectorAll('[role=main]')].some(m=>
    m.querySelector('[role=feed] a[href*="/maps/place/"]')||
    !m.querySelector('[role=feed]')&&m.querySelector('h1')?.innerText.trim()),undefined,{timeout:2300}).catch(()=>{});
  const feed=await page.evaluate(()=>!!document.querySelector('[role=main] [role=feed] a[href*="/maps/place/"]'));
  if(feed){
    const candidates=new Map();
    for(let i=0;i<4;i++){
      const rows=await page.evaluate(()=>{
        const list=document.querySelector('[role=main] [role=feed]');
        if(!list)return [];
        const items=[...list.querySelectorAll('a[href*="/maps/place/"]')].map(a=>{
          const item=a.closest('[role=article]')||a.parentElement;
          const lines=item.innerText.split('\n').map(s=>s.trim()).filter(Boolean);
          const name=a.ariaLabel||lines[0];
          return {name,url:a.href,image:item.querySelector('img[src*="googleusercontent.com/"]')?.src,
            rating:lines.find(x=>/^[1-5](?:[.,]\d)?$/.test(x))?.replace(',','.'),
            category:lines.find(x=>/^[1-5]\s*星[级級]酒店$|^[1-5]-star hotel$/i.test(x)),
            sponsored:lines.some(x=>/赞助商|廣告|^广告主|^sponsored$/i.test(x))};
        });
        list.scrollTop+=list.clientHeight*.92;
        return items;
      });
      for(const row of rows)if(row.url&&row.name)candidates.set(row.url,row);
      if(candidates.size>=16)break;
      await page.waitForFunction(n=>document.querySelectorAll('[role=feed] a[href*="/maps/place/"]').length>n,rows.length,{timeout:650}).catch(()=>{});
    }
    return {candidates:[...candidates.values()].slice(0,24)};
  }
  const sheet=waitingFor=>{
    const main=[...document.querySelectorAll('[role=main]')].find(m=>m.querySelector('h1')?.innerText.trim()&&!m.querySelector('[role=feed]'));
    if(!main)return;
    const name=main.querySelector('h1').innerText.trim();
    const cover=main.querySelector('button[jsaction*="heroHeaderImage"]')||main.querySelector('button[aria-label*="照片"] img')?.closest('button');
    const image=cover?.querySelector('img');
    const hero=[image?.currentSrc,image?.src,image?.dataset.src,cover?.dataset.imageUrl].find(url=>/^https:\/\/lh\d+\.googleusercontent\.com\//i.test(url));
    if(waitingFor)return name!==waitingFor||!!hero;
    const title=main.querySelector('h1').parentElement.parentElement;
    const rating=title.querySelector('[role=img][aria-label]')?.ariaLabel?.match(/\d+(?:[.,]\d+)?/)?.[0];
    const lines=main.innerText.split('\n').map(x=>x.replace(/[\ue000-\uf8ff]/gu,'').trim()).filter(Boolean);
    const position=lines.indexOf(name);
    const top=position<0?[]:lines.slice(position,position+6);
    const hotel=top.find(x=>/^[1-5]\s*星[级級]酒店$|^[1-5]-star hotel$/i.test(x));
    const rail=lines.findIndex(x=>/^(火车|列車|鉄道|Train)$/iu.test(x));
    const station=rail>=0&&top.some(x=>/[站駅]$/.test(x));
    const category=hotel||(station?'火车站':main.querySelector('button[jsaction*=".category"]')?.innerText);
    const about=lines.findIndex(x=>/^(概况|概況|概要|Overview)$/iu.test(x));
    const summary=about>=0&&lines[about+1]?.length>=18?lines[about+1].replace(/(?:维基百科|Wikipedia)$/iu,'').split(/(?<=[。！？])/,1)[0]:undefined;
    const trainLines=station?lines.slice(rail+1,rail+14).filter(t=>t.length<21&&/(?:线|線)$/.test(t)).slice(0,6):[];
    const transport=trainLines.length?'途经线路包括'+trainLines.join('、')+'。':undefined;
    const address=main.querySelector('[data-item-id="address"]')?.innerText.replace(/[\ue000-\uf8ff]/gu,'').trim()||
      title.innerText.split('\n').map(x=>x.trim()).find(x=>/^(?:日本\s*)?〒\s*\d{3}-\d{4}\s+\S/u.test(x));
    const description=main.querySelector('[data-attrid*="description"],[data-item-id="description"],[jsaction*="description"]')?.innerText;
    const website=main.querySelector('a[data-item-id=authority]')?.href;
    const partial=/仅展示了.*部分信息|limited view|limited version|部分の情報/i.test(main.innerText);
    const carousel=[...main.querySelectorAll('[data-photo-id],button[aria-label*="照片"],[jsaction*="photo"]')];
    const images=[hero,...carousel.flatMap(x=>[x.querySelector('img')?.src,x.dataset.imageUrl])].filter(Boolean).map(url=>({url}));
    // Review photos on the place sheet carry a different credit from
    // the owner's cover. Never include an author's profile picture.
    for(const review of [...main.querySelectorAll('[data-review-id]')].slice(0,40)){
      const credit=review.querySelector('button[data-href*="/contrib/"],[data-reviewer-name],button[jsaction*="reviewer"]')?.innerText?.split('\n')[0];
      for(const item of review.querySelectorAll('button[data-photo-id],button[jsaction*="reviewPhoto"]')){
        const url=item.dataset.imageUrl||item.querySelector('img')?.src||item.style.backgroundImage?.match(/url\(["']?([^"')]+)/)?.[1];
        if(url)images.push({url,credit});
      }
    }
    const hours=main.querySelector('[jsaction*="openhours"][aria-expanded=false]');
    return {name,rating,category,address,description:description||summary,transport,website,partial,images,hasHours:!!hours,
      hasCover:!!hero,missingCover:!!cover&&!hero};
  };
  let result=await page.evaluate(sheet);
  if(!result)return;
  // On a cold load the first click can navigate away to an individual
  // photo before its URL was available. Re-read this same sheet once,
  // keeping the first text if the cover never arrives.
  if(!result.hasCover){
    await page.waitForFunction(sheet,result.name,{timeout:result.missingCover?6000:2300}).catch(()=>{});
    const next=await page.evaluate(sheet);
    if(!next||next.name!==result.name)return result;
    result=next;
  }
  if(result.hasHours){
    await page.evaluate(name=>{
      const main=[...document.querySelectorAll('[role=main]')].find(m=>m.querySelector('h1')?.innerText.trim()===name&&!m.querySelector('[role=feed]'));
      main?.querySelector('[jsaction*="openhours"][aria-expanded=false]')?.click();
    },result.name);
    await page.waitForFunction(()=>document.querySelectorAll('[role=main] tr').length>=7,undefined,{timeout:1800}).catch(()=>{});
  }
  result.hours=await page.evaluate(()=>[...document.querySelectorAll('[role=main] tr')]
    .map(row=>row.innerText.replace(/[\ue000-\uf8ff]/gu,'').replace(/\s+/g,' ').trim())
    .filter(t=>/星期|周[一二三四五六日天]|曜日|day\b/i.test(t)).slice(0,7).join(' · '));
  const hasAbout=await page.evaluate(()=>{
    const tab=[...document.querySelectorAll('[role=main] [role=tab]')].find(x=>/^(简介|关于|About|概要)$/i.test(x.innerText.trim()));
    if(tab){tab.click();return true}
    return false;
  });
  if(hasAbout){
    await page.waitForFunction(()=>!!document.querySelector('[role=main] [role=tab][aria-selected=true][aria-label^=关于], [role=main] [role=region] span[aria-label]'),undefined,{timeout:1700}).catch(()=>{});
    result.features=await page.evaluate(()=>{
      const tab=[...document.querySelectorAll('[role=main] [role=tab][aria-selected=true]')].find(x=>/^(简介|关于|About|概要)$/i.test(x.innerText.trim()));
      const group=tab&&[...document.querySelectorAll('[role=main] [role=region]')].find(x=>x.ariaLabel===tab.ariaLabel);
      const features=[...group?.querySelectorAll('span[aria-label]')||[]].map(x=>x.ariaLabel).filter(Boolean).slice(0,12);
      const home=[...document.querySelectorAll('[role=main] [role=tab]')].find(x=>/^(概览|概览信息|Overview|概要|全体)$/i.test(x.innerText.trim())&&x!==tab);
      home?.click();
      return features;
    });
    await page.waitForFunction(()=>!!document.querySelector('[role=main] button[jsaction*="heroHeaderImage"] img'),undefined,{timeout:2200}).catch(()=>{});
  }
  const opened=await page.evaluate(({name,openCover})=>{
    const main=[...document.querySelectorAll('[role=main]')].find(m=>m.querySelector('h1')?.innerText.trim()===name&&!m.querySelector('[role=feed]'));
    const tab=[...main?.querySelectorAll('button')||[]].find(x=>/^(照片|相片|Photos|写真|所有照片|全部照片|更多照片|See all photos|すべての写真)$/i.test(x.innerText.trim()));
    // A limited area sheet's single photo can open a different attraction.
    // Only follow an explicit gallery on these sheets.
    const button=tab||openCover&&main?.querySelector('button[jsaction*="heroHeaderImage"]');
    if(button){button.click();return true}
    return false;
  },{name:result.name,openCover:!result.partial&&result.hasCover});
  if(!opened)return result;
  await page.waitForFunction(()=>document.querySelector('[data-photo-id],[data-image-url],[role=navigation] [data-attribution-url]')||
    document.querySelectorAll('[role=main] [style*="googleusercontent"]').length>3,undefined,{timeout:3500}).catch(()=>{});
  const seen=new Set();
  let idle=0;
  for(let i=0;i<18&&seen.size<60;i++){
    const next=await page.evaluate(()=>{
      const photo=document.querySelector('[role=navigation] [data-attribution-url]');
      const first=photo?.closest('h1')?.innerText.trim();
      const hero=document.querySelector('[role=main] button[jsaction*="heroHeaderImage"] img')?.src;
      const rows=[...document.querySelectorAll('[data-photo-id],[data-image-url],[role=main] [style*="googleusercontent"]')];
      const items=rows.flatMap(x=>{
        if(x.closest('[role=feed],[role=article]')||!x.getBoundingClientRect().width)return [];
        const image=x.matches('img')?x:x.querySelector('img');
        const url=x.dataset.imageUrl||image?.src||(x.style.backgroundImage||'').match(/url\(["']?([^"')]+)/)?.[1];
        if(!url)return [];
        const label=x.getAttribute('aria-label')||image?.alt||'';
        const credit=label.match(/(?:由|拍摄者[：:]?|photo by |uploaded by )\s*(.{1,62}?)(?:上传|拍摄|发布|$)/i)?.[1];
        return [{url,credit,business:/商家|所有者|owner|オーナー/i.test(label)}];
      });
      let scroller=rows.find(x=>x.getBoundingClientRect().width)?.parentElement;
      while(scroller&&scroller!==document.body&&scroller.scrollHeight<=scroller.clientHeight+8)scroller=scroller.parentElement;
      if(scroller&&scroller!==document.body){
        scroller.scrollTop=scroller.scrollHeight;
        return {items,first,hero,height:scroller.scrollHeight};
      }
      return {items,first,hero};
    });
    if(next.hero)result.images.unshift({url:next.hero,credit:next.first});
    const old=seen.size;
    for(const item of next.items){
      const id=item.url.split('=')[0];
      if(!seen.has(id)){seen.add(id);result.images.push(item)}
    }
    idle=old===seen.size?idle+1:0;
    if(!next.height||idle>=2||seen.size>=60)break;
    await page.waitForFunction(h=>[...document.querySelectorAll('[role=main] div')].some(x=>x.scrollTop>0&&x.scrollHeight>h),
      next.height,{timeout:850}).catch(()=>{});
  }
  return result;
}

function directionList(){
  const main=document.querySelector('[role=main]');
  if(!main)return;
  const cards=[],indexes=new Set();
  for(const card of main.querySelectorAll('[data-trip-index]')){
    const index=card.dataset.tripIndex;
    if(!/^\d{1,2}$/.test(index)||indexes.has(index))continue;
    indexes.add(index);
    cards.push({index,text:card.innerText.slice(0,800),title:card.querySelector('h1')?.innerText,
      mode:card.querySelector('[role=img]')?.ariaLabel});
  }
  const h=[...main.querySelectorAll('h2')].find(x=>/探索|Explore|周[边辺圍]|around/i.test(x.innerText));
  const area=h?.parentElement.nextElementSibling;
  const nearby=[...area?.querySelectorAll('button[data-carousel-index],a[href*="/maps/place/"]')||[]].map(button=>({
    name:button.ariaLabel?.split(/[·•]/)[0]||button.parentElement.innerText.split('\n')[0],
    rating:button.parentElement.querySelector('[role=img]')?.ariaLabel?.match(/\d+(?:[.,]\d+)?/)?.[0],
    image:button.querySelector('img')?.src,url:button.href,
  }));
  const inputs=[...document.querySelectorAll('input[aria-label]')].filter(x=>/出发地|目的地|Starting point|Destination|出発地/i.test(x.ariaLabel)).map(x=>x.value);
  return {cards:cards.slice(0,8),nearby:nearby.slice(0,16),heading:h?.innerText,inputs};
}

// The badges may say "A or B". Always prefer the opened itinerary for
// the actual service, its timetable, platforms and journey-specific fare.
function directionDetail(){
  const main=document.querySelector('[role=main]');
  if(!main)return;
  const clean=t=>t?.normalize('NFKC').replace(/[\ue000-\uf8ff]/gu,'').replace(/\s+/g,' ').trim()||'';
  const clock=s=>s?.match(/(?:^|\D)((?:[01]?\d|2[0-3]):[0-5]\d)/)?.[1];
  const detail=main.innerText.slice(0,9500);
  const heading=main.querySelector('h1')?.innerText;
  const groups=[...main.querySelectorAll('[data-group-id^="transit_group_"]')].slice(0,30);
  const steps=groups.map(row=>{
    const part=row.querySelector('[data-groupid]');
    const endpoints=[...row.querySelectorAll('h2')].filter(x=>!x.closest('[data-groupid]')&&x.innerText.trim());
    const station=x=>{
      if(!x)return;
      const block=x.parentElement.parentElement;
      const platform=clean(block.innerText).match(/(?:\d+[-\w]*\s*(?:站台|站臺|番線|号站台)|(?:Platform|站台)\s*[\d\w-]+)/i)?.[0];
      return {name:clean(x.innerText),time:clock(block.innerText),platform};
    };
    const icons=[...part?.querySelectorAll('img[alt]')||[]].filter(x=>x.alt&&x.getBoundingClientRect().width);
    const spans=[...part?.querySelectorAll('span')||[]].filter(x=>!x.querySelector('span')&&x.getBoundingClientRect().width);
    const info=[];
    for(const s of spans){
      const value=clean(s.innerText);
      if(!value||/站点 ID|Stop ID|分钟|minutes?/i.test(value))break;
      if(!info.includes(value))info.push(value);
      if(info.length===5)break;
    }
    const lines=part?.innerText.split('\n').map(clean).filter(Boolean)||[];
    const description=lines[0]||'';
    const vehicle=icons[0]?.alt||'';
    const mode=/步行|walk|徒歩/i.test(vehicle||description)?'walking':/公共汽车|公车|巴士|公交|bus|バス/i.test(vehicle)?'bus':
      /渡轮|渡輪|ferry|フェリー/i.test(vehicle)?'ferry':/火车|火車|列车|新干线|新幹線|高铁|高鐵|shinkansen|地铁|地鐵|轨道|轻轨|电车|電車|train|rail|tram|metro|subway|鉄/i.test(vehicle)?'rail':
      /自行车|骑行|bike|bicycl/i.test(vehicle)?'bicycling':/汽车|驾车|driv|car/i.test(vehicle)?'driving':'transit';
    const stripe=[...row.querySelectorAll('div[style]')].find(x=>x.style.borderColor&&x.getBoundingClientRect().width);
    const chip=spans.find(x=>x.style.backgroundColor&&x.style.color);
    const style={vehicle,icon:icons[0]?.src,color:stripe?.style.borderColor||chip?.style.backgroundColor};
    const stops=[];
    for(const h of part?.querySelectorAll('h2')||[]){
      const name=clean(h.textContent),time=clock(h.parentElement.textContent);
      if(name&&time&&!stops.some(s=>s.name===name&&s.time===time))stops.push({name,time});
    }
    return {mode,style,from:station(endpoints[0]),to:station(endpoints[1]),info,description,
      duration:lines.find(x=>/\d\s*(?:分钟|分|小时|mins?|hours?)/i.test(x)),
      count:lines.find(x=>/\d+\s*(?:站|stops?|駅)\s*[)）]/i.test(x)),stops};
  });
  return {heading,detail,steps};
}

async function readDirections(page,list,detail){
  const result=await page.evaluate(list);
  if(!result?.cards?.length)return;
  const started=Date.now();
  for(const card of result.cards){
    if(Date.now()-started>26500)break;
    try{
      const selector='[data-trip-index="'+card.index+'"]';
      await page.snapshot({scope:'full_page'});
      const ready=await page.evaluate(({selector,title})=>{
        const node=document.querySelector(selector);
        if(!node||node.querySelector('h1')?.innerText!==title)return false;
        if(!node.querySelector('button'))(node.querySelector('[role=button],[role=link]')||node).click();
        return true;
      },{selector,title:card.title});
      if(!ready)continue;
      await page.waitForFunction(s=>!!document.querySelector(s+' button'),selector,{timeout:2300}).catch(()=>{});
      card.selected=await page.evaluate(s=>document.querySelector(s)?.innerText,selector);
      if(!/分钟|小时|mins?|hours?|分/i.test(card.selected||''))continue;
      const open=await page.evaluate(s=>{
        const b=[...document.querySelectorAll(s+' button')].find(x=>/详细信息|详情|details|詳細/i.test(x.innerText));
        if(b)b.click();
        return !!b;
      },selector);
      if(!open)continue;
      await page.waitForFunction(()=>!document.querySelector('[data-trip-index]')&&document.querySelector('[role=main] h1')&&
        document.querySelector('[role=main] button[aria-label="返回"],[role=main] button[aria-label="Back"],[role=main] button[aria-label="戻る"]'),undefined,{timeout:3800});
      card.expanded=await page.evaluate(detail);
    }catch{/* Preserve a priced summary if the detailed sheet did not open. */}
    finally{
      const back=await page.evaluate(()=>{
        if(document.querySelector('[data-trip-index]'))return false;
        const b=[...document.querySelectorAll('[role=main] button[aria-label]')].find(x=>/^(返回|Back|戻る)$/i.test(x.ariaLabel));
        if(b)b.click();
        return !!b;
      });
      if(back)await page.waitForFunction(()=>!!document.querySelector('[data-trip-index]'),undefined,{timeout:3800}).catch(()=>{});
    }
  }
  if(!result.nearby.length){
    await page.waitForFunction(()=>!!document.querySelector('[role=main] button[data-carousel-index]'),undefined,{timeout:2500}).catch(()=>{});
    const after=await page.evaluate(list);
    if(after?.nearby.length){result.nearby=after.nearby;result.heading=after.heading}
  }
  return result;
}
