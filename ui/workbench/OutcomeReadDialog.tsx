import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {outcomeReadStatus,type OutcomeMaterialPreview} from '../../src/data/outcomeGuide';
import './project-material-actions.css';
import './outcome-read.css';

export function OutcomeReadDialog({preview,close,submit}:{
  preview:OutcomeMaterialPreview;close:()=>void;submit:()=>void;
}) {
  const {files,hasText}=preview;
  const read=files.filter(file=>file.status==='read').length;
  const partial=files.filter(file=>file.status==='partial').length;
  const unread=files.length-read-partial;
  const ready=hasText||files.some(file=>file.text);
  return <ModalDialog className="qpm-dialog qor-review" aria-label="核对整理资料" onDismiss={close}>
    <header>
      <div><h2>核对整理资料</h2>
        <p>{[read>0&&read+' 份已读取',partial>0&&partial+' 份部分读取',unread>0&&unread+' 份未读'].filter(Boolean).join(' · ')}</p>
      </div>
      <DialogCloseButton label="关闭资料核对" onClick={close}/>
    </header>
    <div className="qpm-form-body">
      <div className="qor-files">
        {files.map(({name,status,text,sourceId},i)=>{
          const info=<>
            <strong>{name}</strong>
            <small data-read={status}>{outcomeReadStatus(status)}{text?' · '+text.length+' 字':''}</small>
          </>;
          return text?<details key={i}>
            <summary>{info}<span><span>查看正文</span><span>收起正文</span></span></summary>
            <div tabIndex={0} role="region" aria-label={name+' 的整理正文'}>{text}</div>
          </details>:<div key={i} data-source={sourceId}>{info}</div>;
        })}
      </div>
      {ready?<p>本次核对在本机完成。确认后，Agent 会收到文件名、已读取的文字、项目目标和本次整理的其他资料。未读文件只列名称。</p>
        :<p role="alert">没有可整理的正文。请检查原件，或先添加文字资料。</p>}
    </div>
    <footer>
      <button type="button" onClick={close}>{ready?'取消':'返回'}</button>
      {ready&&<button type="button" className="qr-primary-action" onClick={submit}>交给 Agent 整理</button>}
    </footer>
  </ModalDialog>;
}
