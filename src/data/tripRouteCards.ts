import {alongRouteIdeas,publicAreas,routeWaypoints} from '../../desktop/app/travel-query.mjs';
import {hasSecret} from './chat/privacy';
import {privateTripText,sameTripOwner,sameTripRequest,tripUserInput} from './tripContinuity';
import {namedSubject,registeredSubject,routeSubjects,type PhotoSubject} from './tripSubjects';
import type {Studio,StudioPlace,StudioTurn} from './travelStudio';

const normalize=(s:string)=>s.normalize('NFKC').toLowerCase();
const belongs=(p:StudioPlace,id:string)=>p.turn===id||p.rounds?.includes(id);
const keyPart=(s:string)=>normalize(s).replace(/[\s・]/gu,'');
function routeReply(s:Studio,t:StudioTurn){
  const r=t.result;
  if(!r||(!t.dialogue&&!t.resolved&&!Array.isArray(r.routePicks))||t.temporarySource||
    !['consult','ideas','explore'].includes(t.mode)||!alongRouteIdeas(t.question)||
    !tripUserInput(s,t)||t.error||t.expansion||privateTripText(t.question)||r.followUp||r.clarification||
    r.catalog?.advice||r.requestId!==t.id||r.mode!==t.mode||!r.sourceIds?.includes(r.noteId+'@'+r.revision))return;
  return r;
}

// The visible answer can recover a named public stop even in old notebooks.
// This projection never dispatches a query or writes a pin, fact or visit.
function provisional(subject:Pick<PhotoSubject,'name'|'region'>,t:StudioTurn):StudioPlace{
  const {name,region}=subject,key=keyPart(name)+'|'+keyPart(region);
  const kind='沿途推荐';
  return {key,name,local:name,region,kind,turn:t.id,at:t.result!.at,suggested:true,fromAnswer:true,summary:'',sources:[],
    point:{label:name,address:region+' '+name,kind},
    profile:{id:'mention-'+key,address:'',intro:'',history:'',play:'',season:'',hours:'',fee:'',
      transport:'',booking:'',tips:'',sources:'',photos:[],links:[],ideaProof:null}};
}

