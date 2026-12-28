import {useId,type RefObject} from 'react';
import type {Snapshot} from '../../../src/data/types';
import {WorkLinkPicker,projectOptions} from '../WorkLinkPicker';
import {I} from './common';

export function ProjectBranch(){
 return <svg className="projectBranch" width="18" height="24" viewBox="0 0 18 24" aria-hidden="true" fill="none">
   <path d="M2 0v5q0 7 7 7h7" pathLength="1" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round"/>
 </svg>;
}

// The form lives at the insertion point. Its only primary action lives in
// the dialog footer, the same place as the ordinary confirmation.
export function ProjectEntry({id,entry,inline,projects,parent,under,title,edit,busy,error,submit,cancel}:{
 id:string;entry:RefObject<HTMLFormElement|null>;inline:boolean;projects:Snapshot[];parent:string;
 under:(parent:string)=>void;title:string;edit:(v:string)=>void;busy:boolean;error:string;submit:()=>void;cancel:()=>void;
}){
 const hint=useId();
 const label=inline?'子项目名称':'新项目名称';
 return <form id={id} ref={entry} className="projectEntry" data-child={inline||undefined} aria-busy={busy}
   onSubmit={e=>{e.preventDefault();if(title.trim()&&!busy)submit()}}
   onKeyDown={e=>{
     if(e.nativeEvent.isComposing||e.keyCode===229){
       if(e.key==='Enter'||e.key==='Escape')e.preventDefault();
     }else if(e.key==='Escape'){e.preventDefault();cancel()}
   }}>
   <div className="projectLine">
     {inline&&<ProjectBranch/>}
     <div className="projectField">
       <I n="folder"/>
       <input aria-label={label} autoFocus autoComplete="off" maxLength={80} value={title} readOnly={busy}
         placeholder={parent?'子项目名称':'项目名称'} aria-invalid={!!error} aria-describedby={error?hint:undefined}
         onChange={e=>edit(e.target.value)}/>
       <svg className="projectReturn" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none">
         <path d="M13 3v5a2 2 0 0 1-2 2H3m3-3-3 3 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
       </svg>
     </div>
   </div>
   {error&&<p id={hint} className="warn" role="alert">{error}</p>}
   {!inline&&<WorkLinkPicker value={parent} label="上级项目" onChange={under} disabled={busy} icon="folder"
     placeholder="选择上级项目" search="搜索项目"
     items={[{id:'',title:'创建独立项目'},...projectOptions(projects.filter(s=>!s.project.deletedAt))]}/>}
 </form>
}
