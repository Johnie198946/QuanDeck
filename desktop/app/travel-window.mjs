// Use the same events in the automatic review, the travel editor and the export.
// An event at a station is not a train's arrival, nor a time the train reaches a photo spot.
// Use explicit access instructions only. A range such as 20–30 minutes uses the upper bound.
function viewTimes(body,begin,finish){
 const details=String(body||'').normalize('NFKC').replace(/半小时/g,'30 分钟').replace(/(\d{1,3})\s*(?:到|至|[-~–—])\s*(\d{1,3})\s*分钟/g,(_,a,b)=>Math.max(+a,+b)+' 分钟');
 // Photo descriptions may join two sentences with a comma. Never count
 // the gap between trains as time spent on a trail.
 const access=details.replace(/[,;，；]\s*(?=(?:预留|约需|需要|约|耗时|需|用时|步行)?\s*\d{1,3}\s*分钟)/g,' ');
 const up=access.match(/(?:登顶|上山|爬升|走到机位|步行到机位|步行至观景台)(?:(?!间隔|班次|等车)[^。；，,;\n]){0,14}?(?:预留|约需|需要|约|耗时|需|用时|步行)?\s*(\d{1,3})\s*分钟/);
 const exit=details.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?:\s*(?:开始|收机后?|收拾器材后?))?\s*(?:下山|下撤|离开机位|撤机)/);
 const down=access.match(/(?:下山|下撤|回到入口)(?:(?!间隔|班次|等车)[^。；，,;\n]){0,14}?(?:预留|约需|需要|约|耗时|需|用时|步行)?\s*(\d{1,3})\s*分钟/);
 const walk=Number(up?.[1]||0),descent=Number(down?.[1]||0),exitTime=exit?+exit[1]*60+Number(exit[2]):null;
 const stated=details.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(?:前\s*)?(?:到位|到达?机位|到达?开放机位)/);
 const statedTime=stated?+stated[1]*60+Number(stated[2]):null;
 const ready=begin==null?null:Math.max(begin+walk,statedTime??0),latest=finish==null?null:finish-descent;
 const until=latest==null?exitTime:exitTime===null?latest:Math.min(latest,exitTime);
 return {walk:begin==null?walk:ready-begin,ready,until,descent,exitTime}
}
// Keep the current visit distinct from plans for tomorrow and from
// disclaimers that a station arrival is not a bridge passage.
export function railPhotoVisit(title,detail,place){
 // Strip just the negated activity. A second clause may still explicitly
 // ask to photograph a train from outside the ticket gates.
 const withoutNegative=s=>s
   .replace(/(?:不|无需|放弃|取消|不打算|不安排)(?:再|专程|专门)?(?:进|上|进入|到|去)(?:站内|站台|月台|站里|站)(?:内|上)?(?:去|专门|等候)?拍(?:摄|到)?(?:进出站|进站|停站|停靠的)?(?:列车|火车|火車|车)(?!站)/g,'')
   .replace(/(?:不以|不把|不将)(?:进站|离站|出站|停站|到发|停靠|站内|途经)(?:的)?(?:列车|火车|火車)(?:为|作为|当作)(?:拍摄|摄影|取景)(?:对象|目标|主体)/g,'')
   .replace(/(?:不以|不按|不用).{0,12}(?:站|桥梁|过桥).{0,12}(?:作为|当作|推断|代替)(?:拍摄|拍车|摄影)时[间刻]|(?:不安排|不预设|不计划|不承诺|不打算|不用|不|无需|放弃|取消)(?:专门)?拍(?:摄|到)?(?:进出站)?(?:列车|火车|火車|车)(?!站)/g,'');
 const subject=withoutNegative(String(title||''));
 const now=withoutNegative(String(detail||'').normalize('NFKC')).split(/[。；，,;\n]/).filter(line=>
   !/(?:明天|明早|翌日|明晨|隔天|次日|第二天|明日|为下次|前一晚|昨日|昨天)/.test(line)&&
   !/(?:不是|不等于|不代表|并非|不同于|不要|非|勿将|不能当|不可代替).{0,10}(?:过桥|橋梁|桥梁|通过时间|通过时刻|通过表)/.test(line)
 ).join('，');
 const active=[subject,now].join(' ').replace(/(?:不以|并非|不拍|不含|无需拍|不等|不是为了|不安排)(?:拍摄)?(?:进出站)?(?:列车|火车|火車)(?:到发|进站|出站)?(?:为拍摄目标)?/g,'');
 if(/(?:查看|打听|查询|咨询|查阅|确认|核对|查找).{0,4}机位(?:信息|位置|路线|资料)?/.test(subject)&&
    !/拍摄|实拍|拍车|架机|取景|拍火车|拍列车|摄影|过桥|拍照/.test(active))return;
 const photo=/拍摄|实拍|拍车|取景|构图|摄影|机位|拍(?:下行|上行|火车|列车|照|雪)|拍.{0,10}桥|过桥|拍.{0,3}火車|架机|架設|架设|雪桥与列车|桥上列车/;
 if(!photo.test(active)||!/列车|桥|橋|拍车|火车|火車|通过|上行|下行/.test(active))return;
 if(!photo.test(subject)&&/确认|准备|检查|补给|寄存|联系|整理|预约|早餐|午餐|晚餐|休息|泡汤|温泉/.test(subject)&&
    !/\d{1,2}:\d{2}\s*(?:左右)?过桥/.test(now))return;
 if(/过桥|桥梁|橋梁|大桥|铁桥|观景台|撮影地点|ビューポイント|ビュースポット/.test(subject+' '+place)||
   /拍.{0,8}(?:大桥|铁桥|桥梁|橋梁)|过桥|桥上列车|桥梁通过|橋梁通過/.test(now))return {type:'passage',now};
 if(/车站|站房|站前|站内|站台|站边|月台|站外|进站|出站|ホーム/.test(active)||/(?:駅|站)$/.test(place)){
   if(!/拍车(?!站)|拍.{0,8}(?:火车|列车|火車)(?!站)|列车摄影|铁道摄影|进站.{0,4}摄影|离站.{0,4}摄影/.test(active))return;
   return {type:'station',now};
 }
 return {type:'passage',now};
}