// Outside the bundled index, accept only explicitly delimited public
// sights within a named city in the user's route. These are display-only
// labels. Never turn a phrase about a hotel, a person or an address into a POI.
const sight=/^[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ヶ々ー0-9·]{2,22}(?:美术馆|博物馆|科学馆|纪念馆|资料馆|艺术馆|文化馆|展望台|天守阁|水族馆|神社|公园|老街|古街|古城|遗址|市场|庭园|动物园|植物园|瀑布|灯塔|自然保护区|国家公园|步道|观景台|风景区|城址|城迹|大桥|教堂|寺院|海滩|温泉街)$/u;
const notLabel=/推荐|适合|值得|建议|参观|游览|游玩|不去|别去|附近|市区的|周边|住宿|酒店|旅馆|民宿|住址|联系|私人|我|你|没有|经过|可以|抵达|安排|当地|下车|然后|一个|时间|小时|分钟|下午|上午|顺路|顺道|[的去在到和有从看逛]|\d{4}/u;
function listedStops(text:string,areas:ReturnType<typeof publicAreas>){
  const cities=new Map(areas.filter(a=>a.city!==a.country).map(a=>[a.city,a.country+'·'+a.city]));
  const rows:{name:string;region:string}[]=[];
  if(!cities.size||hasSecret(text))return rows;
  const only=cities.size===1?[...cities.values()][0]:undefined;
  let section=only;
  for(const line of text.split('\n')){
    if(!line.trim())continue;
    const row=line.trim().replace(/^(?:#+\s*|[-+•]\s+|\d+[.)、]\s*|\|\s*)/u,'');
    const fields=row.split(/\s*(?:[|:、,。;＋+→⇒]|[—–]{1,2})\s*/u);
    const heading=fields[0].replace(/^(?:d\d+|第\d+天)\s*/iu,'').replace(/[(（].*/u,'')
      .replace(/(?:市)?(?:推荐(?:景点)?|必去景点|值得停留的地方)$/u,'').trim();
    if(cities.has(heading)){
      section=cities.get(heading);
      fields.shift();
    }else if(/^\s*#/.test(line)||publicAreas(heading).some(a=>!cities.has(a.city)))section=undefined;
    if(!section||privateTripText(line)||/跳过|不推荐|不建议|避开|取消|排除|不去|不必|暂不/u.test(line))continue;
    for(const field of fields){
      const name=field.replace(/^(?:推荐|必去|可以去|参观|游览|上午|下午|晚上)\s*/u,'').replace(/\s*\([^)]{1,28}\)$/u,'').trim();
      if(sight.test(name)&&!notLabel.test(name))rows.push({name,region:section});
    }
  }
  return rows;
}

function mentioned(text:string,labels:Map<string,Set<StudioPlace>>){
  const hits:{start:number;end:number;place?:StudioPlace}[]=[];
  for(const [label,options] of labels){
    let offset=0;
    while(offset<text.length){
      const start=text.indexOf(label,offset);
      if(start<0)break;
      offset=start+label.length;
      const left=text.slice(Math.max(0,start-42),start),right=text.slice(offset,offset+18);
      if(/[a-z0-9]$/u.test(left)&&/^[a-z0-9]/u.test(label)||
        /[a-z0-9]$/u.test(label)&&/^[a-z0-9]/u.test(right)||
        /^(公园|分店|支店|饭店|酒店|旅馆|大酒店|民宿|餐厅|车站|站前|商场|店铺|站点)/u.test(right)||
        /(?:不推荐|不用去|不去|不建议|无需去|排除|跳过|避开|删除|别去|略过|取消)[^，,。；;!?\n|]{0,28}$/u.test(left)||
        /^\s*(?:这次|本次|建议|可以|就|暂时|先)?(?:不推荐|不用去|不去|不建议|跳过|略过|取消|关闭|闭馆)/u.test(right))continue;
      hits.push({start,end:offset,place:options.size===1?[...options][0]:undefined});
    }
  }
  // The longest full label wins over a nested landmark. An ambiguous
  // mention cannot choose between two branches with the same display name.
  let end=0;
  const ordered=new Set<StudioPlace>();
  for(const hit of hits.sort((a,b)=>a.start-b.start||b.end-a.end)){
    if(hit.start<end)continue;
    end=hit.end;
    if(hit.place)ordered.add(hit.place);
  }
  return ordered;
}

export function includeRouteCards(s:Studio,places:Map<string,StudioPlace>){
  if(s.kind!=='travel')return;
  const compatible=new Set(s.turns.filter(t=>sameTripOwner(s,t)&&!t.stopped&&!t.dismissed&&!t.memoryOmitted).map(t=>t.id));
  for(const t of [...s.turns].reverse()){
    const r=routeReply(s,t);
    if(!r)continue;
    const current=sameTripRequest(s,t);
    if(!current&&!s.favorites.length)continue;
    const bound=[...places.values()].filter(p=>belongs(p,t.id));
    const labels=new Map<string,Set<StudioPlace>>();
    const label=(name:string,p:StudioPlace)=>{
      const key=normalize(name).trim();
      if(key.length<2||key.length>100)return;
      const rows=labels.get(key)??new Set();
      rows.add(p);
      labels.set(key,rows);
    };
    for(const p of bound){label(p.name,p);label(p.local,p)}
    const answer=typeof r.shape.answer==='string'?r.shape.answer:'';
    const text=hasSecret(answer)?'':normalize(answer).replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|https?:\/\/[^\s)]+|[*_~]/gu,'');
    const destinations=publicAreas(routeWaypoints(t.question));
    const areas=destinations.length?destinations:publicAreas(t.tripDestination||s.trip?.destination||s.seed);
    if(!areas.some(a=>a.city!==a.country)&&areas.length){
      const countries=new Set(areas.map(a=>a.country));
      areas.push(...publicAreas(text).filter(a=>countries.has(a.country)));
    }
    const subjects=routeSubjects(areas);
    const known=new Map<PhotoSubject,StudioPlace[]>();
    for(const p of places.values()){
      if(!compatible.has(p.turn)||p.point.personalPin)continue;
      const subject=namedSubject(p.name,p.region);
      if(subject&&subjects.has(subject))known.set(subject,[...(known.get(subject)??[]),p]);
    }
    for(const subject of subjects){
      if(!subject.labels.some(s=>text.includes(normalize(s))))continue;
      const fallback=provisional(subject,t);
      const rows=known.get(subject)??[fallback];
      // A card first saved from the prose may later be returned with a
      // local-language name. Retain that saved key on a unique match.
      const only=rows.length===1&&rows[0];
      if(only&&only!==fallback&&s.favorites.includes(fallback.key)&&!places.has(fallback.key)&&
        !s.favorites.includes(only.key)&&!only.point.personalPin&&!only.point.placeId){
        places.delete(only.key);
        only.key=fallback.key;
        places.set(only.key,only);
      }
      for(const name of subject.labels)for(const p of rows)label(name,p);
    }
    const extra=new Map<string,StudioPlace>();
    for(const item of listedStops(text,areas)){
      if(labels.has(item.name)||registeredSubject(item.name))continue;
      const candidate=provisional(item,t);
      extra.set(candidate.key,places.get(candidate.key)??candidate);
    }
    for(const p of extra.values())label(p.name,p);
    const ordered=mentioned(text,labels);
    // On old replies a venue id without a recommendation reason can be
    // just a search hit. New replies carry the Agent's original id order.
    const ids=Array.isArray(r.routePicks)?r.routePicks:r.shape.places.map(row=>row[0]).filter(id=>!/^venue\d+$/u.test(id)||
      r.shape.profiles.some(p=>p.id===id&&p.fit));
    for(const id of ids){
      const row=r.shape.places.find(row=>row[0]===id);
      if(!row)continue;
      const p=bound.find(p=>p.turn===t.id&&p.profile.id===id)??bound.find(p=>
        p.region===row[2]&&(p.name===row[1]||p.local===(row[6]||row[1])));
      if(p)ordered.add(p);
    }
    let position=0;
    for(const p of ordered){
      if(!current&&!s.favorites.includes(p.key))continue;
      if(!places.has(p.key))places.set(p.key,p);
      if(!current)continue;
      if(!belongs(p,t.id))p.rounds=[...(p.rounds??[p.turn]),t.id];
      (p.routeRanks??=[]).push([t.id,position++]);
    }
  }
}

export function routeLeaders(places:StudioPlace[],turn?:StudioTurn){
  if(!turn?.result||!alongRouteIdeas(turn.question))return [];
  return places.flatMap(place=>{
    const rank=place.routeRanks?.find(([id])=>id===turn.id);
    return rank?[{place,position:rank[1]}]:[];
  }).sort((a,b)=>a.position-b.position).map(row=>row.place);
}
