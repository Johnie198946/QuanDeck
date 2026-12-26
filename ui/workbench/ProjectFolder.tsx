import {memo,useId} from 'react';
import {projectFolderColor} from './projectCoverColors';
import './project-folder.css';

// The translucent flap is clipped in relative coordinates so its edge and
// backing blur match even when a folder moves between grid, list and title.
const flap="M0 25C0 11.1929 11.1929 0 25 0H136.084C143.044 0 149.689 2.90139 154.42 8.00608L178.08 33.5343C182.811 38.639 189.456 41.5404 196.416 41.5404H296C309.807 41.5404 321 52.7333 321 66.5404V216C321 229.807 309.807 241 296 241H25C11.1929 241 0 229.807 0 216V25Z";
const sheets=[1,2,3] as const;
const lines=[59,80,101,122,143,164] as const;

export const ProjectFolder=memo(function ProjectFolder({id,cover,color,complete=false}:{
  id:string;cover?:string;color?:string;complete?:boolean;
}){
  const clip='qdesk-cut-'+useId().replace(/:/g,'');
  const tone=projectFolderColor(id,color);
  return <i aria-hidden="true" data-slot="folder" className="qdesk-folder" style={{color:tone}}>
    <i className="qpf-back"/>
    {sheets.map(index=><i key={index} data-page={index} className="qpf-sheet" data-slot="folder-card">
      {index===3&&cover?<img alt="" draggable={false} src={cover}/>:<svg viewBox="0 0 164 214" fill="currentColor">
        <rect x="15" y="27" width="132" height="12" rx="6"/>
        {lines.map(line=><path key={line} stroke="currentColor" d={'M18 '+line+'h55m18 0h55'} strokeLinecap="round" strokeWidth="6"/>)}
      </svg>}
    </i>)}
    <i className="qpf-front">
      <i className="qpf-glass" style={{clipPath:'url(#'+clip+')'}}/>
      <svg viewBox="0 0 321 241" fill="none">
        <defs><clipPath id={clip} clipPathUnits="objectBoundingBox"><path d={flap} transform="scale(.003115265 .004149378)"/></clipPath></defs>
        <path d={flap} stroke="var(--qpf-rim)" strokeWidth="3" fill="var(--qpf-panel)" fillOpacity=".46"/>
        {complete&&<path d="m227 161 14 14 31-33" stroke="var(--qr-surface)" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round"/>}
      </svg>
      {cover&&<img className="qpf-photo" alt="" src={cover} draggable={false}/>}
    </i>
  </i>;
});
