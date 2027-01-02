import assert from 'node:assert/strict';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1',title='春季开放日 · 现场手册';

export const examples=[
  ['选定开场展厅','报名人数为 72 人。两个展厅各有一个出口。\n\n| 场地 | 座位 | 步行 |\n| --- | ---: | --- |\n| 南厅 | 80 席 | 6 分钟 |\n| 西厅 | 60 席 | 3 分钟 |'],
  ['跟进开馆准备','东门还缺 1 名引导员。\n\n- [x] 核对报名名单\n- [x] 备齐版画材料\n- [x] 检查无障碍入口\n- [ ] 补齐东门引导员\n- [ ] 确认工坊钥匙交接'],
  ['安排参观路线','看完展，留 10 分钟去工坊。\n\n| 时间 | 地点 | 安排 |\n| --- | --- | --- |\n| 09:45 | 东门 | 签到并领取手册 |\n| 10:00 | 南厅 | 开场介绍 |\n| 10:20 | 展廊 | 找找两幅作品的不同，10:50 结束讲解 |\n| 11:00 | 工坊 | 一起做一张纪念卡 |'],
  ['校对邀请函','提前 15 分钟，改在东门集合。\n\n原文：请于 4 月 18 日 10:00 在西门集合，领取手册后入场。\n修改后：请于 4 月 18 日 09:45 在东门集合，领取手册后入场。'],
  ['挑选活动海报','为工坊入口准备了三张候选稿。\n\n[蓝色拱门](./a.png) · [春日新叶](./b.png) · ![日光山影](./c.png)'],
  ['分析报名趋势','4 月 16 日新增 16 人。\n\n| 日期 | 累计报名 |\n| --- | ---: |\n'+[32,36,42,44,48,64,72].map((n,i)=>'| 4/'+(11+i)+' | '+n+' 人 |').join('\n')],
  ['比较接待方案','来宾分组后从不同入口进场。\n\n| 维度 | 旧版 | 新版变化 | 主要区别 |\n| --- | --- | --- | --- |\n| 签到 | 统一排队 | 按颜色分组 | 减少入口等待 |\n| 材料 | 到场领取 | 分桌摆放 | 减少重复走动 |'],
  ['查阅参观须知','建议带队老师提前领取证件。\n\n团队通道只开放到上午十点半。\n\n[访客手册](https://guide.example/visit) · [团队预约须知](https://tour.example/book)'],
  ['确认联系时间','周五下午三点和场馆负责人通话。'],
];

export async function setupPreviewNote(page,jobs=examples.map(([title,reply])=>({title,rows:[{reply}]}))){
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const trigger=button('本篇任务 · '+jobs.length);
  const menu=page.getByRole('dialog',{name:'任务与结果'});
  const reader=page.getByRole('dialog',{name:'阅读任务回复'});
  const choice=i=>menu.locator('.qd-task-chip').filter({hasText:jobs[i].title});
  const draft=page.getByRole('textbox',{name:'向 Agent 提问'});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const open=async()=>{
    await page.reload();
    await button('帮你记').first().click({timeout:60000});
    if(!await trigger.isVisible())await button(title).first().click();
    await trigger.waitFor();
    const chat=page.getByRole('tab',{name:'对话',exact:true});
    if(await chat.isVisible()){await chat.click();await draft.waitFor()}
  };
  page.setDefaultTimeout(15000);
  let repository;
  page.on('request',request=>{
    const target=new URL(request.url());
    if(target.origin===url&&target.pathname==='/src/data/repository.ts')repository=target.href;
  });
  await page.goto(url,{timeout:60000});
  await button('帮你记').first().waitFor({timeout:60000});
  await page.evaluate(async ({key,title,jobs,repository})=>{
    if(window.quandeckDesktop||localStorage.getItem(key))throw Error('Expected an empty test workspace');
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const at=m=>new Date(Date.now()-m*60000).toISOString();
    const {projectId}=await api.createProject({name:'开放日筹备'});
    const noteId='guide';
    const body='## 现场安排\n\n上午十点开馆。每组 20 人，由志愿者带队前往南厅。\n\n## 开馆前核对\n\n'+
      jobs.map(({title},i)=>(i+1)+'. '+title).join('\n\n');
    const note={id:noteId,title,body,revision:1,createdAt:at(180),updatedAt:at(1),attachments:[],history:[],expansions:[],
      studio:{kind:'note',manual:true,fromExisting:true,seed:title,work:{owner:{project:projectId},refs:[]},turns:[],clips:[],favorites:[]}};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    for(const [i,{title:task,rows}] of jobs.entries()){
      const start=body.indexOf(task);
      const source={noteId,lineIndex:body.slice(0,start).split('\n').length-1,selection:makeSelection(body,start,start+task.length)};
      const {taskId}=await api.createTaskWithAttachments(task,[],projectId,{title:task,key:noteSelectionTaskKey(source,task),noteSource:source});
      api.mutateRuntimeProject(projectId,p=>{
        const current=p.tasks[taskId],sid='show-'+i;
        const rounds=rows.map(({reply},j)=>({id:sid+'-turn-'+j,reply,at:at(12+i*6+rows.length-j)}));
        current.createdAt=current.inputs[0].at=at(160);
        current.sessionIds=[sid];
        current.manualClosure={manual:'complete',at:at(3)};
        p.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:task,tokens:null,step:null,subAgents:[],
          status:'cancelled',startedAt:at(140),lastActivity:rounds.at(-1).at,dispatchPhase:'acknowledged',
          rounds,runtime:{runId:'run-'+i,relay:true,purpose:'execution',projectId,taskId,
            publicReplyIds:rounds.map(r=>r.id),stoppedConfirmed:true,taskInputIds:[current.inputs[0].id]}};
      });
    }
  },{key,title,jobs,repository});
  await open();
  return {trigger,menu,reader,choice,draft,button,read,open};
}

