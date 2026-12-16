import {useMemo,useState} from 'react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {desktopHost} from '../../integration/desktop';
import {downloadOutputFile,fileSize,readOutputBlob} from '../../data/outputFiles';
import {memoryExcerpt} from '../../data/projectMemoryFacts';
import type {ProjectLedgerEntry,ProjectRegisterTable} from '../../data/projectLedgerTable';
import {Icon,type IconName} from '../ui/Icon';
import {ProgressBody} from './ProgressBody';
import './ledger-detail.css';

export type Section='origin'|'files'|'fields'|'map';
type Table={table:ProjectRegisterTable};
type Nav=Table & {open:(section:Section)=>void;entry?:ProjectLedgerEntry};
type FileRecord=ProjectRegisterTable['files'][number];
const day=(iso?:string|null)=>iso&&Number.isFinite(Date.parse(iso))?new Date(iso).toLocaleDateString('zh-CN'):'';
const roles={'project-input':'项目材料','task-input':'任务材料','reply-input':'随输入发送','output':'输出','review':'验收'};
export function LedgerNav({table,open,entry}:Nav){
  const project=table.projectInputs;
  const fields=table.dimensions.find(item=>item.key===entry?.key&&!item.inputId);
  const count=Object.keys(fields?.values??{}).length;
  const metrics=fields?.metrics.length??0;
  const extras=entry?.inputs.filter(i=>i.dimensions).length??0;
  const waiting=entry?.inputs.some(i=>!i.dimensions?.replacedBy&&i.dimensions?.stale)||fields?.stale;
  const local=table.files.filter(f=>f.path&&(!entry||entry.fileIds.includes(f.id))).length;
  const external=(entry?entry.fileIds.length:table.files.length)-local;
  const rows:[Section,IconName,string,string][]=[
    ['fields','sliders','业务字段',waiting?'有变更，待核对':extras?extras+' 条补充已登记':count||metrics?count+' 项 · '+metrics+' 个指标':'补充指标'],
    ['map','merge','输入与输出',entry?'要求 v'+entry.specRevision+' · '+entry.evidence.length+' 项输出':
      table.rows.length+' 项任务 · '+table.rows.reduce((n,row)=>n+row.evidence.length,0)+' 项输出'],
    ['files','attachment','材料目录',local+' 份原件'+(external?' · '+external+' 条线索':'')],
  ];
  if(!entry)rows.unshift(['origin','folder','建项资料',project.origin.captured?'原始记录':project.origin.quote?'已关联笔记':'历史资料']);
  return <div className="ql-nav" aria-label={entry?'任务资料':'项目资料'} role="group">
    {rows.map(([id,icon,title,status])=><button type="button" key={id} onClick={()=>open(id)}>
      <i><Icon name={icon} size={17}/></i>
      <span><b>{title}</b><small>{status}</small></span>
      <Icon name="chevron-right" size={13}/>
    </button>)}
  </div>;
}
function Material({file,projectId}:{file:FileRecord;projectId:string}){
  const {toast}=useWorkdeck();
  const host=desktopHost();
  const [check,setCheck]=useState<{message:string;hash?:string;busy?:boolean}>();
  const local=!!file.path;
  async function verify(){
    setCheck({busy:true,message:'正在核对…'});
    try{
      if(host?.verifyProjectAttachment){
        const result=await host.verifyProjectAttachment(projectId,file.id);
        setCheck({message:result.verified?'内容校验通过':'文件可读，原校验值未留存',hash:result.sha256});
      }else if(!host){
        const blob=await readOutputBlob(projectId,file.id);
        if(blob.size!==file.size)throw Error();
        const digest=async (value:Blob)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await value.arrayBuffer())),
          n=>n.toString(16).padStart(2,'0')).join('');
        const sha=await digest(blob);
        if(file.sha256 && sha!==file.sha256)throw Error();
        const fixed=file.id.startsWith('delivery-');
        if(fixed && 'delivery-'+await digest(new Blob([file.name+'\0'+blob.type+'\0',blob]))!==file.id)throw Error();
        setCheck({message:file.sha256||fixed?'内容校验通过':'文件可读，原校验值未留存',hash:sha});
      }else setCheck({message:'当前客户端不支持校验。'});
    }catch{setCheck({message:'校验未通过。请核对文件是否缺失或发生过变化。'});}
  }
  const address=file.path||file.location.address||'没有可用路径';
  return <div className="ql-file">
    <i><Icon name={file.type?.startsWith('image/')?'picture':'attachment'} size={17}/></i>
    <div><strong>{file.name}</strong>
      <small>{[...new Set(file.uses.map(ref=>roles[ref.role]))].join(' / ')} · {local?
        [file.type,file.size!=null?fileSize(file.size):''].filter(Boolean).join(' · '):'仅报告地址，未登记'}</small>
      <code>{address}</code>
      {check&&<small role="status">{check.message}</small>}
      {(file.sha256||check?.hash) && <details><summary>SHA-256</summary><code>{file.sha256||check?.hash}</code></details>}
    </div>
    {local && <div className="ql-tools"><button type="button" aria-label={'复制路径 '+file.name} title="复制工作区相对路径"
      onClick={()=>void navigator.clipboard.writeText(address).then(()=>toast('已复制相对路径','info')).catch(()=>toast('请选中路径复制','error'))}><Icon name="copy" size={15}/></button>
      {host?.revealProjectAttachment && <button type="button" aria-label={'在文件夹中显示 '+file.name} title="在文件夹中显示"
        onClick={()=>void host.revealProjectAttachment?.(projectId,file.id).catch(()=>toast('无法定位原件，请检查材料是否仍在工作区中。','error'))}>
        <Icon name="folder" size={15}/></button>}
      <button type="button" disabled={check?.busy} aria-label={'校验 '+file.name} onClick={verify}>校验</button>
      <button type="button" aria-label={'另存 '+file.name} onClick={()=>void downloadOutputFile(projectId,
        {id:file.id,name:file.name,type:file.type||'application/octet-stream',size:file.size??0,sha256:file.sha256})
        .catch(()=>toast('本机找不到这份登记材料，请检查工作区或备份。','error'))}>另存</button>
    </div>}
  </div>;
}
export function LedgerFiles({table,entry}:{entry?:ProjectLedgerEntry}&Table){
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('全部');
  const scope=useMemo(()=>table.files.filter(file=>!entry||entry.fileIds.includes(file.id)),[table,entry]);
  const local=scope.filter(file=>file.path).length;
  const files=useMemo(()=>scope.filter(file=>(filter==='全部'||(filter==='已登记')===!!file.path)&&
    [file.name,file.type,file.path,file.location.address,file.sha256,...file.uses.map(r=>roles[r.role])]
      .join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase().trim())),[scope,filter,query]);
  return <>
    <h3>材料目录</h3>
    <p className="qm-ctx-muted">{desktopHost()?'原件存放在本机工作区的 attachments 目录。':'浏览器将原件保存在本机数据库，路径用于导出索引。'}外部地址需另行核实。</p>
    <div role="group" aria-label="材料存放方式" className="ql-files-filter">
      {['全部','已登记','仅地址'].map((name,i)=><button type="button" key={name} aria-pressed={filter===name}
        onClick={()=>setFilter(name)}>{name} {[scope.length,local,scope.length-local][i]}</button>)}
    </div>
    <input className="ql-search"  type="search" aria-label="查找材料" value={query} onChange={e=>setQuery(e.target.value)} placeholder="文件名、路径、类型或校验值"/>
    {files.map(file=><Material file={file} key={file.id} projectId={table.projectId}/>)}
    {!files.length && <p className="qm-ctx-muted">{query||filter!=='全部'?'没有匹配的材料。':'尚未登记材料。'}</p>}
  </>;
}
export function LedgerOrigin({table,onTask}:Table & {onTask:(key:string)=>void}){
  const {origin,current,editions,createdAt,previousGoals,understanding}=table.projectInputs;
  const first=editions[0];
  const input=origin.relatedInput;
  const task=input&&table.rows.find(row=>row.key===input.taskId);
  const files=table.files.filter(f=>f.path && table.projectInputs.initialPaths.includes(f.path));
  const original=origin.quote?.text||origin.original;
  const readingText=original?.replace(/!\[[^\]]*\]\(attachment:[^)]+\)/gi,'〔图片〕')
    .replace(/^(?:[a-f\d]{32,64}|[a-f\d-]{36})\.(?:png|jpe?g|webp|gif|heic|avif)\s*$/gim,'〔图片〕');
  return <>
    <h3>建项资料</h3>
    <p className="qm-ctx-muted">{[day(createdAt),origin.captured?'建项时保存':'历史项目 · 未留存的初始字段显示为 —'].filter(Boolean).join(' · ')}</p>
    <section><h4>原始输入</h4>
      {origin.quote && <small>{origin.quote.title||'来源笔记'} · 第 {origin.quote.line+1} 行{origin.relation==='exact-selection'?' · 与建项原文完全匹配':''}</small>}
      {readingText?<ProgressBody text={readingText}/>:<p>—</p>}
      {original!==readingText && <details><summary>查看原始引用</summary><p>{original}</p></details>}
      {task&&<button className="ql-text" type="button" onClick={()=>onTask(task.key)}>查看关联任务 · {task.title} <Icon name="arrow-right" size={14}/></button>}
      {origin.relation==='ambiguous' && <small>多条历史输入包含相同原文，暂未指定唯一来源。</small>}
      {files.map(file=><Material key={file.id} projectId={table.projectId} file={file}/>)}
    </section>
    <section><div className="ql-compare"><b>字段</b><b>建项时</b><b>当前</b>
      {([['项目名称',origin.captured?first?.name:null,current.name],
        ['负责人',origin.captured?first?.owner:null,current.owner],
        ['截止日期',origin.captured?first?.deadline:null,current.deadline],
        ['项目目标',origin.source==='human'?origin.original:null,current.goal],
        ['项目背景',origin.context,current.background],['补充说明',origin.supplement,current.supplement]] as const).map(([key,old,now])=>
        <div key={key}><span>{key}</span><span>{old||'—'}</span><span>{now||'—'}</span></div>)}
    </div></section>

    {understanding && <section><h4>建项时的需求理解</h4>
      <ProgressBody text={understanding.summary}/>
      {understanding.recommendations?.map(r=><details key={r.id}><summary>{r.title}</summary>
        <p>{r.quote}</p><small>{r.reason} · {r.use}</small></details>)}
      {understanding.attachments?.map((r,i)=><p key={i}>{r.name} · {({read:'已读',partial:'部分读取',failed:'未读成功',empty:'内容为空',unsupported:'不支持'})[r.status]}</p>)}
    </section>}
    {!!origin.tasks.length && <section><h4>建项任务清单 · {origin.tasks.length}</h4>
      {origin.tasks.map(t=><details key={t.key}><summary>{t.title}</summary><p>{t.expected}</p>
        <small>{[t.phase,t.agentId||t.owner].filter(Boolean).join(' · ')}</small></details>)}</section>}
    {(editions.length>1||!!previousGoals.length)&&<section><h4>资料修订</h4>
      {[...editions].reverse().map(v=><p key={v.revision}>
        {v.reason==='legacy-observation'?'旧版留存':day(v.at)+' · v'+v.revision}　{v.name} · {v.owner||'—'} · {v.deadline||'—'}</p>)}
      {[...previousGoals].reverse().map(v=><details key={v.revision}><summary>原目标 v{v.revision} · {day(v.at)} 更新</summary>
        <p>{v.source==='selection'?'笔记参考　':''}{v.text?memoryExcerpt(v.text,5000):'—'}</p></details>)}</section>}
  </>;
}
