'use strict';
(() => {
  const byId=id=>document.getElementById(id);
  const dialog=byId('document'), results=byId('results');
  const notice=(text,error=false)=>{
    byId('message').textContent=text;
    byId('message').classList.toggle('error',error);
  };
  const labels={401:'请检查验证码，或重新登录。',403:'你的账号暂时无法访问此内容。',404:'未找到这篇资料。',409:'协议已更新，请重新阅读。',429:'请求太频繁，请稍后再试。'};
  let token='',version='',generation=0,timer,working=false,pending=[],controller;
  const show=screen=>{
    for(const id of ['signin','pending','library'])byId(id).hidden=screen!==id;
    byId('exit').hidden=!token;
  };
  function reset(){
    generation++;
    controller?.abort();
    token=version='';
    dialog.close();
    byId('body').textContent=byId('heading').textContent='';
    byId('login').reset();
    byId('search').reset();
    byId('consent').checked=false;
    pending=[];results.replaceChildren();byId('more').hidden=true;
    byId('summary').textContent='知识库目录';
    show('signin');notice('');byId('phone').focus();
  }
  async function api(path,{method='GET',body,anonymous=false}={}){
    const headers={Accept:'application/json'};
    if(!anonymous && token)headers.Authorization='Bearer '+token;
    if(body)headers['Content-Type']='application/json';
    const response=await fetch(path,{headers,method,body:body?JSON.stringify(body):undefined,credentials:'omit',
      redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
    if(!response.ok){
      const error=Error(labels[response.status]||'暂时无法读取，请稍后重试。');
      error.status=response.status;
      throw error;
    }
    return response.json();
  }
  async function run(action){
    if(working)return;
    working=true;
    const current=generation;
    controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),20000);
    document.querySelector('main').setAttribute('aria-busy','true');
    notice('正在处理…');
    try{
      const outcome=await action();
      if(generation===current)notice(outcome||'');
    }catch(error){
      if(generation!==current)return;
      if(error.status===401 && token)reset();
      if(error.status===428 && token){ show('pending');byId('review').focus(); }
      else notice(labels[error.status]||'无法完成操作，请检查网络后重试。',true);
    }finally{
      clearTimeout(timeout);working=false;
      document.querySelector('main').removeAttribute('aria-busy');
    }
  }
  function read(title,text,confirm=false){
    byId('heading').textContent=title;
    byId('body').textContent=text;
    byId('confirm').hidden=!confirm;
    byId('consent').checked=false;byId('accept').disabled=true;
    dialog.showModal();
    byId('body').scrollTop=0;
  }
  function agreement(){
    return run(async()=>{
      const data=await api('/api/v1/legal/agreement',{anonymous:true});
      if(!data.version || !data.sections?.length)throw Error();
      const body=data.sections.map(part=>part.title+'\n'+part.clauses.join('\n')).join('\n\n');
      version=data.version;
      read(data.title+' · '+version,body,!!token);
    });
  }
  function slugFor(item){
    const slug=item.slug||(/^wiki\/.+\.md$/.test(item.path)?item.path.slice(5,-3):'');
    if(!slug||typeof slug!=='string'||slug.split('/').some(v=>!v || v==='.' || v==='..' || v.includes('\\')))return '';
    return slug.split('/').map(encodeURIComponent).join('/');
  }
  function more(){
    const fragment=document.createDocumentFragment();
    for(const item of pending.splice(0,40)){
      const row=document.createElement('li'),slug=slugFor(item);
      const heading=document.createElement(slug?'button':'strong');
      heading.textContent=item.title||item.slug||'未命名资料';
      if(slug)heading.onclick=()=>run(async()=>{
        const doc=await api('/api/knowledge/wiki/'+slug);
        read(doc.title,doc.content||'这篇资料没有正文。');
      });
      row.append(heading);
      const info=item.snippet||(Array.isArray(item.tags)?item.tags.join(' · '):'');
      if(info){const p=document.createElement('p');p.textContent=info;row.append(p);}
      fragment.append(row);
    }
    results.append(fragment);
    byId('more').hidden=!pending.length;
  }
  async function catalog(query=''){
    results.replaceChildren();byId('more').hidden=true;
    byId('summary').textContent=query?'搜索结果':'知识库目录';
    const result=await api('/api/knowledge/'+(query?'search?limit=30&q='+encodeURIComponent(query):'wiki'));
    pending=query?result.docs:result.entries;
    if(!Array.isArray(pending))throw Error();
    byId('summary').textContent=pending.length?(query?'搜索结果':'知识库目录')+' · '+pending.length:
      (query?'没有匹配的资料，请换一个关键词。':'暂无可阅读的资料。');
    more();byId('summary').focus();
  }
  async function enter(){
    await api('/api/v1/me/session');
    show('library');byId('query').focus();
    return '输入关键词搜索，或查看知识库目录。';
  }
  byId('send').onclick=()=>{
    if(!byId('phone').reportValidity())return;
    run(async()=>{
      const phone=byId('phone').value;
      const sent=await api('/api/v1/auth/phone/send-code',{method:'POST',body:{phone},anonymous:true});
      if(!sent.success)throw Error();
      const button=byId('send');
      button.disabled=true;
      let remaining=60;
      button.textContent=remaining+' 秒后重发';
      clearInterval(timer);
      timer=setInterval(()=>{
        remaining--;
        button.textContent=remaining?remaining+' 秒后重发':'获取验证码';
        if(!remaining){clearInterval(timer);button.disabled=false;}
      },1000);
      byId('code').focus();
      return '验证码已发送，请查看短信。';
    });
  };
  byId('login').onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const body={phone:byId('phone').value,code:byId('code').value};
      byId('code').value='';
      const login=await api('/api/v1/auth/phone/login',{method:'POST',body,anonymous:true});
      const bearer=login.access_token||login.token;
      if(!login.success || typeof bearer!=='string' || !bearer)throw Error();
      byId('phone').value='';token=bearer;show('pending');
      return enter();
    });
  };
  byId('agreement').onclick=byId('review').onclick=agreement;
  byId('consent').onchange=()=>{byId('accept').disabled=!byId('consent').checked;};
  byId('accept').onclick=()=>{
    if(!token||!version||!byId('consent').checked)return;
    dialog.close();
    run(async()=>{
      await api('/api/v1/me/agreement-acceptance',{method:'PUT',
        body:{agreement_version:version,source:'web',idempotency_key:crypto.randomUUID()}});
      return enter();
    });
  };
  byId('search').onsubmit=event=>{
    event.preventDefault();
    const query=byId('query').value.trim();
    if(query)run(()=>catalog(query));
  };
  byId('all').onclick=()=>{byId('query').value='';run(()=>catalog());};
  byId('more').onclick=more;
  byId('close').onclick=()=>dialog.close();
  byId('exit').onclick=reset;
  window.addEventListener('pagehide',reset);
})();