// Draw three small offline fixtures in the isolated context. Only the native
// attachment transport is replaced, after the application has opened the note.
export async function installPreviewFiles(page){
  await page.evaluate(async key=>{
    const make=async i=>{
      const canvas=document.createElement('canvas');
      canvas.width=360;canvas.height=490;
      const g=canvas.getContext('2d');
      const white='#fff3d4',ink='#103d3b';
      g.fillStyle=['#183e77',white,'#eb6037'][i];g.fillRect(0,0,360,490);
      g.fillStyle=i===1?ink:white;g.font='bold 16px sans-serif';g.fillText('PRINT STUDIO',24,38);
      g.fillText('04 / 18',273,38);g.font='bold 50px sans-serif';g.fillText('春季开放日',25,111);
      g.font='bold 20px sans-serif';g.fillText('MAKE YOUR OWN PRINT',26,146);
      if(i===0){
        g.lineWidth=6;g.strokeStyle=white;
        for(let x=0;x<13;x++){g.beginPath();g.arc(186,390,42+x*11,Math.PI,2*Math.PI);g.stroke()}
        g.fillStyle='#ed6133';g.beginPath();g.arc(92,212,44,0,2*Math.PI);g.fill();
      }else if(i===1){
        g.save();g.translate(180,300);
        for(let x=0;x<14;x++){g.rotate(Math.PI/7);g.fillStyle=x%2===0?ink:'#347867';g.beginPath();g.ellipse(0,84,24,56,.2,0,2*Math.PI);g.fill()}
        for(const [r,c] of [[52,'#e36432'],[23,white]]){g.beginPath();g.arc(0,0,r,0,2*Math.PI);g.fillStyle=c;g.fill()}
        g.restore();
      }else{
        g.fillStyle='#193c73';g.fillRect(24,186,312,219);
        g.fillStyle=white;g.beginPath();g.arc(262,239,32,0,2*Math.PI);g.fill();
        g.strokeStyle=white;g.lineWidth=5;
        for(let x=0;x<11;x++){g.beginPath();g.moveTo(24,386-x*8);g.lineTo(116,291-x*8);g.lineTo(253,408-x*8);g.lineTo(336,343-x*8);g.stroke()}
      }
      g.fillText('10:00     /     东门集合',26,462);
      return new Uint8Array(await (await new Promise(ok=>canvas.toBlob(ok))).arrayBuffer());
    };
    const files=await Promise.all([0,1,2].map(make));
    window.fileReads=[];
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);return true;
      },
      previewRunAttachment:async(id,path)=>{
        window.fileReads.push({id,path});
        const i=['./a.png','./b.png','./c.png'].indexOf(path);
        if(id!=='run-4'||i<0)throw Error('Unrecognized file');
        return {kind:'image',mime:'image/png',bytes:files[i],name:path};
      },
    };
  },key);
}
