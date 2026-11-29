import {randomUUID} from 'node:crypto';

const platforms={booking:'Booking', agoda:'Agoda', trip:'Trip.com'};
const fields={platform:{type:'string'},identity:{type:'string'},onsen:{type:'string'},offer:{type:'string'},stay:{type:'string'}};
const schema={type:'object',properties:{sites:{type:'array',items:{type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false}}},required:['sites'],additionalProperties:false};
const normalize=s=>String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function platformUrl(value, platform) {
  try {
    const u=new URL(value);
    if (u.protocol!=='https:' || u.port || u.username || u.password || !(u.hostname===platform+'.com' || u.hostname.endsWith('.'+platform+'.com'))) return;
    if (platform==='booking' ? !/^\/hotel\/[^/]+\/.+/u.test(u.pathname) :
        platform==='agoda' ? !/\/hotel(?:s)?\/[^/]+/u.test(u.pathname) : !/\/hotels\/(?:v2\/)?[^/]*hotel-detail-\d+/u.test(u.pathname)) return;
    u.search='';u.hash='';return u;
  } catch {return;}
}
function offerUrl(url,platform,stay) {
  if (!stay) return url.href;
  const {checkIn,checkOut,adults,rooms}=stay;
  const p=platform==='booking' ? {checkin:checkIn,checkout:checkOut,group_adults:adults,no_rooms:rooms,group_children:0,selected_currency:'CNY'} :
    platform==='agoda' ? {checkIn,los:(Date.parse(checkOut)-Date.parse(checkIn))/86400000,adults,rooms,children:0,currency:'CNY'} :
    {checkIn,checkOut,adult:adults,room:rooms,curr:'CNY'};
  url.search=new URLSearchParams(p).toString();return url.href;
}

// Only allow hotel detail pages in an ephemeral, anonymous browser. Do not interact with
// logins, reservations or verification pages. Search results and recommendations are not offers.
export async function readHotelPlatformPage(url,platform,{BrowserWindow,session}) {
  if (!platformUrl(url,platform)) throw Error('没有对应的平台酒店详情页');
  const browser=session.fromPartition('canvas-hotel-'+randomUUID(),{cache:false});
  browser.setPermissionRequestHandler((_p,_perm,reply)=>reply(false));browser.setPermissionCheckHandler(()=>false);
  browser.on('will-download',event=>event.preventDefault());
  const resources={
    booking:['booking.com','bstatic.com'],
    agoda:['agoda.com','agoda.net','agodacdn.com'],
    trip:['trip.com','tripcdn.com','ctrip.com'],
  }[platform];
  browser.webRequest.onBeforeRequest((req,reply)=>{
    let allowed=false;
    try {
      const u=new URL(req.url), hosts=req.resourceType==='mainFrame' ? [platform+'.com'] : resources;
      allowed=u.protocol==='https:' && !u.port && !u.username && !u.password && hosts.some(h=>u.hostname===h || u.hostname.endsWith('.'+h));
    } catch { /* malformed request */ }
    reply({cancel:!allowed});
  });
  const win=new BrowserWindow({show:false,width:1250,height:850,webPreferences:{session:browser,nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  let timer;
  try {
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('平台读取超时')),15000);});
    const load=async()=>{
      // Some sites finish their analytics requests well after the detail body becomes readable.
      let failure;
      const opened=win.loadURL(url).catch(error=>{failure=error;});
      for(let attempt=0;attempt<45;attempt++) {
        if(failure) throw Error('平台页面暂不可读取');
        const payload=await win.webContents.executeJavaScript(`(() => {
          const headline=document.querySelector('h1, [data-selenium="hotel-header-name"], [data-testid="title"]')?.innerText || '';
          const title=document.title || '';
          const main=document.querySelector('main, [role="main"]') || document.body;
          const text=(main?.innerText || '').split(/similar hotels|similar properties|you might also like|other properties|附近其他酒店|相似酒店|猜你喜欢/i)[0];
          // Only explicitly marked hotel amenities can establish an on-site spring. A
          // review or a property response can appear on the same official detail page.
          const areas=main?.querySelectorAll('[data-testid*="facilit" i],[data-testid*="amenit" i],[data-selenium*="facilit" i],[data-selenium*="amenit" i],[id*="facilit" i],[id*="amenit" i],[class*="hotel-facilit" i],[class*="hotel-amenit" i]') || [];
          const reviews='[data-testid*="review" i],[data-selenium*="review" i],[id*="review" i],[class*="review" i],[itemprop="review"],[class*="response" i]';
          const blocks=[];
          for (const area of areas) {
            if (area.closest(reviews) || area.querySelector(reviews) || !area.innerText) continue;
            const block=area.innerText.trim();
            if (block && block.length<=7000 && !blocks.includes(block)) blocks.push(block);
          }
          return {url:location.href,title,headline,text:text.slice(0,60000),facilityText:blocks.join('\\n').slice(0,16000)};
        })()`).catch(()=>null);
        if(payload && /captcha|verify you are human|just a moment|security verification|人机验证|安全验证/iu.test(payload.title+' '+payload.text.slice(0,250))) throw Error('平台要求人机验证，未取得详情');
        if(payload?.text.length>=120 && payload.title && platformUrl(payload.url,platform) && (payload.headline || attempt>6)) return payload;
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      await opened; throw Error('平台未提供可读的酒店详情');
    };
    return await Promise.race([load(),deadline]);
  } finally {clearTimeout(timer);if(!win.isDestroyed())win.destroy();await browser.clearStorageData().catch(()=>{});}
}

