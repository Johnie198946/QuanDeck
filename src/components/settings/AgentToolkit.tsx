import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolOffer, ToolResult, ToolSnapshot, ToolTarget, ToolkitItem } from '../../integration/agentToolkit';
import { configuredAgentIdentity } from '../../integration/configuredAgents';
import { desktopHost } from '../../integration/desktop';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { QuanDeckMark } from '../brand/QuanDeckLogo';
import { AgentSelect } from '../ui/AgentSelect';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/Icon';
import { LoadingState } from '../ui/LoadingState';
import ego from '../../assets/tools/ego-lite.png';
import ffmpeg from '../../assets/tools/ffmpeg.svg';
import pandoc from '../../assets/tools/pandoc.svg';
import jq from '../../assets/tools/jq.svg';
import './agent-toolkit.css';

const artwork:Record<string,string>={'ego-lite':ego,ffmpeg,pandoc,jq};
const badges:Record<string,string>={'openstreetmap-mcp':'OSM','google-maps-mcp':'G','trip-mcp':'T.', 'booking-mcp':'B.', 'ctrip-business-mcp':'携', 'agoda-partner':'a', 'tabelog-restaurant':'食'};
function ToolLogo({tool}:{tool:ToolkitItem}) {
  return <span className="qd-toolkit-logo" data-tool={tool.id} aria-hidden="true">
    {tool.id==='quandeck-places-mcp' ? <QuanDeckMark size={25}/> : artwork[tool.id] ? <img src={artwork[tool.id]} alt="" draggable={false}/> :
      tool.id==='ripgrep' ? <b>rg</b> : badges[tool.id] ? <i>{badges[tool.id]}</i> : <Icon name={tool.icon} size={22}/>}
  </span>;
}

const status:Record<ToolResult['stage'],string> = {
  sending:'正在发送',running:'等待回复',permission:'待你确认',checking:'本机复测中',stopping:'正在停止',
  failed:'未通过',interrupted:'待核对',ready:'可用',connected:'已发现工具',user:'需你操作',stale:'待复测',unavailable:'服务暂不可用'
};
const identity=(target:ToolTarget)=>configuredAgentIdentity(target.tool,target);
const errorText=(err:unknown)=>err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'') : '操作失败，请稍后再试。';
type Choice={tool:ToolkitItem;target:ToolTarget;action:'test'|'install';offerId?:string};

function ToolAction({choice,agents,onClose,onSubmitted}:{
  choice:Choice;agents:ToolTarget[];onClose:()=>void;onSubmitted:(target:ToolTarget)=>void;
}) {
  const [agent,setAgent]=useState(choice.target.agentId);
  const [busy,setBusy]=useState(false), [error,setError]=useState('');
  const requestId=useRef(crypto.randomUUID());
  const target=agents.find(t=>t.agentId===agent);
  const {tool,action,offerId}=choice;
  const installing=action==='install';
  const browser=tool.id==='ego-lite';
  const rules=target?.tool==='claude'?'CLAUDE.md':target?.tool==='antigravity'?'GEMINI.md':'AGENTS.md';
  const workspace=target?.tool==='workbuddy'||target?.tool==='dsh';
  const name=identity(choice.target).name;
  const title=browser?(installing?'安装并配置 Ego Lite':'配置 Ego Lite'):tool.remote ? (offerId?name+' · ':'')+(installing?'连接 ':'测试 ')+tool.name : offerId ? installing ? name+' 缺少 '+tool.name+'，要安装吗？' : name+' 找不到 '+tool.name+'，要测试吗？'
    : (installing?'安装 ':'测试 ')+tool.name;
  const submit=async()=>{
    const host=desktopHost();
    if(!target || busy || !host?.startAgentTool) return;
    setBusy(true);setError('');
    try {
      await host.startAgentTool({requestId:requestId.current,toolId:tool.id,agentId:agent,connectionId:target.connectionId,action,offerId,...browser&&{configureBrowser:true}});
      onSubmitted(target);
    } catch(err) { setError(errorText(err));setBusy(false); }
  };
  return <ConfirmDialog title={title} className="qd-tool-confirm" confirmLabel={browser?(installing?'安装并配置':'测试并配置'):installing?(tool.remote?'连接并测试':'安装并测试'):'开始测试'}
    text={tool.sessionDefault?'让所选 Agent 核对当前会话中的工具清单，不修改本机配置。':tool.remote?(installing?'让所选 Agent 在自己的环境中配置并检查连接。授权和密钥只在 Agent 端处理。':'让所选 Agent 只检查已有连接和查询权限，不更改配置。') : installing?'Agent 会先检查现有版本，只在缺少时安装到本机。其他 Agent 也可能使用这份安装。':
      (offerId?'本机已有安装。':'')+'让 Agent 运行工具，再由 QuanDeck 独立复测。不会安装或升级软件。'}
    busy={busy} error={error} confirmDisabled={!target} onConfirm={()=>void submit()} onClose={onClose}>
    {!offerId && <div className="qd-tool-agent"><span>执行 Agent</span>
      <AgentSelect agents={agents.map(identity)} value={agent} label="执行 Agent" onChange={setAgent} disabled={busy}/>
    </div>}
    <div className="qd-tool-scope">
      <div className="qd-toolkit-preview"><ToolLogo tool={tool}/><div><strong>{tool.name}</strong><span>{tool.check}</span></div></div>
      {browser&&target&&<span>测试通过后，将“浏览器统一使用 Ego Lite”和隔离测试规则写入{identity(target).name} 的{workspace?'当前工作目录':'用户配置目录'}下的 {rules}。保留其他内容，新会话生效。{workspace?'此目录的规则文件可能由多个 Agent 共用。':''}</span>}
      {installing && !tool.remote && <span><Icon name="link" size={15}/>安装来源为 {new URL(tool.url).hostname} 或系统包管理器</span>}
      {(installing||tool.remote) && tool.note && <span>{tool.note}</span>}
      <span>沿用 Agent 的授权设置，可能消耗模型额度。{offerId?'取消后一天内不再提醒此项。':''}</span>
    </div>
  </ConfirmDialog>;
}