// Times without an arrival or departure cue may describe opening hours.
export function stationPhotoWindow(body,start,end){
 const times=[];
 for(const line of body.split(/[。；，,;\n]/)){
  if(/停运|取消|旧时刻|误将|并非|并不是/.test(line))continue;
  for(const m of line.matchAll(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(?:左右|前后|頃|分)?\s*(?:到达?|抵达|停靠|发车?|开车|発|着|进站|出站|驶离)|(?:到站|进站|抵达|发车|出站|到达|停靠)\s*(?:时间|时刻)?\s*(?:约为|约|为|:|预计|在)?\s*([01]?\d|2[0-3]):([0-5]\d)/g)){
   times.push((m[1]??m[3]).padStart(2,'0')+':'+(m[2]??m[4]));
  }
 }
 return {within:times.some(time=>start<=time&&time<end),times};
}
export function descentRisk(body,start,end){
 if(![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))return;
 const minute=x=>Number(x.split(':')[0])*60+Number(x.slice(-2));
 const hh=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const startAt=minute(start),stop=minute(end);
 const {ready,exitTime,descent}=viewTimes(body,startAt,stop);
 if(exitTime===null||!descent||stop<=startAt||exitTime<ready||exitTime+descent<=stop||exitTime+descent>=1440||stop-descent<startAt)return;
 const late=hh(exitTime+descent),short=exitTime+descent-stop,latest=hh(stop-descent);
 const pass=[];
 for(const [,h,m] of String(body).normalize('NFKC').matchAll(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(?:左右|前后|頃)?\s*过桥/g)){
  const when=+h*60+Number(m);
  if(when>ready&&when<exitTime&&!pass.includes(hh(when)))pass.push(hh(when))
 }
 const canKeep=pass.filter(x=>x<latest);
 return {leave:hh(exitTime),late,end,latest,short,descent,pass,canKeep,
  text:hh(exitTime)+' 下山需 '+descent+' 分钟，'+late+' 才能返回，比 '+end+' 晚 '+short+' 分钟'}
}
function passages(body,start,end) {
 const hm=x=>/^([01]?\d|2[0-3]):[0-5]\d$/.test(x)?Number(x.split(':')[0])*60+Number(x.slice(-2)):null;
 const {walk,ready:begin,until:finish}=viewTimes(body,hm(start),hm(end)),found=[];
 const parts=String(body||'').replaceAll('：',':').split(/[。；;\n]/).flatMap(sentence=>{
  const clauses=sentence.split(/[，,]/);
  return clauses.filter((_,i)=>!/^(?:但|所以|故)?(?:本段|今天|这次|本次|这里|今日|当前|本日)?(?:并)?不(?:等|候|拍|赶|采用|安排)(?:候|待|这班|该班|此班|这趟|该趟|此趟|这列|该列)/.test(clauses[i+1]?.trim()||''));
 });
 for(const line of parts){
  if(/不是|停运|误写|误将|不要按|非过桥|并非|不代表|取消|不采用|不等候|不等到|放弃|不拍|不赶/.test(line))continue;
  const rule=/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?:\s*(?:左右|前后|頃|分|约|上下))?\s*(?:(?:上行|下行|预估|预计|将|约|列车)\s*){0,3}(?:过(?:第[一二三四五六七八九十\d]+)?(?:座|号)?(?:桥|橋)|通过(?:第[一二三四五六七八九\d]+)?(?:桥梁|大桥|橋梁|桥)|(?:经过|通过)[\p{Script=Han}々ヶ]{0,9}(?:铁路桥|鉄道橋|景观段|景觀段|桥梁|橋梁|大桥|拱桥|铁桥|鉄橋)|橋梁通過|列车通过)|(?:过桥(?:时间|时刻)?|列车通过(?:时刻)?|橋梁通過(?:時刻)?)\s*(?:(?:约为|约|为|:|预计|上行|下行|在)\s*){0,3}([01]?\d|2[0-3]):([0-5]\d)/gu;
  for(const t of line.matchAll(rule)){
   const time=(t[1]??t[3]).padStart(2,'0')+':'+(t[2]??t[4]);
   const lead=begin==null?null:hm(time)-begin,left=finish==null?null:finish-hm(time);
   const warn=lead!=null&&lead<0||left!=null&&left<=0;
   const hint=warn?'不在拍摄时段内':lead===null?'拍摄参考':lead===0?'到场即过桥，需提前':(walk?'扣除上山后余 ':'从开始到过桥 ')+lead+' 分钟';
   found.push({time,lead,left,warn:warn||lead===0,hint});
  }
 }
 return found.sort((a,b)=>a.time.localeCompare(b.time));
}
export function photoWindow(body,start,end){
 const found=passages(body,start,end);
 return found.find(v=>!v.warn)||found[0];
}

