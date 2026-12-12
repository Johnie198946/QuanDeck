import {useEffect,useId,useState} from 'react';
import {desktopHost} from '../../integration/desktop';
export function AtlasArtSettings(){
  const host=desktopHost(),id=useId();
  const [enabled,setEnabled]=useState<boolean>(),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
  useEffect(()=>{let live=true;host?.atlasArtStatus?.().then(s=>{if(live)setEnabled(s.enabled);}).catch(()=>{if(live)setFeedback('无法读取配置');});return ()=>{live=false;};},[host]);
  if(!host?.configureAtlasArt)return null;
  async function save(value:string){
    if(busy)return;setBusy(true);
    try{const status=await host!.configureAtlasArt!(value);setEnabled(status.enabled);setDraft('');setFeedback(status.enabled?'AI 插画已启用':'已切换为地形绘图');}
    catch{setFeedback('保存失败，请检查系统凭据存储。');}finally{setBusy(false);}
  }
  return <details className="qd-map-service"><summary><strong>路线插画</strong><small>{enabled?'AI 插画已启用':'地形绘图'}</small></summary>
    <form className="qd-profile-form" onSubmit={e=>{e.preventDefault();if(draft.trim())void save(draft.trim());}}>
      <label htmlFor={id}>OpenAI 图片 API Key</label>
      <input id={id} autoComplete="off" spellCheck={false} type="password" value={draft} disabled={busy} placeholder="粘贴图片服务密钥" onChange={e=>setDraft(e.target.value)}/>
      <p>启用后，确认行程时会把公开地形参考图、地点名称和地标描述发送给 OpenAI 绘制插画。已保存的地标可跨笔记复用。</p>
      <div className="qd-settings-form-actions"><button className="qd-btn primary" type="submit" disabled={busy||!draft.trim()}>保存密钥</button>
      {enabled&&<button className="qd-link" type="button" disabled={busy} onClick={()=>void save('')}>清除密钥</button>}</div>
      <p role="status">{feedback}</p>
    </form></details>;
}
