import {useMemo,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import type {Snapshot} from '../../src/data/types';
import {projectWriting} from '../../src/data/projections/projectWriting';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';

export function ProjectDocuments({snapshot,open}:{snapshot:Snapshot;open:(id:string)=>void}){
 const {library}=useKnowledgeLibrary(),[all,toggle]=useState(false);
 const items=useMemo(()=>projectWriting(snapshot,library.notes),[snapshot,library.notes]);
 if(!items.length)return null;
 return <section className="qr-pd-docs" aria-label="项目文档">
   <header><h3>项目文档 <small>{items.length}</small></h3>
    {items.length>3&&<button type="button" aria-expanded={all} onClick={()=>toggle(!all)}>{all?'收起':'查看全部'}</button>}
   </header>
   <div>{items.slice(0,all?undefined:3).map(doc=>
    <button type="button" data-kind={doc.kind} key={doc.id} title={doc.title} aria-label={'打开项目文档 '+doc.title} onClick={()=>open(doc.id)}>
      <i><Icon name={doc.kind==='travel'?'map':doc.kind==='management'?'check-square':doc.kind==='briefing'?'grid':doc.kind==='note'?'pencil':'document'} size={19}/></i>
      <span><small>{[doc.sub,doc.label,doc.pending&&'待采纳'].filter(Boolean).join(' · ')}</small><strong>{doc.title}</strong></span><Icon name="chevron-right" size={14}/>
    </button>)}</div>
 </section>;
}
