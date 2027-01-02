import {useEffect,useId,useState,type CSSProperties,type ReactNode} from 'react';
import {blobFromBytes} from '../../../src/data/blobFromBytes';
import {desktopHost} from '../../../src/integration/desktop';
import type {TaskView} from '../../../src/data/projections/taskPreview';
import type {WorkDocument} from '../../../src/data/projections/noteResultFiles';
import {useFigureValue,type FigureMemory} from './useFigureValue';
import {InlineAttachmentPreview} from '../../../src/components/runtime/AttachmentPreview';
import {Icon} from '../../../src/components/ui/Icon';

export type Visual<K extends TaskView['kind']>={view:Extract<TaskView,{kind:K}>;full:boolean;lead:string;memory?:FigureMemory};

export function Headline({children}:{children:ReactNode}){
  return <div className="qtf-headline">{children}</div>;
}

export function Pager({count,index,select,unit}:{count:number;index:number;select:(i:number)=>void;unit:string}){
  if(count<2)return null;
  return <div className="qtf-pager">
    <button type="button" aria-label={'上一'+unit} onClick={()=>select((index+count-1)%count)}><Icon name="chevron-left" size={15}/></button>
    <output>{index+1} / {count}</output>
    <button type="button" aria-label={'下一'+unit} onClick={()=>select((index+1)%count)}><Icon name="chevron-right" size={15}/></button>
  </div>;
}

export function Seating({view,full,memory}:Visual<'seats'>){
  const {people,rooms}=view;
  const [trial,change]=useFigureValue(memory,'trial',people);
  const max=Math.max(people,...rooms.map(r=>r.capacity));
  const limit=max+Math.ceil(max/8);
  const available=rooms.filter(r=>r.capacity>=trial);
  return <>
    <Headline>{trial} 人，{!available.length?'单个场地都坐不下':available.length===rooms.length?'各场地都坐得下':
      available.length===1?<>只有<em>{available[0].name}</em>坐得下</>:<>有 <em>{available.length} 处</em>可选</>}</Headline>
    <div className="qtf-seats">{rooms.map(({name,capacity,detail},i)=>{
      const diff=capacity-trial;
      return <div key={i} className="qtf-room">
        <div><strong>{name}</strong><span>{capacity} 席</span></div>
        {limit<=120&&rooms.length<=2?<div className="qtf-dots" aria-hidden="true">
          {Array.from({length:full?limit:Math.max(max,trial)},(_,n)=><i key={n}
            data-seat={n<capacity?n<trial?'used':'free':n<trial?'missing':'none'}
            style={{'--tile':Math.floor(n/10)} as CSSProperties}/>)}
        </div>:<div className="qtf-meter" aria-hidden="true">
          <i style={{width:100*capacity/limit+'%'}}/><i style={{width:100*trial/limit+'%'}}/>
        </div>}
        <b data-short={diff<0||undefined}>{diff>0?'余 '+diff+' 席':diff?'差 '+(-diff)+' 席':'刚好坐满'}</b>
        {full&&detail&&<div className="qtf-caption">{detail}</div>}
      </div>;
    })}</div>
    {full&&<div className="qtf-trial">
      <label>试排人数<input type="range" value={trial} min={1} max={limit} step={1}
        onChange={e=>change(e.currentTarget.valueAsNumber)} aria-valuetext={trial+' 人'}/></label>
      <button type="button" onClick={()=>change(people)} disabled={trial===people}><Icon name="refresh" size={14}/>恢复 {people} 人</button>
    </div>}
  </>;
}

