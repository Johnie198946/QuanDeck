import './active-progress.css';

/** Render the reported amount for one active execution, never an estimated percentage. */
export function ActiveProgress({value, total, name, text}:{
  value?:number; total?:number; name:string; text?:string;
}) {
  const known = value !== undefined && total !== undefined && Number.isFinite(value) && Number.isFinite(total)
    && total > 0 && value >= 0 && value <= total;
  const label = known ? (text || Math.round(value / total * 100) + '%') : '进度待回报';
  return <span className="qd-active-progress" data-known={known} data-moving={!known || value < total}>
    <span className="qd-active-track" role="progressbar" aria-label={name+'的执行进度'} aria-valuetext={label}
      aria-valuemin={known ? 0 : undefined} aria-valuemax={known ? total : undefined} aria-valuenow={known ? value : undefined}>
      <span className="qd-active-fill" style={known ? {width:(value / total * 100)+'%'} : undefined}/>
    </span>
    <span className="qd-active-amount">{label}</span>
  </span>;
}