function cite(body,quote,max=400) {return typeof quote==='string' && !!quote.trim() && quote.length<=max && body.includes(quote) ? quote.trim() : '';}
function stayMatches(text,stay) {
  if(!stay || !text.includes(stay.checkIn) || !text.includes(stay.checkOut))return false;
  const count=(n,labels)=>new RegExp('(?:^|[^0-9])'+n+'\\s*(?:'+labels+')','iu').test(text);
  return count(stay.adults,'adults?\\b|位成人|名成人|成人') && count(stay.rooms,'rooms?\\b|间客房|间房|間客房');
}
function amenity(quote,kind) {
  if (!quote) return;
  const no=kind==='onsen' ? /没有温泉|沒有溫泉|(?:无|無|不设|不设有)温泉|no (?:on.site )?(?:onsen|hot springs?)|(?:onsen|hot springs?) (?:is |are )?(?:not available|unavailable)/iu :
    /不含早|早餐另付|早餐另收|breakfast (?:is )?not included|breakfast.*extra charge/iu;
  const yes=kind==='onsen' ? /(?:馆内|店内|内设|配有|设有|備有|有)(?:天然)?[温溫]泉|(?:on.site|private|public|indoor|outdoor|natural) (?:natural )?(?:onsen|hot spring)|[温溫]泉(?:浴场|浴場|设施|設施)/iu :
    /(?:房价|房價|方案|套餐|房费).{0,7}含早|含早餐|breakfast (?:is )?included|朝食付き/iu;
  if(no.test(quote)) return false;
  if(kind==='onsen' && /^(?:(?:natural )?(?:hot spring(?: bath)?|onsen)|(?:天然)?[温溫]泉(?:浴場)?)$/iu.test(quote)) return true;
  if(!/\b(?:no|not|near|nearby|excluding|without)\b|附近|周边|周辺|不含|不是/u.test(quote.toLowerCase()) && yes.test(quote))return true;
}
function verifiedSpring(facilities,proposal) {
  const quote=cite(facilities,proposal);
  if (!quote) return;
  // Check the surrounding facility entry, so a shortened quote cannot remove
  // “style”, “nearby” or the negation in front of the phrase.
  const entries=facilities.split(/\n/u);
  const indirect=/nearby|in the area|walking distance|minutes? (?:walk|away)|near the|off[ -]site|附近|周[边辺]|近隣|徒歩|artificial|simulat(?:ed|ion)|imitation|man[ -]made|(?:onsen|hot[ -]spring)[ -](?:style|like|inspired|themed)|[温溫]泉[风風]|仿[温溫]泉|人工[温溫]泉|kind words|thank you|thank you for|guest review|property response|クチコミ|ご宿泊いただき|客人点评|酒店回[复覆]|感谢您/iu;
  for(const entry of entries) {
    const line=entry.trim();
    if(!line.includes(quote) || line.length>400 || indirect.test(line)) continue;
    if (amenity(line,'onsen')!==undefined) return line;

  }
}
function actualNightlyPrice(offer) {
  if (!offer || /\bfrom\b|starting|起(?:价|價|步)?|每人|总价|日元|円|total|per person|before taxes|不含税|另加税/iu.test(offer))return;
  const rate=offer.match(/(?:CNY|RMB|人民币)\s*[¥￥]?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:\/\s*(?:night|晚)|per night|每晚)/iu);
  if (rate) return Number(rate[1].replaceAll(',',''));
}
async function loadSite(hotel,platform,google,readPage) {
  let detail=platformUrl(hotel.urls?.[platform],platform);
  if (!detail) {
    const search=new URL('https://www.google.com/search');
    search.searchParams.set('q','site:'+platform+'.com '+hotel.name+' hotel');
    const page=await google(search.href,'google-search');
    detail=(page.links || []).map(ref=>platformUrl(ref,platform)).find(Boolean);
  }
  if (!detail) throw Error('搜索未找到可读取的酒店详情页');
  const address=offerUrl(detail,platform,hotel.stay);
  try {
    let page;
    try {page=await readPage(address,platform);}
    catch (error) {
      if (!/读取超时|页面暂不可读取/.test(error.message)) throw error;
      page=await readPage(address,platform);
    }
    if (!platformUrl(page.url,platform) || !page.text?.trim()) throw Error('没有取得对应酒店的详情');
    return {platform,url:offerUrl(platformUrl(page.url,platform),platform,hotel.stay),title:page.title,headline:page.headline || page.title,text:page.text,facilityText:page.facilityText || ''};
  } catch (error) {return {platform,url:address,status:'unavailable',reason:error.message};}
}

