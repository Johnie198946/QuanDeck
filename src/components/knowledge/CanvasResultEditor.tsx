import { useState } from 'react';
import { CanvasResultContent, type ResultCard } from './CanvasResultContent';

export function CanvasResultEditor({value,saveExpectation,cardTitle,running,openInput,retry}:{value:ResultCard;
  cardTitle:(id:string)=>string|undefined;
  running:boolean;openInput:(id:string)=>void;retry:()=>void;
  saveExpectation:(expected:string,next:string)=>Promise<boolean>}) {
  const [edit,setEdit] = useState<{initial:string; text:string}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function save() {
    if (!edit || busy) return;
    setBusy(true);
    try {
      if (await saveExpectation(edit.initial,edit.text.trim())) { setEdit(undefined); setError(''); }
      else setError('保存失败，可重试或取消编辑。');
    } finally { setBusy(false); }
  }

  return <section className="qd-result-editor" aria-label="结果卡内容" data-canvas-unsaved={!!edit}>
    <CanvasResultContent card={value} running={running} cardTitle={cardTitle} openInput={openInput} retry={retry}/>
    <details className="qd-canvas-result-settings" open={!value.result && !value.failure || undefined}><summary>结果要求</summary>
    <label>预期结果<textarea aria-label="预期结果" rows={2} placeholder="例如：列出 5 家酒店，附地图链接" maxLength={2000}
      value={edit?.text ?? value.expectation} disabled={busy} onChange={event=>setEdit({initial:edit?.initial ?? value.expectation,text:event.target.value})}/></label>
    {edit && <div className="qd-method-actions"><button type="button" disabled={busy} onClick={()=>void save()}>保存预期结果</button>
      <button type="button" disabled={busy} onClick={()=>{setEdit(undefined);setError('');}}>取消</button></div>}
    {error && <p role="alert">{error}</p>}
    </details>
  </section>;
}