export function AgentToolPrompts() {
  const {toast}=useWorkdeck();
  const host=desktopHost();
  const [offer,setOffer]=useState<ToolOffer|null>(null);
  const [blocked,setBlocked]=useState(false);
  useEffect(()=>{
    if (!host?.getAgentToolOffer || !host.onAgentToolkit) return;
    let version=0,alive=true;
    const read=async()=>{
      const token=++version;
      const current=await host.getAgentToolOffer?.().catch(()=>null);
      if (!alive || token!==version) return;
      if (current) setBlocked(!!document.querySelector('dialog[open]:not(.qd-tool-confirm)'));
      setOffer(current || null);
    };
    const off=host.onAgentToolkit(event=>{
      const inLibrary=!!document.querySelector('.qd-settings .qd-toolkit-tools');
      if(!inLibrary && event.type==='result') toast(event.name+' · '+(event.record.stage==='ready'?'测试通过':event.record.detail || '请在工具库核对结果'),
        event.record.stage==='failed'?'error':'info',5500);
      if(event.type==='notice') toast(event.message,'error');
      if(!inLibrary && event.type==='progress' && event.stage==='permission') toast('工具操作等待你的授权，请在工具库打开 Agent 会话。','info',6500);
      if(event.type==='suggestion' || event.type==='result') void read();
    });
    void read();
    return ()=>{alive=false;off();};
  },[host,toast]);
  useEffect(()=>{
    if (!offer || !blocked) return;
    const check=()=>{if (!document.querySelector('dialog[open]')) setBlocked(false);};
    const observer=new MutationObserver(check);
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
    check();
    return ()=>observer.disconnect();
  },[blocked,offer]);
  if(!offer || blocked) return null;
  const target={agentId:offer.agentId,connectionId:offer.connectionId,tool:offer.provider,displayName:offer.displayName};
  return <ToolAction key={offer.offerId} agents={[target]}
    choice={{tool:offer.tool,target,offerId:offer.offerId,action:(offer.tool.present||offer.tool.existingOnly)?'test':'install'}}
    onClose={()=>{setOffer(null);void host?.dismissAgentTool?.(offer.offerId).catch(()=>toast('未能保存提醒设置。','error'));}}
    onSubmitted={()=>{setOffer(null);toast('已提交给 '+identity(target).name+'，可在工具库查看进度。','info');}}/>;
}

