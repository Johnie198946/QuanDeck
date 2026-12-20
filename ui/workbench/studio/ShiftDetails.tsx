import {LaterTrain} from './LaterTrain';
import {searchKey} from '../../../src/data/nextDeparture';
import type {DayReview,ShiftOptions} from '../../../src/data/dayReflow';

export function ShiftDetails({review,options,change}:{review:DayReview;options:ShiftOptions;change:(value:ShiftOptions)=>void}){
 return <>
   {review.transfer&&<LaterTrain key={searchKey(review.transfer)} query={review.transfer} value={options.departure}
      onChange={departure=>change({...options,departure})}/>}
   {review.nearbyMeal&&<label className="qds-shift-choice"><input type="checkbox" aria-label="同步附近用餐" checked={!!options.moveMeal}
     onChange={e=>change({...options,moveMeal:e.target.checked})}/>{review.nearbyMeal}</label>}
   {review.crossings?.map(c=><div className="qds-transfer" key={c.direction}>
     <a href={c.url} target="_blank" rel="noreferrer" title="在 Google 地图查步行路线">{c.from.point.label} → {c.to.point.label} ↗</a>
     <label>{c.direction==='arriveWalk'?'到达前':'离开后'}步行<input aria-label={c.direction==='arriveWalk'?'到达前步行分钟':'离开后步行分钟'} type="number" min="0" step="1" placeholder="待定"
       value={c.minutes||''} onChange={e=>change({...options,[c.direction]:Number(e.target.value)})}/>分钟</label>
   </div>)}
   {!!review.crossings?.length&&<small>{review.slot?'步行已从停留中扣除，游览 '+review.slot.start+'–'+review.slot.end+' · '+review.slot.minutes+' 分钟':'点路线查步行时间，填入后从本次停留中扣除。'}</small>}
   {review.meal&&<label className="qds-shift-choice"><input type="checkbox" aria-label="延长用餐时间" checked={!!options.extendMeal}
     onChange={e=>change({...options,extendMeal:e.target.checked})}/>把空出的 {review.meal.minutes} 分钟留给「{review.meal.title}」</label>}
   {review.earlier&&<label className="qds-shift-choice"><input type="checkbox" aria-label="提前步行去车站" checked={!!options.earlierWalk}
     onChange={e=>change({...options,earlierWalk:e.target.checked})}/>把「{review.earlier.title}」提前到 {review.earlier.at}，留 {review.earlier.margin} 分钟上车</label>}
   {review.approach&&<label className="qds-shift-choice"><input type="checkbox" aria-label="就近安排步行" checked={!!options.laterWalk}
     onChange={e=>change({...options,laterWalk:e.target.checked})}/>把「{review.approach.title}」挪到 {review.approach.at}，少等 {review.approach.idle} 分钟，留 {review.approach.margin} 分钟上车</label>}
   {review.photo&&<label className="qds-shift-choice"><input type="checkbox" aria-label="保留拍摄时点" checked={!!options.keepPhotoWindow}
     onChange={e=>change({...options,keepPhotoWindow:e.target.checked})}/>保留拍摄时点，「{review.photo.title}」停留 {review.photo.minutes} 分钟，{review.photo.deadline} 离开</label>}
   {review.gate&&<label className="qds-shift-choice"><input type="checkbox" aria-label="保留进站时点" checked={!!options.keepGateTime}
     onChange={e=>change({...options,keepGateTime:e.target.checked})}/>保留 {review.gate.deadline} 进站时点，「{review.gate.title}」缩至 {review.gate.minutes} 分钟</label>}
   {review.wait&&<label className="qds-shift-choice"><input type="checkbox" aria-label="缩短空档" checked={!!options.shortenWait}
     onChange={e=>change({...options,shortenWait:e.target.checked})}/>缩短「{review.wait}」，尽量保留后面的时间</label>}
   {review.shifts.map(row=><div key={row.id}><span>{row.title}{row.minutes!==row.prior&&<small> · {row.prior} → {row.minutes} 分钟</small>}</span><time>{row.from} → {row.to}–{row.end}</time></div>)}
 </>
}
