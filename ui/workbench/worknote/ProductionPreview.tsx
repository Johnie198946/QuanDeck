import { LoadingState } from '../../../src/components/ui/LoadingState';
import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {HtmlPreview} from '../../../src/components/runtime/HtmlPreview';
import {HtmlAnnotationContext,HtmlAnnotationChips} from '../../../src/components/runtime/HtmlAnnotationContext';
import {type HtmlAnnotation} from '../../../src/data/htmlAnnotationFeedback';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {currentApproval,currentProduction,feedbackRemarks} from '../../../src/data/workProduction';
import {archiveCopy,reopenCopy,updateProofMark} from '../../../src/data/workProductionStore';
import {markdownProof} from './ArchivedPreview';
import {readPaper} from '../../../src/data/workPaper';
import {generalReview} from '../../../src/data/workEditions';
import type {ChatDraft} from './Chat';
import {message} from './Projects';
import {desktopHost} from '../../../src/integration/desktop';
import {saveProjectDocument} from '../../../src/integration/projectDocuments';

export type ProductionReview={changed:(note:KnowledgeNote)=>void;ask:(value:ChatDraft)=>void};
export function ProductionPreview({note,html,markdown,ready,status,close,review}:{
  note:KnowledgeNote;html:string;markdown:string;ready:boolean;status:string;close:()=>void;review:ProductionReview;
}){
  const {api,toast}=useWorkdeck();
  const [copy,update]=useState(note),[busy,wait]=useState(false),[error,warn]=useState('');
  const lock=useRef(false);
  const proof=currentApproval(copy)!,plan=currentProduction(copy.studio?.work)!;
  const md=plan.brief.format==='md',marks=proof.marks;
  const text=md?markdown:html;
  const preview=md?markdownProof(markdown):html;
  const run=async(work:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;wait(true);warn('');
    try{await work()}catch(e){warn(message(e))}finally{lock.current=false;wait(false)}
  };
  const annotate=(mark:HtmlAnnotation|string)=>void run(async()=>{
    const saved=await updateProofMark(copy,mark);update(saved);review.changed(saved);
  });
  const back=(send:boolean)=>void run(async()=>{
    const saved=await reopenCopy(copy);
    review.changed(saved);close();
    if(!send)return;
    const remarks=feedbackRemarks(marks,readPaper(saved).blocks);
    if(remarks)review.ask({text:generalReview,remarks});
    else review.ask({action:'talk',decision:{reuse:false},text:'请逐条分析刚才的成品批注，给出修改意见和理由。引用可能跨段或涉及图表，请先定位并核对。',feedback:proof.id});
  });
  const finish=()=>void run(async()=>{
    let name = '';
    const saved=await archiveCopy(api,copy,text,file=>{name=file.name;});
    review.changed(saved);close();
    if(!name || !desktopHost()?.saveProjectDocument) {
      toast('已归档到本篇笔记，可在归档版本中下载。');
      return;
    }
    try {
      const path=await saveProjectDocument({projectId:saved.studio?.work?.owner?.project,
        title:name.slice(0,name.lastIndexOf('.')),format:plan.brief.format,text});
      toast('已归档并保存到 '+path);
    }catch(error){
      toast('笔记已归档，文件副本保存失败。'+message(error)+' 可从归档版本重新下载。','error');
    }
  });
  return createPortal(<ModalDialog className="qdw-publication qdw-proof" aria-label="成品校对" busy={busy} onDismiss={close}>
    <HtmlAnnotationContext.Provider value={{marks,add:annotate,remove:annotate,readOnly:busy||!ready}}>
      <header><strong>{md?'Markdown':'HTML'} · 成品校对</strong>
        <span role="status">{md?'选中文字可批注':status+' · 选中文字可批注'}</span>
        <DialogCloseButton label="返回工作笔记" disabled={busy} onClick={close}/></header>
      <div className="qdw-proof-content">
        {ready?<HtmlPreview staticFigures html={preview} artifactId={proof.id} name={copy.title}/>:<LoadingState>正在准备成品</LoadingState>}
      </div>
      <footer>
        {error&&<p role="alert">{error}</p>}
        <HtmlAnnotationChips disabled={busy}/>
        <div>
          <button type="button" disabled={busy} onClick={()=>back(false)}>返回修改文案</button>
          {!!marks.length?<button type="button" className="qr-primary-action" disabled={busy} onClick={()=>back(true)}>
            请 Agent 核对 {marks.length} 处批注</button>:
          <button type="button" disabled={busy||!ready} className="qr-primary-action" onClick={finish}>
            确认成品并归档</button>}
        </div>
      </footer>
    </HtmlAnnotationContext.Provider>
  </ModalDialog>,document.body);
}
