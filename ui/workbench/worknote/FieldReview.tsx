import {I} from './common';
import type {WorkField} from '../../../src/data/workNote';
import type {SentenceReview} from '../../../src/components/knowledge/SentenceCard';
import './field-review.css';

type Review={
 field:WorkField;locked:boolean;applied:boolean;
 keep:()=>void;approve:()=>void;undo?:()=>void;
};

// Only the right-hand paper mounts this review. The existing conversation
// can use the same pending anchor for a cell, a stop, or a full proposal.
export function fieldReview({field,locked,applied,keep,approve,undo}:Review):SentenceReview{
 const {key,value,before,label}=field;
 const time=key.startsWith('time:');
 const name=key.startsWith('cell:0:')||/^part:\d+:-1:/.test(key);
 const state=applied?'applied':'pending';
 const anchor={id:applied?undefined:'pending','data-field-target':state,'aria-label':label};
 const display=<span {...anchor} className="fieldValue">
    {!applied&&<><del>{before||'空白'}</del><span aria-hidden> → </span></>}
    <strong>{value}</strong></span>;
 const controls=<span {...(time?anchor:{})} className="fieldActions" role="group" aria-label={label+' · '+(applied?'已采用':'修改建议')}>
   {applied?<><span role="status">已采用</span>
     {undo&&<button type="button" disabled={locked} className="flat" onClick={undo}>撤销</button>}
   </>:<>
     {time&&<strong>建议改到 {value}</strong>}
     <button type="button" disabled={locked} className="flat" onClick={keep}>{time?'保留原时间':name?'保留原名':'保留原值'}</button>
     <button type="button" disabled={locked} className="primary" onClick={approve}><I n="check" size={14}/>采用</button>
   </>}
 </span>;
 return {key,applied,display,controls};
}
export function ExpiredField({close,message}:{close:()=>void;message:string}){
 return <div className="expiredField" id="pending" role="status">
   <span>{message}，请按最新正文重新生成建议。</span>
   <button type="button" className="flat" onClick={close}>保留原文</button>
 </div>;
}
