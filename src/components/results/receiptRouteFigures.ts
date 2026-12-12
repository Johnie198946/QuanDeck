import {atlasStopForName,inferAtlasRoute, type AtlasMode, type AtlasRouteInput} from '../../data/maps/confirmedRoute';
import {taskResultRoutes} from '../../data/taskResultRoutes';
import {directionsMap} from '../../data/maps/receiptMapData';

interface Block {
  type:string; tagName?:string; value?:string; properties?:Record<string,unknown>; children?:Block[];
}
const plain=(node:Block):string=>node.type==='text'?node.value??'':(node.children??[]).map(plain).join('');
const itinerary=/路线|线路|行程|游玩|游览|游览顺序|酒店|旅行|itinerary|travel|sightseeing|station|hotel|机场|车站|神社|寺|海滩/iu;
const modes:[AtlasMode,RegExp][]=[['walking',/步行|走路|walking/iu],['taxi',/打车|出租车|的士|taxi/iu],['rail',/地铁|单轨|火车|电铁|铁路|列车|train|metro/iu],['bus',/公交|大巴|巴士|bus/iu],['cycling',/骑行|自行车|cycling/iu],['ferry',/渡轮|轮渡|ferry/iu],['flight',/飞机|飞行|航班|flight/iu],['driving',/驾车|自驾|开车|drive|driving/iu]];
function modeIn(text:string):AtlasMode|undefined {
  return modes.map(([mode,re])=>({mode,index:text.search(re)})).filter(item=>item.index>=0).sort((a,b)=>a.index-b.index)[0]?.mode;
}
function tableModes(table:Block|undefined,labels:string[]) {
  const byStop=new Map<number,AtlasMode>();
  if(table?.tagName!=='table')return byStop;
  const head=table.children?.find(node=>node.tagName==='thead')?.children?.find(node=>node.tagName==='tr');
  const how=head?.children?.filter(n=>n.tagName==='th').findIndex(cell=>/怎么走|怎么去|交通|前往|transport/i.test(plain(cell)))??-1;
  if(how<0)return byStop;
  let expected=1;
  for(const row of table.children?.find(node=>node.tagName==='tbody')?.children??[]) {
    const cells=row.children?.filter(cell=>cell.tagName==='td')??[];
    const names=cells.filter((_,index)=>index!==how).map(plain).join(' ').toLowerCase();
    const mode=cells[how]&&modeIn(plain(cells[how]));
    const index=labels.findIndex((label,i)=>i>=expected&&names.includes(label.toLowerCase()));
    // For translated headings the table may use the official Latin venue name.
    const next=index>=0?index:/出发.{0,8}(?:去|前往|到)\s*/u.test(names)?expected:-1;
    if(next<=0||next>=labels.length)continue;
    expected=next+1;
    if(mode)byStop.set(next,mode);
  }
  return byStop;
}

