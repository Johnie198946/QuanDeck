// These functions are serialized into the task's Ego Lite space. Read only
// the rendered route list, the selected detail and public nearby controls.
export function amapList(){
  const visible=node=>node.getClientRects().length;
  // The visible plan card supplies the same points AMap draws on its
  // canvas. Read only this row's public route geometry. No stores, network
  // replay, account state or map credentials. Fall back to its text alone
  // if the site changes renderer or the fields no longer match.
  function geometry(row){
    const binding=Object.getOwnPropertyNames(row).find(k=>k.startsWith('__reactFiber$'));
    const plan=binding&&row[binding]?.return?.memoizedProps?.planItem;
    if(!plan)return;
    const slim=points=>{
      if(!Array.isArray(points)||points.length>30000)return [];
      const stride=Math.ceil(points.length/490)||1;
      return points.filter((p,i)=>i%stride===0||i===points.length-1).flatMap(pair=>{
        if(!Array.isArray(pair)||pair.length!==2)return [];
        const [x,y]=pair.map(Number);
        return x>70&&x<140&&y>0&&y<56?[[x,y]]:[];
      });
    };
    if(Array.isArray(plan.segmentlist)){
      return {parts:plan.segmentlist.slice(0,30).map(s=>({mode:s.type==='walk'||s.type==='transfer'?'walking':
        s.type==='subway'||s.type==='railway'?'rail':s.type==='bus'?'bus':undefined,points:slim(s.path)}))};
    }
    if(Array.isArray(plan.roads)){
      const steps=plan.roads.slice(0,140).flatMap(r=>Array.isArray(r.steps)?r.steps:[]).slice(0,300);
      const points=steps.flatMap(s=>typeof s.polyline==='string'?s.polyline.split(';',2000).map(pair=>pair.split(',')):[]);
      return {drive:slim(points),instructions:steps.map(s=>typeof s.instruction==='string'?s.instruction.slice(0,130):'').filter(Boolean).slice(0,100)};
    }
  }
  const rows=[...document.querySelectorAll('[class*="BusRoutePlanItem_busRoutePlanItem"],[class*="CarOrWalkRoutePlanItem_routePlanItem"]')].filter(visible);
  const cards=rows.slice(0,8).map(row=>{
    const pick=key=>row.querySelector('[class*="'+key+'"]')?.innerText?.trim();
    const lines=[...row.querySelectorAll('[class*="BusRoutePlanItem_busLineTag"]')].map(el=>{
      const vehicle=el.className.includes('_subway')?'地铁':'公交';
      return {mode:vehicle==='地铁'?'rail':'bus',info:[el.innerText],style:{vehicle,
        color:vehicle==='地铁'?getComputedStyle(el).backgroundColor:getComputedStyle(el).color}};
    });
    let shape;
    try{shape=geometry(row)}catch{/* A readable summary is still useful. */}
    return {text:row.innerText.slice(0,1300),web:true,lines,shape,via:pick('RoutePlanItem_roadRow'),tag:pick('RoutePlanItem_tag'),
      length:pick('RoutePlanItem_infoRow'),walking:pick('BusRoutePlanItem_walkDistance')};
  });
  const heading=document.querySelector('[class*="ExploreDestinationCard_title"]')?.innerText;
  const themes=[...document.querySelectorAll('[class*="ExploreDestinationCard_categoryButton"]')].filter(visible).map(el=>el.innerText.trim());
  return {cards,heading,themes};
}

