// The booking site quotes a room or a person for a specific occupancy.
// Read only public plan references the agent already cited. A published
// rate never enters the dated expense ledger or proves availability.
import {readRoomPlan,roomPlanURL as plan} from './travel-albums.mjs';

const clean=s=>String(s||'').replace(/<[^>]{0,800}>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
  .replace(/&#126;|&#12316;|〜|～/g,'~').normalize('NFKC').replace(/\s+/g,' ').trim();
const same=v=>clean(v).replace(/[\s・]/g,'').toLowerCase();
const yen=v=>/^(?:[1-9]\d{2,5}|[1-9]\d{0,2},\d{3})$/.test(v)?Number(v.replace(',','')):0;
const roomArea=v=>Number(v.match(/(?:^|\D)(\d{1,3})(?:m2|平米|平方米)/i)?.[1]);
const value=(text,name)=>clean(text.split('data-locate="roomType-'+name+'">')[1]?.split('</span>')[0]);
const solo=s=>/(?:单人(?:房|间|入住|使用)|1人入住|一人入住)/.test(s)&&
  !/(?:不可|不接受|不能|不适用|仅限|会员|已过期|优惠券|满减|连住优惠|非单人|双人入住|[2-9]人入住|[两二]人入住|已失效)/.test(s);
function coversNight(section,day){
  const head=clean(section.split(/<h6\b/i)[0]),title=head.split('宿泊プランをお気に入り')[0];
  if(/会員限定|クーポン限定|連泊限定|[2-9]泊以上|早割|早期割|県民限定|デイユース|日帰り限定/.test(title))return false;
  if(!head.includes('【期間】'))return true;
  const span=same(head).match(/【期間】(\d{4})年(\d{1,2})月(\d{1,2})日~(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if(!span||!/^\d{4}-\d\d-\d\d$/.test(day))return false;
  const at=i=>span[i]+'-'+span[i+1].padStart(2,'0')+'-'+span[i+2].padStart(2,'0');
  return at(1)<=day&&day<=at(4);
}

export function publishedNight(page,html,row){
  if(!plan.test(page)||row.leadUrl!==page||typeof html!=='string'||html.length>1600000)return;
  const name=same(row.label);
  const heading=clean(html.match(/<title\b[^>]*>([^<]{2,220})</i)?.[1]);
  if(name.length<4||!same(heading).startsWith(name))return;
  let prefix=0;
  while(prefix<heading.length&&same(heading.slice(0,prefix)).length<name.length)prefix++;
  if(heading[prefix]&&!/[\s【［\[]/.test(heading[prefix]))return;
  const hint=same(row.lead);
  if(!solo(hint)||!/素泊|不含餐|无餐/.test(hint)||!/每(?:室|间房?|人)每晚/.test(hint))return;
  const quoted=hint.match(/每(?:室|间房?|人)每晚(?:jpy)?([\d,]+)(?:(?:至|到|[-–~])([\d,]+))?(?:日元|円|jpy)(?!起)/);
  if(!quoted||!yen(quoted[1]))return;
  const candidates=[];
  const plans=html.split(/<h4\b[^>]{0,160}>/i).filter(section=>coversNight(section,row.day));
  for(const part of plans.flatMap(section=>section.split(/<h6\b[^>]{0,140}data-locate="roomType-name"[^>]{0,120}>/i).slice(1)).slice(0,160)){
    const card=part.split(/<\/ul>\s*<\/div>|data-role="planArea"/)[0].slice(0,25000);
    const room=clean(card.split('</h6>')[0]);
    if(!room||room.length>72||/[<>]|会員|クーポン|連泊限定/.test(room))continue;
    const meal=same(value(card,'option-meal')),people=same(value(card,'option-people'));
    if(!meal.includes('朝食なし夕食なし')||!/^人数1人(?:~\d人)?$/.test(people))continue;
    const area=roomArea(same(value(card,'Info'))),expected=roomArea(hint);
    if(expected&&area!==expected)continue;
    if(/禁烟|禁煙/.test(hint)&&!room.includes('禁煙'))continue;
    if(/吸烟|喫煙/.test(hint)&&!room.includes('喫煙'))continue;
    for(const [,key,detail] of card.matchAll(/<li\b[^>]{0,90}data-locate="(roomType-chargeByPerson-1|chareByRoom)"[^>]*>([\s\S]{1,1500}?)<\/dt>/gi)){
      const line=same(detail),perRoom=key==='chareByRoom';
      if(perRoom?people!=='人数1人'||!line.startsWith('1室利用時'):!line.startsWith('1名利用時'))continue;
      const m=line.match(/消費税込([\d,]+)(?:~([\d,]+))?円\/([人室])\)/);
      if(!m||m[3]!== (perRoom?'室':'人'))continue;
      const low=yen(m[1]),high=m[2]?yen(m[2]):low;
      if(!low||high<low)continue;
      // A price change alone must not select a different plan. The exact
      // plan + area + smoking policy can identify a room independently.
      const sameRate=low===yen(quoted[1])&&high===yen(quoted[2]||quoted[1]);
      if(!sameRate&&!(page.includes('/PLAN/')&&expected&&/禁烟|禁煙|喫煙|吸烟/.test(hint)))continue;
      candidates.push({unit:perRoom?'room':'person',low,high,room});
    }
  }
  if(new Set(candidates.map(c=>[c.unit,c.low,c.high].join('/'))).size>1)return;
  const choices=candidates.some(t=>t.room.includes('禁煙'))?candidates.filter(t=>t.room.includes('禁煙')):candidates;
  if(choices.length===1)return choices[0];
}

export async function checkRoomPlans(rows,signal,read=readRoomPlan){
  const stays=rows.filter(r=>r.category==='stay'&&r.lead&&plan.test(r.leadUrl));
  const bound=AbortSignal.any([signal,AbortSignal.timeout(11500)]);
  const cache=new Map();
  for(const {leadUrl:url} of stays)if(!cache.has(url)&&cache.size<5)
    cache.set(url,Promise.resolve().then(()=>read(url,bound)).catch(()=>undefined));
  for(const row of stays){
    const record=await cache.get(row.leadUrl);
    signal.throwIfAborted();
    const rate=record?.page===row.leadUrl&&publishedNight(record.page,record.html,row);
    delete row.nightly;
    if(!rate){
      row.lead='原页未核实相同房型和计价条件，不计入试算。'+row.lead;
      continue;
    }
    const unit=rate.unit==='person'?'每人':'每室';
    const amount=rate.low===rate.high?rate.low:rate.low+' 至 '+rate.high;
    const room=rate.room.replace(/EV前/g,'电梯旁').replace(/禁煙/g,'禁烟').replace(/喫煙/g,'吸烟');
    row.nightly={...rate,room};
    row.lead=room+'，单人入住，'+unit+'每晚 '+amount+' 日元，含消费税，无餐。仅为公开方案，指定日房价、其他税费和余房待核。';
  }
}
