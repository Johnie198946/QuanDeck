// Use the same events in the automatic review, the travel editor and the export.
// An event at a station is not a train's arrival, nor a time the train reaches a photo spot.
// Use explicit access instructions only. A range such as 20–30 minutes uses the upper bound.
function viewTimes(body,begin,finish){
 const details=String(body||'').normalize('NFKC').replace(/半小时/g,'30 分钟').replace(/(\d{1,3})\s*(?:到|至|[-~–—])\s*(\d{1,3})\s*分钟/g,(_,a,b)=>Math.max(+a,+b)+' 分钟');
 const up=details.match(/(?:登顶|上山|爬升|走到机位|步行到机位|步行至观景台)[^。；\n]{0,14}?(?:预留|约需|需要|约|耗时|需|用时|步行)?\s*(\d{1,3})\s*分钟/);
 const exit=details.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?:\s*开始)?\s*(?:下山|下撤|离开机位|撤机)/);
 const down=details.match(/(?:下山|下撤|回到入口)[^。；\n]{0,14}?(?:预留|约需|需要|约|耗时|需|用时|步行)?\s*(\d{1,3})\s*分钟/);
 const walk=Number(up?.[1]||0),descent=Number(down?.[1]||0),exitTime=exit?+exit[1]*60+Number(exit[2]):null;
 const stated=details.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(?:到位|到达?机位|到达?开放机位)/);
 const statedTime=stated?+stated[1]*60+Number(stated[2]):null;
 const ready=begin==null?null:Math.max(begin+walk,statedTime??0),latest=finish==null?null:finish-descent;
 const until=latest==null?exitTime:exitTime===null?latest:Math.min(latest,exitTime);
 return {walk:begin==null?walk:ready-begin,ready,until,descent,exitTime}
}
export function cameraGoal(title,detail){
 const s=String(title||'');
 if(/确认|准备|检查|补给|寄存|联系|整理|预约|早餐|午餐|晚餐/.test(s)&&!/实拍|拍车|拍列车|拍火车/.test(s))return false;
 return /拍摄|拍车|取景|构图|摄影|机位|拍火车|拍列车|拍照|拍雪|拍.{0,10}桥|过桥|拍.{0,3}火車/.test(s+' '+(detail||''))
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
export function photoWindow(body,start,end) {
 const hm=x=>/^([01]?\d|2[0-3]):[0-5]\d$/.test(x)?Number(x.split(':')[0])*60+Number(x.slice(-2)):null;
 const {walk,ready:begin,until:finish}=viewTimes(body,hm(start),hm(end)),found=[];
 for(const line of String(body||'').replaceAll('：',':').split(/[。；，\n]/)){
  if(/不是|停运|误写|误将|不要按|非过桥|并非|不代表/.test(line))continue;
  const rule=/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?:\s*(?:左右|前后|頃|分|约|上下))?\s*(?:(?:上行|下行|预估|预计|将|约|列车)\s*){0,3}(?:过桥|通过(?:第[一二三四五六七八九\d]+)?(?:桥梁|大桥|橋梁)|经过大桥|橋梁通過|列车通过)|(?:过桥(?:时间|时刻)?|列车通过(?:时刻)?|橋梁通過(?:時刻)?)\s*(?:(?:约为|约|为|:|预计|上行|下行|在)\s*){0,3}([01]?\d|2[0-3]):([0-5]\d)/g;
  for(const t of line.matchAll(rule)){
   const time=(t[1]??t[3]).padStart(2,'0')+':'+(t[2]??t[4]);
   const lead=begin==null?null:hm(time)-begin,left=finish==null?null:finish-hm(time);
   const warn=lead!=null&&lead<0||left!=null&&left<=0;
   const hint=warn?'不在拍摄时段内':lead===null?'拍摄参考':lead===0?'到场即过桥，需提前':(walk?'扣除上山后余 ':'从开始到过桥 ')+lead+' 分钟';
   found.push({time,lead,left,warn:warn||lead===0,hint});
  }
 }
 return found.find(v=>!v.warn)||found[0]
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
