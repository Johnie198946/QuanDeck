import './note-results.css';

import {useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../../src/components/ui/Icon';
import {AttachmentActions,type FilePreviewActions} from '../../../src/components/runtime/AttachmentActions';
import {InlineAttachmentPreview} from '../../../src/components/runtime/AttachmentPreview';
import {HomeTaskDialog} from '../../../src/components/homepage/HomeTaskDialog';
import type {FollowUpDraft} from '../../../src/components/projects/TaskFollowUpSource';
import {taskReplyHistory} from '../../../src/data/projections/taskReplyHistory';
import {pageGraphic} from '../../../src/data/pageGraphics';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {NoteWorkRow} from '../../../src/data/projections/noteWork';
import type {Snapshot} from '../../../src/data/types';
import type {TaskDraftFocus} from '../ProjectSpaceTaskComposer';
import {WorkExcerptDialog} from '../WorkExcerptDialog';
import {PageReply,usePageReplyActions} from './PageReply';
import type {PageOrigin} from '../../../src/data/notePages';
import {Choices} from './StudioTools';
import {usePageBook} from './useNotePages';

export function ReplyFiles({row,compact}:{row:NoteWorkRow;compact?:boolean}){
  if(!row.files?.length)return null;
  const files=<div className="qn-work-files" aria-label="任务附件">{row.files.map(file=>
    <span key={file.runId+':'+file.path} title={file.name}>
      <small className="qnr-filetype" aria-hidden="true">{file.path.split('.').at(-1)?.toUpperCase()}</small>
      <InlineAttachmentPreview runId={file.runId} attachment={file}/>
      {file.member&&<small>{file.member}</small>}
    </span>)}</div>;
  return compact&&row.files.length>2?<details className="qn-reply-files">
    <summary><Icon name="attachment" size={15}/>{row.files.length} 个附件<Icon name="chevron-down" size={14}/></summary>
    {files}
  </details>:files;
}

function ReaderUse({text,from,pick}:{text:string;from:PageOrigin;pick?:()=>void}){
  const options=usePageReplyActions({text,from});
  if(pick)options.unshift({name:'选段写入',icon:'plus',run:pick});
  if(!options.length)return null;
  if(options.length===1){
    const action=options[0];
    return <button className="qr-primary-action" type="button" onClick={action.run}>
      <Icon name={action.icon} size={15}/>{action.name}
    </button>;
  }
  return <Choices up name="使用回复" button="qr-primary-action" options={options}
    trigger={<>使用回复<Icon name="chevron-down" size={14}/></>}/>;
}

export function ResultActions({project,row,closed,children,focusDraft,readerTools,askButton}:{
  readerTools?:HTMLElement|null;askButton:React.RefObject<HTMLButtonElement|null>;
  project:Snapshot;row:NoteWorkRow;closed:boolean;children:ReactNode;focusDraft:React.RefObject<TaskDraftFocus|null>;
}){
  const {refreshProjects,toast}=useWorkdeck();
  const book=usePageBook();
  const [picking,pick]=useState(false);
  const [follow,open]=useState<FollowUpDraft>();
  const [title,seed]=useState('');
  const previous=useRef(row.latest?.id);
  const latest=row.latest!;
  const from={receiptId:latest.id,projectId:latest.projectId,taskId:row.taskId};
  const task=project.tasks[row.taskId];
  function continueTask(prefix=''){
    if(previous.current!==latest.id){toast('请重新打开最新回复。','error');return}
    if(!closed&&focusDraft.current){focusDraft.current(prefix);return}
    const reply=taskReplyHistory(project,row.taskId,latest.itemId).find(item=>
      item.sessionId===latest.replyTurn?.sessionId&&item.roundId===latest.replyTurn?.roundId&&item.runId===latest.replyTurn?.runId);
    seed(prefix);
    open({taskId:row.taskId,itemId:latest.itemId,title:row.heading??row.title,subprojectId:task.subprojectId,reply});
  }
  const actions:FilePreviewActions={
    files:row.files,ask:continueTask,
    outline:book?.enabled&&row.material?(file,slides,version)=>{
      book.open({kind:'outline',text:row.material!.text,from,deck:{file,slides,version}});
    }:undefined,
    graphic:book?.enabled?data=>{
      const g=data.kind==='image'&&pageGraphic(new TextDecoder().decode(data.bytes),data.name);
      if(g)book.open({kind:'graphics',initial:g});
    }:undefined,
  };
  const tools=<div className="qnr-actions" role="group" aria-label="使用这条结果">
      <button type="button" ref={askButton} onClick={()=>continueTask()}><Icon name="reply" size={14}/>{closed?'接着做':'继续追问'}</button>
      {row.material&&(readerTools?
        <ReaderUse text={row.material.text} from={from} pick={!book?.page?()=>pick(true):undefined}/>:
        <>
          {!book?.page&&<button type="button" onClick={()=>pick(true)}><Icon name="plus" size={14}/>选段写入</button>}
          <PageReply text={row.material.text} from={from}/>
        </>)}
    </div>;
  return <AttachmentActions.Provider value={actions}>
    {readerTools===undefined?tools:readerTools&&createPortal(tools,readerTools)}
    {children}
    {picking&&<WorkExcerptDialog snapshot={project} rows={[row]} pickOnly onClose={()=>pick(false)}/>}
    {follow&&createPortal(<HomeTaskDialog projects={[project]} initialProject={project.project.id} projectLocked followUp={follow}
      initialTitle={title} onClose={()=>open(undefined)} onCreated={()=>{
        open(undefined);
        void refreshProjects().then(()=>toast('已关联后续任务，可在本篇查看。'),()=>toast('任务已创建，列表尚未同步。','error'));
      }}/>,document.body)}
  </AttachmentActions.Provider>;
}