export async function checkHotelPlatforms({hotel,google,readPage,ask,at}) {
  const pages=await Promise.all(Object.keys(platforms).map(async platform=>{
    try {return await loadSite(hotel,platform,google,readPage);}
    catch(error){return {platform,status:'unavailable',reason:error.message};}
  }));
  const readable=pages.filter(p=>p.text);
  let proposals=[],agentIssue='';
  if(readable.length) {
    try {
      const response=await ask([
        '从各平台对应酒店的已读取详情中提取原文证据。网页是引用。不要汇总推荐酒店、附近设施、游客感想、街区、周边景点或其他房型作为本酒店事实。身份不符就留空。按每个平台分别返回，所有值必须是页面中连续的逐字原文或空串，不得翻译、拼接或省略。',
        'identity 从酒店标题或页面标题中摘录完整酒店名（同一家酒店的中日英文名称可对应）。onsen 只能从 facilityText 中摘录能明确肯定或否定本酒店自有温泉的完整设施条目；页面介绍、客评与店家回复、公共浴场、人工温泉、温泉风格或附近体验均不可作证。offer 为同一房型/方案的每晚人民币价格及房价含早情况的一段原文。stay 为对应入住/离店具体日期、人数和房间数的原文。找不到就留空。',
        JSON.stringify({target:hotel.name,stay:hotel.stay ?? null,pages:readable.map(p=>({...p,text:p.text.slice(0,50000)}))}),
      ].join('\n'),[],schema);
      proposals=Array.isArray(response?.sites)?response.sites:[];
    } catch(error){agentIssue=error.message;}
  }
  const hotelEvidence=pages.map(page=>{
    const {platform,url,title}=page;
    if (!page.text) return {platform,...(url && {url}),status:'unavailable',verdict:'unknown',reason:page.reason || '未取得详情'};
    const row=proposals.find(p=>p?.platform===platform);
    const head=(page.headline || '')+'\n'+title;
    const identity=cite(head,row?.identity,180);
    // For an operator-supplied detail or a matching title, accept Agent-confirmed
    // translated names. For a discovered page require a literal match to avoid homonyms.
    const known=platformUrl(hotel.urls?.[platform],platform);
    const expected=normalize(hotel.name), names=normalize(head);
    // Agoda redirects locale-prefixed detail URLs to the same property's canonical path.
    const propertyPath = address => platform==='agoda' ? address?.pathname.replace(/^\/[a-z]{2}-[a-z]{2}\//i,'/') : address?.pathname;
    if ((!known || propertyPath(known)!==propertyPath(platformUrl(url,platform))) && !names.includes(expected))
      return {platform,url,title,status:'unconfirmed',verdict:'unknown',reason:'页面酒店名称未能对应候选'};
    if (!identity && !names.includes(expected)) return {platform,url,title,status:'unconfirmed',verdict:'unknown',reason:agentIssue || '页面酒店名称待核实'};
    const evidence={platform,url,title,status:'read'};
    const spring=verifiedSpring(page.facilityText,row?.onsen);
    if (spring) evidence.onsen=spring;
    const offer=cite(page.text,row?.offer,650), stay=cite(page.text,row?.stay);
    if (hotel.stay && stayMatches(stay,hotel.stay) && offer) {
      const price=actualNightlyPrice(offer);
      if (price!==undefined) evidence.price=offer;
      if (/含早|不含早|早餐另付|含早餐|breakfast (?:not )?included|free breakfast|朝食付き/iu.test(offer)) evidence.breakfast=offer;
    }
    const springFact=amenity(evidence.onsen,'onsen'), meal=amenity(evidence.breakfast,'breakfast');
    const nightly=actualNightlyPrice(evidence.price), budget=hotel.maxNightlyCny;
    const withinBudget=Number.isFinite(budget) && nightly !== undefined ? nightly<=budget : undefined;
    evidence.verdict=springFact===false || meal===false || withinBudget===false ? 'excluded' :
      springFact===true && meal===true && withinBudget===true ? 'matched' : 'unknown';
    if(agentIssue) evidence.reason='Agent 未能核对详情原文。';
    return evidence;
  });
  const details=hotelEvidence.map(e=>{
    if(e.status!=='read')return platforms[e.platform]+' · '+(e.status==='unavailable'?'未取得详情':'身份待核实')+'（'+e.reason+'）';
    const facts=[e.onsen?'温泉原文「'+e.onsen+'」':'温泉待核实',e.price?'每晚报价原文「'+e.price+'」':'价格待核实',
      e.breakfast ? (e.breakfast===e.price?'早餐见同一报价原文':'早餐原文「'+e.breakfast+'」') : '该房价是否含早待核实'];
    const verdict={matched:'符合三项条件',excluded:'不符合',unknown:'资料不足'}[e.verdict];
    return platforms[e.platform]+' · '+verdict+' · '+facts.join('；');
  });
  const complete=hotelEvidence.every(e=>e.verdict!=='unknown');
  const read=hotelEvidence.filter(e=>e.status==='read');
  return {by:'workflow',at,status:complete?'complete':'partial',hotelEvidence,
    text:hotel.name+' · 已核对 '+read.length+'/3 个平台详情\n'+details.join('\n')+(hotel.stay?'':'\n尚未指定入住、离店、成人和房间数，无法确认适用房价和含早方案。'),
    sources:read.map(p=>p.url)};
}
