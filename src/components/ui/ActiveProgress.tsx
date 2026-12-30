import './active-progress.css';

/** Render the reported amount for one active execution, never an estimated percentage. */
export function ActiveProgress({value, total, name, text, variant}:{
  value?:number; total?:number; name:string; text?:string; variant?:'bar' | 'ring';
}) {
  const known = value !== undefined && total !== undefined && Number.isFinite(value) && Number.isFinite(total)
    && total > 0 && value >= 0 && value <= total;
  const label = text || (known ? Math.round(value / total * 100) + '%' : '已开始执行');
  const progress = {
    role: 'progressbar',
    'aria-label': name+'的执行进度',
    'aria-valuetext': label,
    'aria-valuemin': known ? 0 : undefined,
    'aria-valuemax': known ? total : undefined,
    'aria-valuenow': known ? value : undefined,
  };
  if (variant === 'ring') {
    return <svg className="qd-active-ring" {...progress} data-known={known} viewBox="0 0 34 34" width="34" height="34" fill="none" strokeWidth="2">
      <circle cx="17" cy="17" r="15.5" stroke="var(--qd-blue-line)"/>
      <circle cx="17" cy="17" r="15.5" stroke={known && value === 0 ? 'none' : 'currentColor'} pathLength="100" transform="rotate(-90 17 17)"
        strokeLinecap="round" strokeDasharray={known ? 100 : '24 26'}
        strokeDashoffset={known ? 100 - value / total * 100 : 0}/>
    </svg>;
  }
  return <span className="qd-active-progress" data-known={known} data-moving={!known || value < total}>
    <span className="qd-active-track" {...progress}>
      <span className="qd-active-fill" style={known ? {width:(value / total * 100)+'%'} : undefined}/>
    </span>
    <span className="qd-active-amount">{label}</span>
  </span>;
}
