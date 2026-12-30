import {referenceTrip,durationText} from '../../../desktop/app/travel-timing.mjs';
import {clockMinutes,arrivalLabel,pendingArrival} from '../../../src/data/travelTime';
import type {TripItem} from '../../../src/data/tripPlan';
import {timingEndpoint} from '../../../src/data/tripAtlas';
import {boardingAdvice} from '../../../src/data/tripTimetable';
import {Icon} from '../../../src/components/ui/Icon';
import {useStudio} from './context';
import {ServiceLabel} from './ServiceLabel';

export function VisitClock({item,position}:{item:TripItem;position:number}){
  const time=item.visitTime,ride=item.journey&&item.journey.mode!=='visit';
  if(!time)return <span className="qds-visit-clock" data-free><span>第 {position} 站</span><small>时间待定</small></span>;
  return <span className="qds-visit-clock" data-moving={ride||undefined}>
    <time dateTime={time.start}><span>{ride?'出发':'抵达'}</span>{time.start}</time>
    <time dateTime={pendingArrival(item)?undefined:arrivalLabel(item)}><span>{ride?'抵达':'离开'}</span>{arrivalLabel(item)}</time>
  </span>;
}

export function VisitLength({item,main}:{item:TripItem;main?:boolean}){
  const time=item.visitTime,ride=item.journey&&item.journey.mode!=='visit';
  if(!time||pendingArrival(item))return null;
  const suggested=item.reviewTime||ride&&item.journey?.basis==='plan'&&!item.confirmedBooking;
  return <span className="qds-visit-length">
    <Icon name="clock" size={12}/>{suggested&&'建议'}{ride?'在途 ':'停留 '}{durationText(time.minutes)}
    {main&&<span className="qds-main-stop">重点</span>}
  </span>;
}

export function BetweenStops({before,item}:{before:TripItem;item:TripItem}){
  const {places,services}=useStudio();
  if(!before.visitTime||!item.visitTime||pendingArrival(before))return null;
  const gap=clockMinutes(item.visitTime.start)-clockMinutes(before.visitTime.start)-before.visitTime.minutes;
  if(!Number.isFinite(gap)||gap<0)return null;
  const from=places.find(p=>p.key===before.journey?.placeKey),to=places.find(p=>p.key===item.journey?.placeKey);
  const path=from&&to&&!before.reviewAddress&&!item.reviewAddress&&referenceTrip(timingEndpoint(from),timingEndpoint(to));
  const service=services?.get(item.id);
  return <span className="qds-visit-gap">{service?<ServiceLabel result={service}/>:path?path.text:'间隔 '+durationText(gap)}</span>;
}

export function DepartureNote({item,index,previous}:{item:TripItem;index:number;previous?:TripItem}){
  const {services,pace}=useStudio();
  const result=services?.get(item.id);
  const notice=pace?.days[index]?.notice;
  const arrive=notice?.issue==='connection'&&notice.id===item.id?undefined:boardingAdvice(item,previous);
  if(!result&&!arrive)return null;
  return <div className="qds-departure-note">
    {arrive&&<span>{arrive}</span>}
    {result&&<ServiceLabel result={result}/>}
  </div>;
}