export function AgentToolkit({onAgents,onPermissions,selected,setSelected}:{
  onAgents:()=>void;onPermissions:()=>void;selected?:string;setSelected:(id:string)=>void
}) {
  const host=desktopHost(), {snap}=useWorkdeck();
  const [data,setData]=useState<ToolSnapshot>();
  const [choice,setChoice]=useState<Choice>(), [error,setError]=useState('');
  const [updating,setUpdating]=useState(false);
  const version=useRef(0);
  const refresh=useCallback(async()=>{
    if(!host?.readAgentToolkit) return;
    const token=++version.current;
    try {
      const next=await host.readAgentToolkit();
      if(token===version.current){setData(next);setError('');}
    } catch(err) {if(token===version.current) setError(errorText(err));}
  },[host]);
  useEffect(()=>{
    const off=host?.onAgentToolkit?.(()=>void refresh());
    void refresh();
    window.addEventListener('focus',refresh);
    return ()=>{version.current++;off?.();window.removeEventListener('focus',refresh);};
  },[host,refresh]);
  if(!host?.readAgentToolkit) return <p>请在最新版 QuanDeck 桌面端安装和测试工具。</p>;
  if(!data && !error) return <LoadingState>正在读取工具状态</LoadingState>;
  const current=selected ?? data?.results.at(-1)?.agentId ?? snap.defaultAgent;
  const target=data?.agents.find(t=>t.agentId===current) ?? data?.agents[0];
  const rows=data?.results.filter(r=>r.connectionId===target?.connectionId && r.agentId===target?.agentId) || [];
  const fail=(err:unknown)=>setError(errorText(err));
  async function setReminders(value:boolean) {
    if (!host?.setAgentToolSuggestions || updating) return;
    ++version.current;
    setUpdating(true);
    setData(previous=>previous && {...previous,suggestions:value});
    try { await host.setAgentToolSuggestions(value);await refresh(); }
    catch(err) {await refresh();fail(err);}
    finally {setUpdating(false);}
  }
  return <>
    {error && <div className="qd-setting-row"><p role="alert">{error}</p><button className="qd-btn ghost" onClick={()=>void refresh()}>重新读取</button></div>}
    {data && <>
      {target ? <div className="qd-setting-row qd-tool-summary">
        <div><strong>执行 Agent</strong><small>已验证 {rows.filter(row=>row.stage==='ready').length} / {data.tools.length} 个工具</small></div>
        <AgentSelect label="查看 Agent" agents={data.agents.map(identity)} value={target.agentId} onChange={setSelected}/>
      </div> : <div className="qd-agent-intro"><div><strong>先连接一个 Agent</strong><p>连接后即可让它安装和测试下方工具。</p></div>
        <button className="qd-btn primary" onClick={onAgents}>配置 Agent</button></div>}
      <ul className="qd-toolkit-tools" aria-label={data.tools.some(t=>t.remote)?'Agent 工具':'本机工具'}>
        {data.tools.map(tool=>{
          const result=rows.find(r=>r.toolId===tool.id);
          const running=data.active.includes(tool.id), mine=running && result && !result.finishedAt && result.stage!=='interrupted';
          const initial=tool.id==='google-maps-mcp'?'需授权连接':tool.id==='openstreetmap-mcp'?
            (tool.present?'本机已安装':'尚未安装'):tool.sessionDefault?
            (target?.tool==='dsh'?'由 Agent 配置':['hermes','antigravity'].includes(target?.tool??'')?'支持 HTTP 时自动配置':'随会话自动配置'):
            tool.existingOnly?'需授权连接':tool.present?'待测试':'';
          const state=running&&!mine?'其他 Agent 正在处理':result?(tool.remote&&result.stage==='ready'?'Agent 已验证':status[result.stage]):initial;
          const install=!tool.present && !tool.existingOnly && !(tool.remote && (result?.stage==='ready'||result?.stage==='stale'||result?.stage==='unavailable')) &&
            result?.stage!=='user' && result?.stage!=='interrupted';
          const open=()=>{if(target)setChoice({target,tool,action:install?'install':'test'});};
          return <li key={tool.id} className="qd-tool-item">
            <ToolLogo tool={tool}/>
            <div>
              <div className="qd-tool-name"><strong>{tool.name}</strong>
                <span className="qd-tool-state" role="status" data-stage={running&&!mine?'running':result?.stage}>{state}
                  {result?.stage==='ready' && !running && ' · '+result.version}</span>
              </div>
              <p>{tool.summary}</p>
              {result?.detail && <p className="qd-tool-detail" role={result.stage==='failed'?'alert':undefined}>
                {result.stage==='ready' && result.finishedAt ? new Date(result.finishedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' · ':''}
                {result.detail}</p>}
              {result?.runId && <div className="qd-tool-links">
                <button onClick={()=>void host.openRun(result.runId!).catch(fail)}>查看会话</button>
                {result.stage==='permission' && <button onClick={onPermissions}>处理授权</button>}
              </div>}
            </div>
            {mine ? <button type="button" className="qd-toolkit-action" disabled={result.stage==='stopping'||result.stage==='checking'}
              onClick={()=>void host.stopAgentTool?.(result.requestId).catch(fail)}>停止</button> :
              <button type="button" className="qd-toolkit-action" disabled={!target||running}
                aria-label={(install?'添加 ':tool.id==='ego-lite'?'配置 ':result?'重新测试 ':'测试 ')+tool.name} onClick={open}>
                <Icon name={install?'plus':result?'refresh':'play'} size={15}/>
                {install?'添加':tool.id==='ego-lite'?'配置':result?'重新测试':'测试'}
              </button>}
          </li>;
        })}
      </ul>
      <label className="qd-setting-row qd-tool-suggest" data-clickable="true">
        <div><strong>缺少工具时提醒我</strong><small>安装前先询问你。取消后，同一项一天内不再提醒。</small></div>
        <input type="checkbox" role="switch" checked={data.suggestions} disabled={updating} onChange={e=>void setReminders(e.currentTarget.checked)}/>
      </label>
      <button type="button" className="qd-settings-jump" onClick={onPermissions}>管理工具授权<Icon name="chevron-right" size={16}/></button>
      {choice && <ToolAction choice={choice} agents={data.agents} onClose={()=>setChoice(undefined)}
        onSubmitted={next=>{setSelected(next.agentId);setChoice(undefined);void refresh();}}/>}
    </>}
  </>;
}
