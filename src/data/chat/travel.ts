import {period,suggestBrief,type TripBrief} from '../tripBrief';
import {historySubject,referenceIntent} from './query';

/** Previous trips can inform the discussion. Only the new itinerary supplies booking conditions. */
export function chatTripBrief(text:string,current?:TripBrief,now=new Date()):TripBrief{
  const history=referenceIntent(text)?historySubject(text):'';
  const request=text.slice(history.length)
    .replace(/^(?:用来|用于|帮我|为我|为|然后|让我|给我|再|推荐|这次|下次|下一次|下回|规划|计划|打算|想要|最近在考虑的?|正在考虑的?|考虑的?|请你?|新(?:的)?|[，,。；;\s])*/u,'')
    .replace(/[《「“"」”》]/gu,'').trim();
  const next=suggestBrief(request,now);
  if(!current){
    const destination=next.destination
      .replace(/(?:提供|给)?(?:旅行)?(?:建议|参考|做准备|推荐|有什么.*|有哪些.*|该怎么.*).*$/u,'')
      .replace(/^(?:规划|下一次|下一|旅行|目的地|新的?|一趟|一次|一份|一些(?:新(?:的)?)?|几个(?:新(?:的)?)?|一个|出行|想法|几天|下次|自己|请|从前|帮我)+$/u,'').trim();
    return {...next,destination};
  }
  const people=request.match(/(?:同行人|人数)(?:修改|调整|改|换|设)?(?:成|为|是|到|[：:])\s*([^，。；,;]{1,40})/u)?.[1];
  const days=next.days??current.days;
  const start=next.start||current.start;
  const when=start?period(start,days||1):next.when||current.when;
  return {...current,start,days,when,companions:people||next.companions||current.companions};
}