export function amapDetail(){
  const bus=document.querySelector('[class*="BusRouteDetail_main"]');
  const car=document.querySelector('[class*="CarRouteDetail_main"],[class*="WalkRouteDetail_main"]');
  if(!bus&&!car)return;
  const root=bus||car;
  const value=(el,prefix)=>el?.querySelector('[class*="'+prefix+'"]')?.innerText?.trim();
  const destination=value(root,'RouteDetailStartPoint_endPoint')?.split('\n').at(-1);
  if(car){
    const instructions=[...car.querySelectorAll('[class*="RouteSegment_roadInfo"]')].slice(0,90)
      .map(el=>el.innerText.replace(/\s+/g,' ').trim()).filter(Boolean);
    return {destination,instructions};
  }
  const steps=[];
  for(const el of bus.querySelector('[class*="BusRouteDetail_segments"]')?.children||[]){
    if(el.className.includes('WalkSegment')){
      const raw=el.innerText;
      const img=el.querySelector('img[alt*="步行"],[class*="walkIcon"]');
      steps.push({mode:'walking',info:[/换乘|同站/.test(raw)?raw.replace(/\s+/g,' ').trim().slice(0,50):'步行'],distance:raw.match(/[\d.]+\s*(?:公里|千米|米)/)?.[0],
        duration:raw.match(/(?:\d+\s*(?:分钟|小时)\s*)+/)?.[0],style:{vehicle:'步行',icon:img?.src}});
      continue;
    }
    const line=el.querySelector('[class*="BusDetailBusSegment_lineBadge"]');
    if(!line)continue;
    const image=el.querySelector('[class*="BusDetailVerticalLinePattern_icon"]');
    const stations=[...el.querySelectorAll('[class*="BusDetailBusSegment_stationName"]')].map(x=>x.innerText.replace(/\s+/g,' ').trim());
    const stops=[...el.querySelectorAll('[class*="BusDetailBusSegment_passStationName"]')].slice(0,120).map(x=>({name:x.innerText}));
    const header=value(el,'BusDetailBusSegment_passStationsHeader')||'';
    const info=(value(el,'BusDetailBusSegment_busCard')||line.innerText).split('\n').map(s=>s.trim()).filter(Boolean);
    const meta=(value(el,'BusDetailBusSegment_metaRow')||'').replace(/\s+/g,' ');
    const vehicle=image?.alt||line.innerText;
    const mode=/地铁|轨道|火车|列车|铁路|号线/.test(vehicle+line.innerText)?'rail':/轮渡/.test(vehicle)?'ferry':'bus';
    const rgb=el.querySelector('[class*="BusDetailVerticalLinePattern_line__"]')?.style.backgroundColor||line.style.backgroundColor;
    steps.push({mode,info,style:{vehicle,color:rgb,icon:image?.src},count:header.match(/\d+\s*站/)?.[0],
      from:{name:stations[0]},to:{name:stations[1]},stops,first:meta.match(/首\s*(\d{1,2}:\d{2})/)?.[1],
      last:meta.match(/末\s*(\d{1,2}:\d{2})/)?.[1],interval:meta.match(/(?:首站发车)?约?\s*\d+(?:[-–]\d+)?分钟[\/一]趟/)?.[0],
      duration:header.match(/(?:\d+\s*(?:分钟|小时)\s*)+/)?.[0]});
  }
  return {steps,destination};
}

export async function readAmapPlans(page,list,detail){
  const out=await page.evaluate(list);
  if(!out.cards.length)return;
  const start=Date.now();
  // Details replace the list. Re-select by identity after returning and
  // bind only a detail inside the selected row. Never click save or share.
  for(const [index,card] of out.cards.entries()){
    if(Date.now()-start>20700)break;
    try{
      await page.snapshot({scope:'full_page'});
      const key=card.text.replace(/\s*详情\s*$/,'').trim();
      const clicked=await page.evaluate(({key,index})=>{
        const rows=[...document.querySelectorAll('[class*="BusRoutePlanItem_busRoutePlanItem"],[class*="CarOrWalkRoutePlanItem_routePlanItem"]')].filter(x=>x.getClientRects().length);
        const row=rows[index];
        if(!row||row.innerText.replace(/\s*详情\s*$/,'').trim()!==key)return false;
        if(!row.querySelector('[class*="RoutePlanItem_detailLink"]'))row.click();
        return true;
      },{key,index});
      if(!clicked)continue;
      await page.waitForFunction(key=>{
        const button=document.querySelector('[class*="RoutePlanItem_detailLink"]');
        return button?.parentElement?.innerText.replace(/\s*详情\s*$/,'').trim()===key;
      },key,{timeout:1600});
      await page.snapshot({scope:'full_page'});
      await page.click('[class*="RoutePlanItem_detailLink"]',{timeout:1800});
      await page.waitForFunction(()=>document.querySelector('[class*="RouteDetailHeader_backButton"]'),undefined,{timeout:2400});
      const data=await page.evaluate(detail);
      if(data)card.sheet=data;
      await page.snapshot({scope:'full_page'});
      await page.click('[class*="RouteDetailHeader_backButton"]',{timeout:1600});
      await page.waitForFunction(()=>!document.querySelector('[class*="RouteDetailHeader_backButton"]')&&
        document.querySelector('[class*="RoutePlanItem_detailLink"]'),undefined,{timeout:2000});
    }catch{
      if(await page.evaluate(()=>!!document.querySelector('[class*="RouteDetailHeader_backButton"]')).catch(()=>true))break;
    }
  }
  return out;
}
