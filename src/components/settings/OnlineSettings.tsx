import { useEffect, useRef, useState } from 'react';
import { PrivateMaterials } from './PrivateMaterials';
import { desktopHost } from '../../integration/desktop';
import type { OnlineAction, OnlineResult, OnlineTerms, MaterialRow, Suggestion } from '../../integration/online';

const messageOf=(error:unknown)=>error instanceof Error
  ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'')
  : '连接失败，请稍后重试。';

const sections = [
  {id:'files',title:'项目资料'},
  {id:'inspiration',title:'灵感'},
  {id:'explore',title:'探索'},
  {id:'trip',title:'预订查询'},
] as const;
type Section=typeof sections[number]['id'];

export function OnlineSettings({projectId,projectName}:{projectId:string;projectName:string}) {
  const request=desktopHost()?.onlineCommand;
  const [open,setOpen]=useState(false),[status,setStatus]=useState<OnlineResult>({});
  const [terms,setTerms]=useState<OnlineTerms>(),[agree,setAgree]=useState(false);
  const [phone,setPhone]=useState(''),[code,setCode]=useState('');
  const [busy,setBusy]=useState(''),[message,setMessage]=useState('');
  const [page,setPage]=useState<Section>('files');
  const [files,setFiles]=useState<MaterialRow[]>(),[cards,setCards]=useState<Suggestion[]>();
  const [query,setQuery]=useState(''),[kind,setKind]=useState<'flight'|'hotel'>('flight');
  const [preview,setPreview]=useState<OnlineResult['preview']>();
  const [labels,setLabels]=useState('');
  const [cooldown,setCooldown]=useState(0);
  const generation=useRef(0);
  const start=useRef<HTMLInputElement>(null);
  const ready=useRef<HTMLButtonElement>(null);
  const enabled=!!request;
  useEffect(()=>{
    if(!enabled || !open)return;
    setBusy('');
    const current=++generation.current;
    void desktopHost()?.onlineCommand?.({op:'status'}).then(data=>{
      if(current===generation.current)setStatus(data);
    }).catch(error=>{if(current===generation.current)setMessage(messageOf(error));});
    return ()=>{generation.current++};
  },[enabled,open]);
  useEffect(()=>{
    if(!cooldown)return;
    const timer=setTimeout(()=>setCooldown(value=>Math.max(0,value-1)),1000);
    return ()=>clearTimeout(timer);
  },[cooldown]);
  function clear(){
    setFiles(undefined);setCards(undefined);setTerms(undefined);setPreview(undefined);setQuery('');
    setPhone('');setCode('');setLabels('');setAgree(false);setPage('files');
  }
  async function run(action:OnlineAction) {
    if(!request || (busy && action.op!=='logout'))return;
    const current=++generation.current;
    setBusy(action.op); setMessage('');
    try {
      const result=await request(action);
      if(current!==generation.current)return;
      if(result.canceled){setMessage('操作已取消。');return;}
      if(result.signedIn!==undefined) {
        clear();setStatus(result);
        if(result.agreementRequired) {
          const document=await request({op:'terms'});
          if(current===generation.current)setTerms(document.terms);
        }
        requestAnimationFrame(()=>result.signedIn?ready.current?.focus():start.current?.focus());
      }
      if(result.terms){setAgree(false);setTerms(result.terms);}
      if(action.op==='code'){setCooldown(60);setMessage('验证码已发送，请查看短信。');}
      if(result.cards)setCards(result.cards);
      if(result.preview)setPreview(result.preview);
      if(action.op==='openPreview')setPreview(undefined);
      if(result.files)setFiles(result.files);
      if(action.op==='syncKey')setMessage(result.ok?'同步密钥已另存，请离线保管。':'未另存密钥。');
      if(action.op==='download')setMessage('解密副本已保存到项目文件夹，请妥善保管。');
      if(action.op==='upload'||action.op==='remove') {
        setFiles(undefined);
        const updated=await request({op:'list'});
        if(current!==generation.current)return;
        setFiles(updated.files);
        if(action.op==='upload')setLabels('');
        setMessage(action.op==='remove'?'在线副本已移除，本机原件保留。':'在线版本已保存。');
      }
    } catch(error) {
      if(current!==generation.current)return;
      setMessage(messageOf(error));
      if(action.op==='login')setCode('');
      if(action.op==='upload'||action.op==='remove')setFiles(undefined);
      const next=await request({op:'status'}).catch(()=>({signedIn:false}));
      if(current!==generation.current)return;
      if(!next.signedIn && status.signedIn)clear();
      setStatus(next);
    } finally {
      if(current===generation.current)setBusy('');
    }
  }
  if(!request)return null;
  return <details className="qd-online" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>在线服务与加密同步</summary>
    <p>无需登录即可使用共享地点库。普通对话确认要推荐地点后同步查库，规划路线时先给草案，再匹配沿途地点。普通对话只读。公开资料补充流程可上传已核实的地点、照片链接、玩法、门票和开放时间。提问原文、收藏、笔记和个人行程不会写入共享库。</p>
    {open && <>
      <div className="qd-setting-row">
        <div><strong>{status.signedIn?'已连接 · '+status.account:status.agreementRequired?'请确认用户协议':'登录在线服务'}</strong>
          <p>登录只在本次应用运行期间有效。项目与笔记默认保存在本机。</p></div>
        {(status.signedIn||status.agreementRequired)&&<button type="button" className="qd-btn ghost" onClick={()=>void run({op:'logout'})}>退出登录</button>}
      </div>
      <fieldset disabled={!!busy} aria-busy={!!busy}>
        {!status.signedIn && !status.agreementRequired && <form className="qd-profile-form" onSubmit={e=>{e.preventDefault();void run({op:'login',phone,code});}}>
          <label>中国大陆手机号<input ref={start} type="tel" autoComplete="off" required value={phone} maxLength={14} onChange={e=>setPhone(e.currentTarget.value)}/></label>
          <label>短信验证码<input autoComplete="one-time-code" inputMode="numeric" type="text" required pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.currentTarget.value)}/></label>
          <div className="qd-settings-form-actions">
            <button className="qd-btn ghost" type="button" disabled={!!cooldown||!phone.trim()} onClick={()=>void run({op:'code',phone})}>{cooldown?cooldown+' 秒后重发':'获取验证码'}</button>
            <button className="qd-btn primary" type="submit" disabled={!phone.trim()||code.length!==6}>登录</button>
          </div>
        </form>}
        {!status.signedIn && <>
          <p>发送验证码会把手机号提交至现有登录服务。首次登录可能创建账号。</p>
          {!terms?<button type="button" className="qd-btn ghost" onClick={()=>void run({op:'terms'})}>查看用户协议</button>:
          <div>
            <article className="qd-online-terms" tabIndex={0} aria-label="用户协议全文">
              <strong>{terms.title} · {terms.version}</strong>
              {terms.sections.map((section,i)=><section key={i}><h4>{section.title}</h4>
                {section.clauses.map((clause,j)=><p key={j}>{clause}</p>)}</section>)}
            </article>
            {status.agreementRequired && <div className="qd-settings-form-actions">
              <label><input type="checkbox" checked={agree} onChange={e=>setAgree(e.currentTarget.checked)}/> 我已阅读并同意上述协议</label>
              <button className="qd-btn primary" type="button" disabled={!agree} onClick={()=>void run({op:'accept',version:terms.version,consent:true})}>确认并继续</button>
            </div>}
          </div>}
        </>}
        {status.signedIn && <>
          <div className="qd-settings-form-actions" role="group" aria-label="选择在线服务">
            {sections.map(entry=><button key={entry.id} ref={entry.id==='files'?ready:undefined} type="button" className={'qd-btn '+(page===entry.id?'primary':'ghost')} aria-pressed={page===entry.id} onClick={()=>{
              setPage(entry.id);setMessage('');setCards(undefined);setPreview(undefined);
            }}>{entry.title}</button>)}
          </div>
          {page==='files' && <>
            <p>{projectId?'当前项目为「'+projectName+'」。':'请先选择项目，再上传或下载资料。'}在线列表包含此账号的全部项目。每次只同步所选文件，单份最多 25 MiB，账号共 256 MiB。</p>
            <p>文件名、项目名和内容在本机加密。首次上传需单独保存同步恢复密钥。服务器无法找回密钥，换机解密时需要它。</p>
            <div className="qd-profile-form">
              <label>地点和标签（选填）<input value={labels} maxLength={96} onChange={event=>setLabels(event.currentTarget.value)} placeholder="如京都、清水寺、春天"/></label>
              <p>上传或替换时同时保存。图片和视频可按标签查找，JSON、CSV、Markdown 和纯文本还会生成加密摘要。</p>
            </div>
            <div className="qd-settings-form-actions">
              <PrivateMaterials inSettings/>
              <button type="button" className="qd-btn ghost" onClick={()=>void run({op:'list'})}>{files?'刷新列表':'查看在线资料'}</button>
              <button type="button" className="qd-btn primary" disabled={!projectId} onClick={()=>void run({op:'upload',projectId,labels})}>选择文件上传</button>
              {!!files?.length&&<button type="button" className="qd-btn ghost" onClick={()=>void run({op:'syncKey'})}>另存同步密钥</button>}
            </div>
            {files?.length===0 && <p>此账号暂无在线资料。</p>}
            {files?.map(file=>{
              const version={id:file.id,revision:file.revision};
              return <div className="qd-setting-row" key={file.id}>
                <div><strong>{file.name}</strong><p>{file.project} · 第 {file.revision} 版 · {Math.ceil(file.size/1024)} KiB</p></div>
                <div className="qd-settings-form-actions" role="group" aria-label={file.name}>
                  <button className="qd-btn ghost" type="button" disabled={!projectId} onClick={()=>void run({op:'download',projectId,...version})}>下载副本</button>
                  <button className="qd-btn ghost" type="button" disabled={!projectId} onClick={()=>void run({op:'upload',projectId,labels:labels||file.labels,...version})}>替换</button>
                  <button className="qd-btn ghost" type="button" onClick={()=>void run({op:'remove',...version})}>移除</button>
                </div>
              </div>;
            })}
          </>}
          {(page==='inspiration'||page==='explore') && <form className="qd-profile-form" onSubmit={event=>{
            event.preventDefault();setCards(undefined);void run({op:page,query});
          }}>
            <label>知识库关键词<input type="search" value={query} maxLength={96} required onChange={event=>{setQuery(event.currentTarget.value);setCards(undefined);}}/></label>
            <p>只提交这里填写的检索词。请勿输入私密资料。</p>
            <button className="qd-btn primary" type="submit" disabled={!query.trim()}>{page==='inspiration'?'找灵感':'搜索知识库'}</button>
            {cards?.length===0 && <p>未找到匹配的知识条目，请换一个关键词。</p>}
            {cards?.map((card,i)=><article key={i}><strong>{card.title}</strong><p>{card.excerpt}</p>{card.question&&<p>{card.question}</p>}</article>)}
          </form>}
          {page==='trip' && <form className="qd-profile-form" onChange={()=>setPreview(undefined)} onSubmit={event=>{
            event.preventDefault();
            const params=new FormData(event.currentTarget),value=(key:string)=>String(params.get(key)??'').trim();
            void run(kind==='flight'?{op:'preview',kind,from:value('from'),to:value('to'),date:value('date')}:
              {op:'preview',kind,city:value('city'),date:value('date'),checkout:value('checkout')});
          }}>
            <p>只生成查询条件。点击下方外部链接时，浏览器会把条件提交给 Google Travel。QuanDeck 不下单、不收款。</p>
            <label>查询类型 <select value={kind} onChange={e=>setKind(e.currentTarget.value as typeof kind)}><option value="flight">单程机票</option><option value="hotel">酒店</option></select></label>
            {kind==='flight'?<>
              <label>出发机场代码<input name="from" placeholder="HKG" required maxLength={3} pattern="[A-Za-z]{3}"/></label>
              <label>到达机场代码<input name="to" placeholder="NRT" required maxLength={3} pattern="[A-Za-z]{3}"/></label>
            </>:<label>城市<input name="city" required maxLength={60}/></label>}
            <label>{kind==='flight'?'出发日':'入住日'}<input type="date" name="date" required/></label>
            {kind==='hotel'&&<label>离店日<input type="date" name="checkout" required/></label>}
            <button type="submit" className="qd-btn ghost">预览查询</button>
            {preview && <><p>{preview.summary}</p><button className="qd-btn primary" type="button" onClick={()=>void run({op:'openPreview',ref:preview.ref})}>在 Google Travel 查询</button></>}
          </form>}
        </>}
      </fieldset>
      <p role="status" className="qd-setting-feedback">{busy?'正在处理…':message}</p>
    </>}
  </details>;
}
