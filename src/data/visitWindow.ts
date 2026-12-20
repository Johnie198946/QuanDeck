import type {TripItem} from './tripPlan';
import {clockLabel,clockMinutes} from './travelTime';

// A time in prose can be a comparison, a booking deadline or an abandoned
// connection. Only enforce unambiguous constraints within the original slot.
export function recordedWindow(row:TripItem){
 const t=row.visitTime;
 if(!t||!row.body||row.journey?.mode&&row.journey.mode!=='visit')return;
 const start=clockMinutes(t.start),end=start+t.minutes;
 if(!Number.isFinite(start))return;
 const minutes=(s:string)=>clockMinutes(s.replace('：',':').padStart(5,'0'));
 const camera=/(?:拍摄|摄影|拍照|拍车|拍火车|拍列车|机位|架机|取景|桥.{0,3}(?:上行|下行)列车)/u.test(row.title+' '+row.body);
 const setup=Math.min(120,Number(row.body.match(/(?:预留|留出?|提前|至少)\s*(\d{1,3})\s*分(?:钟)?(?:时间)?(?:用于|到位|到达|准备)?(?:架机|布置|架设|准备|取景)/u)?.[1]||0));
 const frames:number[]=[],limits:number[]=[];
 for(const s of row.body.split(/[；;。\n]/)){
   if(/(?:不依赖|不采用|不赶|取消|赶不上|放弃|错过|已过期|备选|已停运)/u.test(s))continue;
   for(const hit of s.matchAll(/(?:最晚|最迟|务必在|不得晚于|不晚于)\s*(\d{1,2}[:：]\d{2})\s*(?:前|之前)?(?:开始)?(?:下山|离开|离场|离店|退房|收队|返程|撤离|结束|返回|出发|收机)/gu)){
     const at=minutes(hit[1]);if(start<at&&at<=end)limits.push(at);
   }
   for(const hit of s.matchAll(/(?:^|[^\d])(\d{1,2}[:：]\d{2})\s*(?:最晚|最迟|务必|之前必须|前必须)(?:开始)?(?:下山|离开|离场|离店|退房|收队|返程|撤离|结束|返回|出发|收机)/gu)){
     const at=minutes(hit[1]);if(start<at&&at<=end)limits.push(at);
   }
   if(!camera||!/列车|过桥|通过|上行|下行|拍摄|通過|拍车|火车/u.test(s)||/营业|首班|末班|预约|截止|入场|开门|关门/u.test(s))continue;
   for(const hit of s.matchAll(/(?:^|[^\d])(\d{1,2}[:：]\d{2})(?!\d)/g)){
     const at=minutes(hit[1]);if(start<=at&&at<end)frames.push(at);
   }
 }
 if(!frames.length&&!limits.length)return;
 const deadline=Math.min(...limits),first=Math.min(...frames),last=Math.max(...frames);
 const prep=Number.isFinite(first)?Math.min(setup||15,first-start):0;
 return {deadline,first,last,prep,camera};
}
export function checkWindow(row:TripItem,start:number,length:number){
 const window=recordedWindow(row);
 if(!window)return;
 const {deadline,first,last,prep,camera}=window;
 const end=start+length;
 if(start>first-prep||end<=last){
   return {issue:'「'+row.title+'」无法覆盖 '+clockLabel(start>first-prep?first:last)+' 的参考拍摄时点'+(prep?'及 '+prep+' 分钟准备时间':'')+'。请调整前后安排或核对新的通过时间。'};
 }
 if(end>deadline){
   const room=deadline-start;
   return {issue:'「'+row.title+'」的备注要求最迟 '+clockLabel(deadline)+' 离开，当前会晚 '+(end-deadline)+' 分钟。',
     shorten:camera&&Number.isFinite(first)&&room>=15&&deadline>last?room:undefined,deadline:clockLabel(deadline)};
 }
}