// The last shutter and the return bus have separate clocks. Count a descent
// at most once, even when the itinerary has a dedicated walk back down.
export function photoReturn(events,k,body){
 const e=events[k],after=events.slice(k+1);
 const index=after.findIndex(row=>['train','bus','car','boat','flight'].includes(row?.[2]));
 const next=after[index];
 if(!next||![e[0],e[1],next[0]].every(v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))return;
 const minute=t=>+t.slice(0,2)*60+ +t.slice(-2);
 const start=minute(e[0]),end=minute(e[1]),departure=minute(next[0]);
 if(departure<end||departure-end>100)return;
 const via=after.slice(0,index);
 const walk=via.find(row=>row&&/下山|下撤|返回山脚|走回入口/.test(row[3]));
 const {descent,exitTime}=viewTimes(body,start,end);
 const times=passages(body,e[0],e[1]).filter(v=>!v.warn);
 const last=times.at(-1);
 if(!last)return;
 const left=departure-minute(last.time);
 const walking=walk?minute(walk[1])-minute(walk[0]):0;
 const down=Math.max(descent,walking);
 const from=walk?minute(walk[0]):exitTime;
 const finish=(from??minute(last.time))+down;
 // A trailhead and the actual stop can be two different places. Retain
 // transfer walks after the descent and any non-overlapping time between.
 const walks=via.slice(walk?via.indexOf(walk)+1:0).filter(row=>row?.[2]==='walk'&&
   /^\d\d:\d\d$/.test(row[1])&&minute(row[1])>minute(row[0]));
 const ready=Math.max(finish,...walks.map(row=>minute(row[1])));
 const extra=ready-finish,margin=departure-ready;
 const carry=extra?'，再到乘车处 '+extra+' 分钟':'';
 const reserve=next[2]==='car'?15:10;
 if((down||extra)&&margin<reserve){
  const earliest=ready+reserve;
  const pickup=next[2]==='car'&&earliest<1440?'建议把接车改约到 '+String(Math.floor(earliest/60)).padStart(2,'0')+':'+String(earliest%60).padStart(2,'0')+' 或更晚。':'';
  return last.time+' 过桥，'+next[0]+' 发车，'+(down?'扣除下撤 '+down+' 分钟'+carry:'走到乘车处')+'后'+
    (margin<0?'赶不上车':'只余 '+margin+' 分钟')+'。'+pickup;
 }
 if(!down&&left<35&&/上山|步道|登顶|下山|坡道|山脚|下撤/.test(body))
   return last.time+' 过桥到 '+next[0]+' 发车只有 '+left+' 分钟，尚未核出下撤与候车时间。';
}
// Only flag a long scheduled wait. A lengthy bath or a whole day of sightseeing is intentional.
export function waitingInfo(label,mode,duration){
 if(mode!=='visit'||!Number.isFinite(duration)||duration<150||!/(?:候车|等车|等候班车|候船|候机|换乘等候|车站等候|等待列车)/.test(label))return null;
 return {minutes:duration,span:Math.floor(duration/60)+' 小时'+(duration%60?' '+duration%60+' 分钟':'')}
}

