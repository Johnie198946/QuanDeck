import {useId,useState} from 'react';
import type {ActivityModule} from '../../data/activityReview';
import {activitySeries,ribbonPlot,type MonthUsage} from './activitySeries';
import './activity-ribbon.css';

function duration(seconds:number) {
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
  return [hours&&hours+' 小时',minutes&&minutes+' 分',seconds%60&&seconds%60+' 秒'].filter(Boolean).join(' ')||'0 秒';
}
const stamp=(date:string)=>Number(date.slice(5,7))+' 月 '+Number(date.slice(-2))+' 日';

export function ActivityRibbon({usage,modules}:{usage:MonthUsage;modules:ActivityModule[]}) {
  const series=activitySeries(usage,modules);
  const [chosen,choose]=useState<string>();
  const fill=useId();
  if(!series.length) return null;
  const last=series.length-1;
  const found=series.findIndex(day=>day.date===chosen);
  const index=found===-1?last:found;
  const {date,record}=series[index];
  const {points,runs}=ribbonPlot(series);
  const value=record?duration(record.seconds):'当天没有记录';
  const clicks=record?record.clicks+' 次点击':'';
  return <div className="qr-activity-ribbon">
    <div className="qr-ribbon-readout" aria-hidden="true">
      <span>前台活跃时长</span><span>{stamp(date)}</span>
      <strong key={date}>{value}</strong><span>{clicks}</span>
    </div>
    <div className="qr-ribbon-track">
      <div className="qr-ribbon-plot" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
          <defs><linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".2"/><stop offset="1" stopColor="currentColor" stopOpacity=".015"/>
          </linearGradient></defs>
          {runs.map(({path,start,end})=>start===end?null:<g key={start}>
            <path d={path+' V94 H'+start+' Z'} fill={'url(#'+fill+')'}/>
            <path d={path} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
          </g>)}
        </svg>
        {points.map((point,i)=>point&&<i key={i} style={{left:point.x+'%',top:point.y+'%'}}/>)}
        <span className="qr-ribbon-cursor" style={{left:100*index/last+'%'}}>
          {points[index]&&<i style={{top:points[index].y+'%'}}/>}
        </span>
      </div>
      <input type="range" min={0} max={last} step={1} value={index} aria-label="每日前台活跃时长"
        aria-valuetext={[stamp(date),value,clicks].filter(Boolean).join('，')}
        onChange={event=>choose(series[event.currentTarget.valueAsNumber].date)}
        onPointerMove={event=>{
          if(event.pointerType!=='mouse'||event.buttons!==0) return;
          const rect=event.currentTarget.getBoundingClientRect();
          const slot=Math.round((event.clientX-rect.left-8)/Math.max(1,rect.width-16)*last);
          choose(series[Math.max(0,Math.min(last,slot))].date);
        }}/>
    </div>
    <div className="qr-ribbon-dates" aria-hidden="true">
      <span>{stamp(series[0].date)}</span><span>{stamp(series[last].date)}</span>
    </div>
  </div>;
}
