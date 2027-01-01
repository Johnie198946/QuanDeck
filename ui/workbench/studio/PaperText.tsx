import {useLayoutEffect,useRef} from 'react';
import {writePaperField,type PaperField} from '../../../src/data/studioStore';
import {message,useStudio} from './context';

// Keep the DOM node stable while the caret, an IME or a quotation owns it.
export function PaperText({field,value,source=value,label,hint}:{field:PaperField;value:string;source?:string;label:string;hint?:string}){
  const {note,notify}=useStudio();
  const node=useRef<HTMLSpanElement>(null),base=useRef({note,value,source});
  const multiline=field==='preface';
  useLayoutEffect(()=>{
    const element=node.current;
    if(!element||document.activeElement===element||element.dataset.conflict)return;
    if(element.innerText!==value)element.textContent=value;
    base.current={note,value,source};
  },[note,value,source]);
  return <span ref={node} className="qds-paper-input" role="textbox" contentEditable="plaintext-only"
    aria-label={label} spellCheck={false} data-placeholder={hint||label} aria-placeholder={hint} aria-multiline={multiline}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.keyCode===229)return;
      if(e.key==='Escape'){
        e.stopPropagation();e.preventDefault();
        base.current={note,value,source};delete e.currentTarget.dataset.conflict;
        e.currentTarget.textContent=value;
        e.currentTarget.blur();
      }else if(e.key==='Enter'&&(!multiline||e.metaKey||e.ctrlKey)){
        e.preventDefault();e.currentTarget.blur();
      }
    }}
    onBlur={e=>{
      const target=e.currentTarget,was=base.current;
      const raw=target.innerText.trim();
      const next=multiline?raw:raw.replace(/[\r\n]+/g,' ');
      if(next===was.value||!next&&field==='title'){
        delete target.dataset.conflict;
        target.textContent=value;
        base.current={note,value,source};
        return;
      }
      if(!multiline&&next.length>Math.max(120,was.value.length)){
        target.dataset.conflict='1';notify('标题最多 120 字，请精简后保存。',true);return;
      }
      target.textContent=next;
      void writePaperField(was.note,field,was.source,next).then(saved=>{
        if(!target.isConnected)return;
        delete target.dataset.conflict;
        base.current={note:saved,value:next,source:next};
      },error=>{
        if(target.isConnected){target.dataset.conflict='1';target.textContent=next}
        notify(message(error),true);
      });
    }}/>;
}
