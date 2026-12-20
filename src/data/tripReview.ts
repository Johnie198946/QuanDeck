import {clockMinutes} from './travelTime';
import type {StudioResult} from './travelStudio';

// Earlier agents audited the whole reply (including the backup) for words
// such as "cancelled". Re-evaluate only the ambiguous low-level messages.
// Keep the original review, including its history, in the source record.
export function remainingReview(result?:StudioResult){
  if(!result?.review)return [];
  return result.review.left.filter(issue=>{
    const events=result.shape.days[issue.day-1]?.events;
    if(!events?.length)return true;
    if(issue.kind==='holiday'&&!issue.why.startsWith('「')){
      const trips=events.filter(e=>e[2]==='bus');
      const rule=/(?:周日|日曜|节假日|祝日|周末|土日)/u;
      const closed=/停运|休運|運休|运休|不运行|停驶|仅工作日/u;
      if(trips.some(e=>closed.test(e[6])||rule.test(e[11])&&closed.test(e[11])))return true;
      return !trips.some(e=>rule.test(e[6])&&/运营|运行|开行/.test(e[6])&&closed.test(e[11]));
    }
    if(issue.kind!=='passage'||issue.level>4||!issue.why.includes('缺实拍参考时刻'))return true;
    const matches=events.filter(e=>issue.why.startsWith('「'+e[3]+'」'));
    if(matches.length!==1)return true;
    const [start,end,,,,,detail]=matches[0];
    if(/(?:本|此)段不拍(?:摄)?(?:列车|火车)/u.test(detail)&&!/架机|过桥/.test(detail))return false;
    const time=detail.match(/(\d{1,2}[:：]\d\d)\s*(?:经过|通过)[\p{Script=Han}々ヶ]{0,9}(?:铁路桥|鉄道橋|景观段|景觀段|桥梁|橋梁|大桥|拱桥|铁桥|鉄橋)/u);
    if(!time||/不拍|取消|作废|不采用|放弃/u.test(detail))return true;
    const at=clockMinutes(time[1].replace('：',':').padStart(5,'0'));
    return !(at>=clockMinutes(start)+15&&at<clockMinutes(end));
  });
}