function orderedRoute(node:Block,heading:string,table?:Block):AtlasRouteInput|undefined {
  const text=plain(node).trim().replace(/^(?:(?:推荐|建议|游览|游玩|驾车|步行|行车|当天)?(?:路线|线路|顺序)|itinerary|route)\s*[：:]\s*/iu,'');
  if(node.children?.some(child=>child.tagName==='a' && typeof child.properties?.href==='string' && /\/maps\/dir(?:\/|\?)/u.test(child.properties.href)))return;
  if(text.length>650 || !/→|⟶|➜|\s->\s/u.test(text) || /[。；;!?！？]|https?:\/\//u.test(text))return;
  const labels=text.split(/\s*(?:→|⟶|➜|->)\s*/u).map(name=>name.trim());
  if(labels.length<2 || labels.length>16 || labels.some(name=>!name||name.length>80))return;
  const end=labels.length-1;
  if(/^(?:酒店|旅馆|hotel)$/iu.test(labels[end])&&/酒店|旅馆|hotel/i.test(labels[0]))labels[end]=labels[0];
  if(new Set(labels).size<2)return;
  const matches=tableModes(table,labels);
  const stops=labels.map((label,i)=>atlasStopForName(label,'p'+i));
  return {title:heading||labels[0]+' → '+labels[end],stops,legs:stops.slice(1).map((stop,i)=>{
    const mode=matches.get(i+1)??modeIn(heading);
    return {from:stops[i].id,to:stop.id,mode:mode??'transit',...(!mode&&{label:'公共交通查询'})};
  })};
}

function routeFromTimetable(table:Block,heading:string):AtlasRouteInput|undefined {
  const header=table.children?.find(n=>n.tagName==='thead')?.children?.find(n=>n.tagName==='tr');
  const columns=header?.children?.filter(n=>n.tagName==='th').map(n=>plain(n).trim());
  if(!columns?.some(s=>/^(?:时间|时间参考|time)$/i.test(s)))return;
  const place=columns.findIndex(s=>/^(?:地点|停靠点|站点|place|stop)$/i.test(s));
  if(place<0)return;
  const rows=table.children?.find(n=>n.tagName==='tbody')?.children?.filter(n=>n.tagName==='tr').map(row=>
    row.children?.filter(n=>n.tagName==='td').map(plain)??[]);
  if(!rows||rows.length<2||rows.length>24)return;
  const names=rows.map(row=>(row[place]??'').trim().replace(/(?:出发|出發)$/u,'').trim());
  if(names.some(name=>!name||name.length>75))return;
  const last=names.at(-1)!.replace(/^(?:返回|回到|回程至)\s*/u,'');
  if(last!==names.at(-1))names[names.length-1]=names[0].toLowerCase().includes(last.toLowerCase())?names[0]:last;
  const stops=names.map((name,i)=>atlasStopForName(name,'p'+i));
  const legs=stops.slice(1).map((stop,i)=>{
    const destination=rows[i+1].filter((_,col)=>col!==place).join(' ');
    const origin=rows[i].filter((_,col)=>col!==place).join(' ');
    const mode=modeIn(destination)??(i===0 ? modeIn(origin) : undefined);
    return {from:stops[i].id,to:stop.id,mode:mode??'transit' as AtlasMode,label:mode?undefined:'公共交通查询'};
  });
  return {title:heading||'当日行程',stops,legs};
}

function figure(route:AtlasRouteInput):Block {
  return {type:'element',tagName:'pre',properties:{},children:[{type:'element',tagName:'code',properties:{className:['language-route-atlas']},
    children:[{type:'text',value:JSON.stringify(route)}]}]};
}

// Older note replies often contained only ordered, standalone place names or a Google directions link.
// Attach a normal card at that paragraph without changing the recorded answer or its selection offsets.
export function receiptRouteFigures() {
  return (tree:Block,file:{value:unknown})=>{
    const source=file.value;
    if(typeof source!=='string'||source.length>180000||/^\s*(?:`{3,}|~{3,})(?:route-atlas|quandeck-route(?:-map)?)\s*$/m.test(source))return;
    const nodes=tree.children??[], out:Block[]=[], seen=new Set<string>();
    let heading='', hasTableRoute=false;
    const appendRoute=(candidate:AtlasRouteInput)=>{
      const key=JSON.stringify([heading,candidate.stops.map(s=>s.label),candidate.legs.map(l=>l.mode)]);
      if(!seen.has(key)&&seen.size<32){out.push(figure(candidate));seen.add(key);}
    };
    const travel=itinerary.test(source);
    for(let i=0;i<nodes.length;i++) {
      const node=nodes[i];out.push(node);
      if(/^h[1-6]$/.test(node.tagName??''))heading=plain(node).trim().slice(0,120);
      if(travel&&node.tagName==='table'&&seen.size<32){
        const timetable=routeFromTimetable(node,heading);
        if(timetable){out.push(figure(timetable));seen.add(JSON.stringify(timetable));hasTableRoute=true;}
      }
      if(travel&&(node.tagName==='ul'||node.tagName==='ol')) {
        for(const item of node.children??[])if(item.tagName==='li'){
          const paragraphs=item.children?.filter(n=>n.tagName==='p');
          for(const part of paragraphs?.length?paragraphs:[item]){
            const itinerary=orderedRoute(part,heading);
            if(itinerary)appendRoute(itinerary);
          }
        }
      }
      if(node.tagName!=='p' || seen.size>=32)continue;
      const next=nodes.slice(i+1,i+4).find(child=>child.type==='element');
      const paragraph=plain(node).trim();
      // Prose with explicit endpoints and a mode uses the same parser as an authored note route.
      // Independent place recommendations alone never imply visiting them in sequence.
      const route=travel ? orderedRoute(node,heading,next) ??
        (paragraph.length<=1000 && /^(?:建议|可以|先|推荐|当天|从|從|自|路线[：:])/u.test(paragraph) &&
          /(?:从|從|自).{1,100}(?:到|抵达|前往|走到)/u.test(paragraph) && modeIn(paragraph) ?
          inferAtlasRoute(heading,paragraph):undefined) : undefined;
      const candidates:AtlasRouteInput[]=route?[route]:[];
      for(const link of node.children??[])if(!hasTableRoute&&link.tagName==='a'&&typeof link.properties?.href==='string') {
        for(const directions of taskResultRoutes('',[{url:link.properties.href}])) {
          const map=directionsMap(directions);
          const stops=map.stops!.map((p,i)=>({...atlasStopForName(p.label,'p'+i),...p,id:'p'+i}));
          candidates.push({title:directions.stops[0]+' → '+directions.stops.at(-1),stops,legs:stops.slice(1).map((s,i)=>({
            from:stops[i].id,to:s.id,mode:directions.mode==='bicycling'?'cycling':directions.mode}))});
        }
      }
      for(const candidate of candidates)appendRoute(candidate);
    }
    tree.children=out;
  };
}
