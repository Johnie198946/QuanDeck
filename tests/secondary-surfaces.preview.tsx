import {StrictMode, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {DialogCloseButton, ModalDialog} from '../src/components/ui/ModalDialog';
import {ConfirmDialog} from '../src/components/ui/ConfirmDialog';
import {Popover} from '../src/components/ui/Popover';
import '../src/index.css';
import '../ui/workbench/design.css';
import '../ui/workbench/component-surfaces.css';
import '../src/components/ui/secondary-surfaces.css';

function Fixture() {
  const [open,show]=useState(false);
  const [menu,toggle]=useState(false);
  const [confirm,ask]=useState(false);
  const [busy,lock]=useState(false);
  const [full,expand]=useState(false);
  const [removed,remove]=useState(false);
  const start=useRef<HTMLButtonElement>(null);
  return <main>
    <button type="button" onClick={()=>show(true)}>编辑记录</button>
    <ModalDialog className="qd-discussion-dialog" aria-label="编辑记录" open={open}
      onDismiss={()=>show(false)} dismissOnBackdrop initialFocus="input">
      <header><h2>编辑记录</h2><DialogCloseButton label="关闭记录" onClick={()=>show(false)}/></header>
      <input aria-label="草稿" />
      <button type="button" onClick={()=>toggle(!menu)}>选项</button>
      <Popover label="排版" open={menu} onClose={()=>toggle(false)}>
        <button type="button">正文</button>
      </Popover>
      <button type="button" onClick={()=>ask(true)}>移除附件</button>
      {confirm && createPortal(<ConfirmDialog destructive="discard" title="移除附件？"
        subject={'资料'.repeat(18)+'.pdf'} text="已开始的会话仍保留这个附件。"
        confirmLabel="移除" busy={busy} onClose={()=>ask(false)} onConfirm={()=>remove(true)}>
        <label><input type="checkbox" checked={busy} onChange={event=>lock(event.target.checked)}/>正在保存</label>
      </ConfirmDialog>,document.body)}
    </ModalDialog>
    {full ? <ModalDialog aria-label="阅读" className="qd-discussion-dialog" returnFocus={start}
      onDismiss={()=>expand(false)}><button type="button" onClick={()=>expand(false)}>收起</button></ModalDialog> :
      <button type="button" ref={start} onClick={()=>expand(true)}>展开文档</button>}
    {removed && <div role="alert">误操作</div>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Fixture/></StrictMode>);