export function Trend({view,full,memory}:Visual<'chart'>){
  const {chart:{series,labels,type},unit}=view;
  const [which,setSeries]=useFigureValue(memory,'series',0);
  const {values,label}=series[which]??series[0];
  const [selected,choose]=useFigureValue(memory,'item',labels.length-1);
  const active=Math.min(selected,labels.length-1);
  const id=useId();
  const min=type==='bar'?Math.min(...values,0):Math.min(...values);
  const max=type==='bar'?Math.max(...values,0):Math.max(...values);
  const x=(i:number)=>24+i*372/(values.length-1);
  const y=(v:number)=>max===min?68:110-(v-min)/(max-min)*84;
  const line=values.map((v,i)=>(i?'L':'M')+x(i)+' '+y(v)).join(' ');
  const caption=labels[active]+' · '+values[active]+unit;
  const differences=values.slice(1).map((v,i)=>Number((v-values[i]).toPrecision(12)));
  const gain=Math.max(...differences);
  const peak=differences.indexOf(gain)+1;
  const change=active?differences[active-1]:0;
  const deltaUnit=unit==='%'?' 个百分点':unit;
  return <>
    <div className="qtf-measure">
      <Headline>{label} <em>{values[active]}{unit}</em></Headline>
      {full&&series.length>1?<select aria-label="选择指标" value={which} onChange={e=>setSeries(Number(e.target.value))}>
        {series.map((s,i)=><option value={i} key={i}>{s.label}</option>)}</select>:null}
      <output>{labels[active]}</output>
    </div>
    <div className="qtf-plot">
      <svg viewBox="0 0 420 146" role="img" aria-label={label+'，'+caption}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="100%">
          <stop offset="0" stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity=".018"/>
        </linearGradient></defs>
        {[26,68,110].map(v=><path key={v} d={'M24 '+v+' H396'} stroke="currentColor" strokeDasharray="3 4" opacity=".22"/>)}
        <g className="qtf-draw" key={which}>
          {type==='line'?<>
            <path d={line+' V116 H24 Z'} fill={'url(#'+id+')'}/>
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round"/>
            {values.length<=20&&values.map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r="3.2" fill="var(--qr-surface)" stroke="currentColor" strokeWidth="1.8"/>)}
          </>:values.map((v,i)=><path key={i} d={'M'+x(i)+' '+y(0)+' V'+y(v)} stroke="currentColor"
            strokeWidth={Math.min(25,280/values.length)} opacity={active===i?1:.48}/>)}
        </g>
        <g transform={'translate('+x(active)+','+y(values[active])+')'} fill="var(--qr-warning)">
          <path d={'M0 0V'+(117-y(values[active]))} stroke="currentColor" strokeDasharray="4 4" opacity=".55"/>
          <circle r="10" opacity=".14"/><circle r="5"/>
        </g>
        {values.map((v,i)=>{
          if(i!==0&&i!==values.length-1&&i!==active)return null;
          if(i!==active&&Math.abs(x(active)-x(i))<65)return null;
          const val=String(v)+unit;
          return val.length>10?null:<text key={i} x={x(i)} y={y(v)-13} textAnchor={i===0?'start':i===values.length-1?'end':'middle'}
            fill={i===active?'var(--qr-warning)':'currentColor'} fontWeight="600">{val}</text>;
        })}
      </svg>
      <div className="qtf-axis">{labels.map((name,i)=>i===0||i===labels.length-1||labels.length<=7?
        <span key={i} style={{left:x(i)/4.2+'%'}}>{name}</span>:null)}</div>
      {full&&<input type="range" min={0} max={values.length-1} value={active} aria-label="逐点查看数据" aria-valuetext={caption}
        onChange={e=>choose(e.currentTarget.valueAsNumber)}
        onPointerMove={e=>{
          if(e.pointerType!=='mouse')return;
          const bounds=e.currentTarget.getBoundingClientRect();
          const point=Math.round((e.clientX-bounds.left)/bounds.width*(labels.length-1));
          choose(Math.max(0,Math.min(labels.length-1,point)));
        }}/>}
    </div>
    {type==='line'&&<div className="qtf-measure qtf-stat">
      {full?<output>{active?'较上一项 '+(change>0?'+':'')+change+deltaUnit:'首条记录'}</output>:
        gain>0?<span>最大增量　{labels[peak]}　+{gain}{deltaUnit}</span>:null}
      {full&&gain>0&&<button type="button" className="qtf-minor" onClick={()=>choose(peak)}>定位最大增量<Icon name="chart" size={14}/></button>}
    </div>}
  </>;
}

// Use the same native, run-scoped file preview as a link in the receipt.
// A skim over a chip does not start I/O. Late and non-raster replies are ignored.
function Picture({file,full,active,choose,column}:{
  file:WorkDocument;full:boolean;active:boolean;choose?:()=>void;column:number;
}){
  const [src,set]=useState('');
  const [missing,fail]=useState(false);
  useEffect(()=>{
    let active=true,url='';
    const timer=window.setTimeout(async()=>{
      try{
        const result=await desktopHost()?.previewRunAttachment?.(file.runId,file.path);
        if(!active)return;
        if(result?.kind!=='image'||!/^image\/(?:png|jpeg|gif|webp)$/iu.test(result.mime)){fail(true);return}
        url=URL.createObjectURL(blobFromBytes(result.bytes,result.mime));
        set(url);
      }catch{if(active)fail(true)}
    },full?0:160);
    return ()=>{active=false;window.clearTimeout(timer);if(url)URL.revokeObjectURL(url)};
  },[file.runId,file.path,full]);
  const visible=src&&!missing;
  const cover=visible?<img src={src} alt={file.name} draggable={false} onError={()=>fail(true)}/>:
    <span><Icon name="picture" size={26}/><small>{missing?'无法预览':'载入中'}</small></span>;
  return <>
    {(!full||active)&&<div className="qtf-picture">
      {full?<InlineAttachmentPreview runId={file.runId} attachment={file} cover={cover}/>:cover}
    </div>}
    {full&&choose&&<button type="button" className="qtf-thumb" aria-pressed={active} aria-label={'查看图片 · '+file.name}
      style={{gridColumn:column}} onClick={choose}>
      {visible?<img src={src} alt="" draggable={false}/>:<Icon name="picture" size={16}/>}
    </button>}
  </>;
}

export function Gallery({view:{pictures},lead,full,memory}:Visual<'gallery'>){
  const [at,set]=useFigureValue(memory,'item',0);
  const index=Math.min(at,pictures.length-1),file=pictures[index];
  const first=full?Math.max(0,Math.min(index-1,pictures.length-3)):0;
  return <>
    <div className="qtf-measure">
      <Headline>{full?file.name:lead||<>本轮有 <em>{pictures.length} 张图片</em></>}</Headline>
      {full&&<Pager count={pictures.length} index={index} select={set} unit="张"/>}
    </div>
    <div className="qtf-gallery" data-count={Math.min(pictures.length,3)}>
      {pictures.slice(first,first+3).map((f,i)=><Picture key={JSON.stringify([f.runId,f.path])} file={f} full={full}
        active={first+i===index} column={i+2} choose={pictures.length>1?()=>set(first+i):undefined}/>)}
    </div>
  </>;
}
