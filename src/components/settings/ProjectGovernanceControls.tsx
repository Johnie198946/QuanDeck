import { useId, useMemo, useState } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { grantableArtifacts, LOCAL_PRINCIPAL } from '../../data/governance';
import './project-governance.css';

const toggle = (values: string[], value: string) => values.includes(value) ? values.filter(v => v !== value) : [...values, value];

export function ProjectGovernanceControls() {
  const {snap,api,projectSnapshots}=useWorkdeck(), id=useId(), projectId=snap.project.id;
  const governance=snap.collaboration?.governance;
  const projects=projectSnapshots.filter(p=>p.project.id!==projectId&&!p.project.deletedAt);
  const [selection,setTarget]=useState(''), [ids,setArtifactIds]=useState<string[]>([]);
  const target=projects.some(p=>p.project.id===selection)?selection:'';
  const artifacts=useMemo(()=>grantableArtifacts(snap),[snap]);
  const available=new Set(artifacts.map(a=>a.id));
  const artifactIds=ids.filter(id=>available.has(id));
  const [artifactSearch,setArtifactSearch]=useState('');
  const [busy,setBusy]=useState(false), [notice,setNotice]=useState(''), [error,setError]=useState('');
  const run=async(action:()=>Promise<string>)=>{
    if(busy)return;setBusy(true);setNotice('');setError('');
    try{const result=await action();setNotice(result);}
    catch(e){setError(e instanceof Error?e.message:'操作未完成');}
    finally{setBusy(false);}
  };
  const command=async(type:'grant_artifacts'|'revoke_grant',payload:Record<string,unknown>)=>{
    const result=await api.collaborate({projectId,idempotencyKey:`settings-${crypto.randomUUID()}`,type,payload});
    if(!result.ok)throw Error(result.message??'操作未完成');
  };
  if(!projectId)return null;
  const visibleArtifacts=artifacts.filter(a=>`${a.title} ${a.id}`.toLowerCase().includes(artifactSearch.toLowerCase()));
  const grants=Object.values(governance?.grants??{}).filter(g=>!g.revokedAt);
  const owner=!governance || governance.ownerId===LOCAL_PRINCIPAL;
  const controlsDisabled=busy || !owner;
  return <section className="qd-project-data" aria-label="成果授权" aria-busy={busy}>
    <p>{owner?'只共享选中的已验收版本，有效期 7 天。':'仅项目所有者可以授权或撤销。'}</p>
    <label className="qd-setting-row" htmlFor={`${id}-target`}><span>允许哪个项目引用</span><select id={`${id}-target`} value={target} disabled={controlsDisabled||!projects.length} onChange={e=>{setTarget(e.target.value);setNotice('');setError('');}}><option value="">选择项目</option>{projects.map(p=><option key={p.project.id} value={p.project.id}>{p.project.name}</option>)}</select></label>
    {!projects.length&&<p>创建另一个项目后，可授权它引用成果。</p>}
    <details className="qd-data-preview">
      <summary>选择成果 · 已选 {artifactIds.length} 份</summary>
      <label htmlFor={`${id}-artifacts`}>筛选成果</label><input id={`${id}-artifacts`} type="search" value={artifactSearch} onChange={e=>setArtifactSearch(e.target.value)} placeholder="标题或成果 ID"/>
      <div className="qd-governance-checklist">
        {visibleArtifacts.slice(0,100).map(a=><label key={a.id}><input type="checkbox" checked={artifactIds.includes(a.id)} disabled={controlsDisabled || (artifactIds.length>=100 && !artifactIds.includes(a.id))} onChange={()=>setArtifactIds(toggle(artifactIds,a.id))}/><span>{a.title}<small>v{a.version} · {snap.collaboration?.tasks[a.key]?.title}</small></span></label>)}
        {!visibleArtifacts.length&&<p>{artifacts.length?'没有匹配的成果':'暂无可授权的已验收成果'}</p>}
        {artifactIds.length>=100 && <p>每次最多授权 100 份成果。</p>}
        {visibleArtifacts.length>100&&<p>显示前 100 份，请继续筛选</p>}
      </div>
    </details>
    <div className="qd-settings-form-actions"><button className="qd-btn primary" disabled={controlsDisabled||!target||!artifactIds.length||artifactIds.length>100} onClick={()=>void run(async()=>{await command('grant_artifacts',{principalId:LOCAL_PRINCIPAL,targetProjectId:target,artifactIds,expiresAt:new Date(Date.now()+7*86400000).toISOString()});setArtifactIds([]);return '已授权，7 天后到期';})}>授权引用</button></div>
    {grants.map(grant=><div className="qd-setting-row" key={grant.id}><div><strong>{projects.find(p=>p.project.id===grant.targetProjectId)?.project.name??'目标项目不可用'}</strong><p>{grant.artifactIds.length} 份成果 · {Date.parse(grant.expiresAt)<=Date.now()?'已到期':`${new Date(grant.expiresAt).toLocaleDateString()} 到期`}</p></div><button className="qd-btn ghost" disabled={controlsDisabled} onClick={()=>void run(async()=>{await command('revoke_grant',{grantId:grant.id});return '授权已撤销，关联成果将重新校验';})}>撤销</button></div>)}
    <p className="qd-setting-feedback" role="status">{notice}</p>
    {error&&<p className="qd-setting-feedback" role="alert">{error}</p>}
  </section>;
}
