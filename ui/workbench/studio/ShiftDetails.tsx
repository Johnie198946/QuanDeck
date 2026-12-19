import type {DayReview,ShiftOptions} from '../../../src/data/dayReflow';

export function ShiftDetails({review,options,change}:{review:DayReview;options:ShiftOptions;change:(value:ShiftOptions)=>void}){
 return <>
   {review.meal&&<label className="qds-shift-choice"><input type="checkbox" aria-label="延长用餐时间" checked={!!options.extendMeal}
     onChange={e=>change({...options,extendMeal:e.target.checked})}/>把空出的 {review.meal.minutes} 分钟留给「{review.meal.title}」</label>}
   {review.approach&&<label className="qds-shift-choice"><input type="checkbox" aria-label="就近安排步行" checked={!!options.laterWalk}
     onChange={e=>change({...options,laterWalk:e.target.checked})}/>把「{review.approach.title}」挪到 {review.approach.at}，少等 {review.approach.idle} 分钟，留 {review.approach.margin} 分钟上车</label>}
   {review.wait&&<label className="qds-shift-choice"><input type="checkbox" aria-label="缩短空档" checked={!!options.shortenWait}
     onChange={e=>change({...options,shortenWait:e.target.checked})}/>缩短「{review.wait}」，尽量保留后面的时间</label>}
   {review.shifts.map(row=><div key={row.id}><span>{row.title}{row.minutes!==row.prior&&<small> · {row.prior} → {row.minutes} 分钟</small>}</span><time>{row.from} → {row.to}–{row.end}</time></div>)}
 </>
}