// Judge what can be photographed at the actual viewpoint. This never supplies train times.
export function checkPhotoChart(row){
 const leg=row?.leg,proof=leg?.photoProof;
 if(!proof?.points?.length||proof.subject!==(leg.to||row.name)||leg.mode!=='visit'||!row.time||!(row.span8>0))return null;
 const minute=x=>/^([01]\d|2[0-3]):[0-5]\d$/.test(x)?Number(x.slice(0,2))*60+Number(x.slice(-2)):NaN;
 const hh=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const start=minute(row.time),finish=start+row.span8;
 const {walk,ready,until}=viewTimes(row.userNote||leg.detail,start,finish);
 if(!Number.isFinite(start)||finish>=1440||ready>=1440||until<0)return null;
 const inFrame=proof.points.filter(p=>minute(p.time)>ready&&minute(p.time)<until);
 const early=proof.points.filter(p=>minute(p.time)<=ready&&ready-minute(p.time)<=115);
 const late=proof.points.find(p=>minute(p.time)>=until);
 const t=early.at(-1),earliest=early.find(q=>minute(t.time)-minute(q.time)<=25);
 const begin=earliest?Math.floor((minute(earliest.time)-walk-15)/5)*5:null;
 const stale=proof.asOf!==row.date;
 const proposal=!inFrame.length&&!stale&&begin!==null&&begin>=360&&begin<start&&until>ready?hh(begin):'';
 return {proof,walk,start:row.time,ready:hh(ready),until:hh(until),inFrame,early,late,stale,proposal,missed:!inFrame.length,
  summary:stale?'日期变更，须查当日运行':!inFrame.length?'机位时段内没有表列列车':inFrame.slice(0,3).map(q=>q.time).join('、')+' 可作拍摄参考'}
}
