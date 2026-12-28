// Synthetic project data is kept in this browser context. No live dispatches.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/project-work';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN'});
page.setDefaultTimeout(18000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
const names={project:'滨江公共图书馆',other:'社区放映季',third:'小城散步地图',first:'复核采光与阅读灯',later:'采购阅读灯样品',free:'整理读者访谈',agent:'核对中外文索引',stage:'空间与照明'};
const {project,other,third,first,later,free,agent,stage}=names;
const button=(name,scope=page)=>scope.getByRole('button',{name,exact:typeof name==='string'});
const click=(name,scope)=>button(name,scope).click();
const main=page.locator('main.qdesk:visible');
const nav=page.getByRole('navigation',{name:'项目管理视图'});
const inner=page.getByRole('navigation',{name:'项目空间页面'});
const space=page.locator('.qspace:visible');
const overview=space.locator('.qdesk-overview');
const drawer=page.locator('dialog.qps-task-drawer:visible');
const lane=id=>page.locator('.qpw-lane[data-lane="'+id+'"]:visible');
const card=(laneId,name)=>lane(laneId).getByRole('article',{name,exact:true});
const panel=(name)=>page.getByRole('dialog',{name,exact:true});
const settle=async()=>{
  await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-project-motion'));
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });
};
const shot=async name=>{
  await settle();
  await page.screenshot({path:join(out,name+'.png'),animations:'allow'});
};
const noSpill=async root=>{
  await settle();
  const result=await root.evaluate(el=>{
    const problem=[];
    for(const node of [el,...el.querySelectorAll('.qpw-nav,.qpw-toolbar,.qspace-top,.qdesk-canvas,.qpf-portfolio,.qpw,.qpt,.qpw-tr,.qpw-card,.qpw-today-row,.qpf-facts,.qpf-tools,.qdesk-line')]){
      if(node.clientWidth>0&&node.scrollWidth>node.clientWidth+2)problem.push([node.className,node.clientWidth,node.scrollWidth]);
    }
    return problem;
  });
  assert.deepEqual(result,[]);
};
const activate=async()=>{await button('帮你管').waitFor({timeout:90000});await click('帮你管');await main.waitFor();await settle();};
const setup=async()=>{
  await page.goto(origin,{timeout:90000});
  await button('帮你管').waitFor({timeout:90000});
  return page.evaluate(async({project,other,third,first,later,free,agent,stage})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {settleTask}=await import('/src/data/taskDisposition.ts');
    const {dateInZone}=await import('/src/data/timeline.ts');
    const {dateDay,dayText}=await import('/src/data/projectPlanning.ts');
    const checked=command=>{if(!command.ok)throw Error(command.message);return command;};
    const date=n=>dayText(dateDay(dateInZone(Date.now(),'Asia/Shanghai'))+n);
    const make=async(name,ownerName,days,color)=>checked(await api.createProject({name,ownerName,color,deadline:date(days),
      description:name===project?'开放前完成空间试用、阅读灯调试和读者回访。':''})).projectId;
    const another=await make(other,'宋琳',-1,'#ac4836');
    const map=await make(third,'我',17,'#5c7c9e');
    const id=await make(project,'许南',9,'#5d8974');
    const current=(p=id)=>api.getProjectSnapshot(p);
    const edit=async(change,p=id)=>checked(await api.updateProjectPlanning(p,{expectedRevision:(await current(p)).projectPlanning?.revision??0,...change}));
    const add=async(title,start,end,priority,p=id,milestone=false)=>{
      const created=checked(await api.createTaskWithAttachments(title,[],p,undefined,'manual'));
      if(start!=null||end!=null)await edit({kind:'task',taskId:created.taskId,
        fields:{start:start==null?undefined:date(start),end:end==null?undefined:date(end),priority,milestone}},p);
      return created.taskId;
    };
    const a=await add(first,-2,0,'P0');
    const b=await add(later,1,3,'P1');
    const c=await add(free);
    const d=await add(agent,0,2,'P2');
    await edit({kind:'subproject',action:'assign',taskId:d,expectedVersion:(await current()).collaboration.tasks[d].version,agentId:'校对助手'});
    const completed=await add('测量阅读区尺寸',-6,-3,'P1');
    await settleTask(api,await current(),completed,'complete');
    await add('开放日联合验收',null,7,'P0',id,true);
    await add('确认首映场次',-3,-1,'P0',another);
    const task=await add('联系主创确认映后对谈',-1,1,'P1',another);
    checked(await api.collaborate({type:'set_task_state',taskId:task,projectId:another,
      expectedVersion:(await current(another)).collaboration.tasks[task].version,idempotencyKey:crypto.randomUUID(),
      payload:{status:'blocked',reason:'等待片方确认档期'}}));
    await add('整理票务记录',0,2,'P2',another);
    const city=await add('踏勘老城步行路线',-1,2,'P1',map);
    checked(await api.collaborate({type:'set_task_state',taskId:city,projectId:map,
      expectedVersion:(await current(map)).collaboration.tasks[city].version,idempotencyKey:crypto.randomUUID(),payload:{status:'running'}}));
    await add('拍摄沿途路标与街角店招，核对街巷、无障碍出入口和公共交通路线',2,4,'P2',map);
    await add('完成插画校对',4,6,'P1',map);
    await edit({kind:'subproject',action:'add',name:stage});
    const phase=(await current()).projectPlanning.subprojects[0].id;
    for(const taskId of [a,b])await edit({kind:'subproject',action:'move',taskId,id:phase});
    return {id,another,a,b,c,d,phase,initial:date(0),moved:date(2),followStart:date(3),followEnd:date(5)};
  },names);
};
const read=ids=>page.evaluate(async id=>{
  const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
  const s=(await new LocalWorkdeckDataSource().listProjects()).find(p=>p.project.id===id);
  return {tasks:s.tasks,booking:s.projectPlanning,states:s.collaboration.tasks,sessions:Object.keys(s.sessions)};
},ids.id);

try{
  const ids=await setup();
  await page.reload({timeout:90000});
  await activate();
  const openProject=async()=>{await click('打开项目：'+project,main);await overview.waitFor();await settle();};
  const back=async()=>{await click('返回上一页',space);await main.waitFor();await settle();};
  const folder=button('打开项目：'+project,main);
  await folder.waitFor();
  assert.equal(await main.locator('.qpf-portfolio').getAttribute('data-layout'),'folders');
  assert.equal(await folder.locator('.qpf-sheet').count(),3);
  const front=folder.locator('.qpf-front');
  const transform=()=>front.evaluate(el=>getComputedStyle(el).transform);
  await page.mouse.move(1,1);await settle();
  const resting=await transform();
  await folder.hover();await settle();
  assert.notEqual(await transform(),resting);
  await shot('01-portfolio');
  const heights=await main.locator('.qdesk-row').evaluateAll(rows=>rows.map(r=>r.offsetHeight));
  assert.ok(Math.max(...heights)-Math.min(...heights)<=1,JSON.stringify(heights));
  await click('列表视图',main);
  await main.getByText('许南',{exact:true}).waitFor();
  await main.getByLabel('项目排序').selectOption('target');
  assert.equal(await main.locator('.qdesk-name').first().innerText(),other);
  await click(/有逾期/,main);
  assert.equal(await main.locator('.qdesk-row').count(),1);
  await click(/项目逾期，查看原因/,main);await shot('02-warning');
  const popup=page.locator('.qpf-reasons:popover-open');
  await button(/已逾期.*确认首映场次/,popup).waitFor();
  await page.keyboard.press('Escape');
  await click(/全部项目/,main);
  await main.getByRole('searchbox').fill('许南');
  assert.equal(await main.locator('.qdesk-row').count(),1);
  await main.getByRole('searchbox').fill('');
  await click('文件夹视图',main);
  await openProject();
  const risk='灯罩更换可能晚于试阅日',solution='已先借到两套样品';
  await click('登记风险',overview);
  const draft=panel('添加跟进事项');
  assert(await button('保存事项',draft).isDisabled());
  await draft.getByLabel('事项',{exact:true}).fill(risk);
  await draft.getByLabel('跟进人').fill('顾青');
  await draft.getByLabel('关联任务').selectOption(ids.a);
  await click('保存事项',draft);await draft.waitFor({state:'hidden'});
  await overview.getByText(risk,{exact:true}).waitFor();
  await back();
  await click(/有风险/,main);
  await click(/滨江公共图书馆 · 1 项风险，查看原因/,main);
  await click(/灯罩更换可能晚于试阅日/,popup);
  const edit=panel('编辑跟进事项');
  assert.equal(await edit.getByLabel('跟进人').inputValue(),'顾青');
  assert.equal(await edit.getByLabel('关联任务').inputValue(),ids.a);
  await click('处理事项',edit);
  const resolve=panel('记录处理结果');
  await resolve.getByRole('textbox').fill(solution);
  await click('确认处理',resolve);await resolve.waitFor({state:'hidden'});
  await folder.waitFor({state:'hidden'});
  assert.equal((await read(ids)).states[ids.a].status,'ready');
  await click(/全部项目/,main);await openProject();
  await overview.locator('.qpf-watch summary').click();
  await overview.getByText(solution,{exact:true}).click();
  await panel('处理结果').getByText('处理结果 · '+solution).waitFor();
  await click('取消',panel('处理结果'));
  await click('打开项目文件夹',overview);
  await page.locator('.qpf-library:popover-open').waitFor();await shot('03-folder');
  await page.keyboard.press('Escape');
  await page.locator('.qpf-library:popover-open').waitFor({state:'hidden'});
  await overview.locator('.qpf-trigger[aria-expanded="false"]').waitFor();
  assert.equal(await button('打开项目文件夹',overview).evaluate(n=>n.matches(':focus')),true);
  await click('任务',inner);
  await button('查看任务 '+first,space).waitFor();
  await click('任务操作 · '+free,space);await click('移动到子项目',page.locator(':popover-open'));
  await panel('移动到子项目').getByLabel('所属子项目').selectOption(ids.phase);
  await click('确认移动',panel('移动到子项目'));await panel('移动到子项目').waitFor({state:'hidden'});
  await space.locator('.qpw-table').getByRole('region',{name:stage}).getByRole('button',{name:'查看任务 '+free}).waitFor();
  assert.equal((await read(ids)).tasks[ids.c].subprojectId,ids.phase);
  await click(new RegExp('前置任务 · '+later),space);
  const dates=panel('任务排期');
  await dates.getByLabel('排期前置任务').selectOption(ids.a);
  await click('保存排期',dates);await dates.waitFor({state:'hidden'});
  assert.equal((await read(ids)).booking.scheduleAfter[ids.b],ids.a);
  await page.setViewportSize({width:1150,height:550});
  await space.evaluate(node=>{node.scrollTop=0});
  await settle();await page.mouse.move(650,420);await page.mouse.wheel(0,325);
  await page.waitForFunction(()=>document.querySelector('.qspace')?.scrollTop>80);
  const top=await space.locator('.qspace-top').boundingBox();
  assert.ok(top.y>=0&&top.y<2);
  assert.equal(await page.evaluate(()=>window.scrollY),0);
  await shot('04a-scroll');
  await space.evaluate(node=>{node.scrollTop=0});
  await page.setViewportSize({width:1440,height:900});
  await shot('04-tasks');
  await click('时间线',inner);
  await click('两周',space);
  await space.locator('.qpt-links g').first().waitFor({state:'attached'});await shot('05-timeline');
  const bar=button(new RegExp('调整时间线 · '+first),space);
  async function shift(){
    const r=await bar.boundingBox();
    const days=await space.locator('.qr-period-axis time').count();
    assert.equal(days,14);
    const axis=await space.locator('.qr-period-axis').boundingBox();
    const x=r.x+r.width/2,y=r.y+r.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+2*axis.width/days,y,{steps:10});await page.mouse.up();
    await dates.waitFor();
    assert.equal((await button('结束日期',dates).innerText()).trim(),ids.moved);
    await click('保存排期',dates);
    await panel('检查排期影响').waitFor();
  }
  await shift();await shot('06-impact');
  await click('取消',panel('检查排期影响'));await click('取消',dates);
  assert.equal((await read(ids)).booking.tasks[ids.a].end,ids.initial);
  await shift();await click('一并顺延 1 项',panel('检查排期影响'));
  await dates.waitFor({state:'hidden'});
  const moved=await read(ids);
  assert.equal(moved.booking.tasks[ids.a].end,ids.moved);
  assert.equal(moved.booking.tasks[ids.b].start,ids.followStart);
  assert.equal(moved.booking.tasks[ids.b].end,ids.followEnd);
  await click('六周',space);assert.equal(await space.locator('.qr-period-axis time').count(),6);
  await click('一周',space);assert.equal(await space.locator('.qr-period-axis time').count(),7);
  await space.getByLabel('甘特图完成状态').waitFor();
  await click('日程',inner);await space.getByLabel('筛选项目日程').waitFor();
  await click('时间线',inner);
  await back();
  await button('项目总览',nav).press('End');
  await card('pending',first).waitFor();
  await main.getByLabel('按项目筛选').selectOption(ids.id);
  assert.equal(await button('查看任务 确认首映场次',main).count(),0);
  await main.getByLabel('按执行人筛选').selectOption('agent');
  assert.equal(await main.locator('.qpw-card').count(),1);
  await main.getByLabel('按执行人筛选').selectOption('');
  const drag=async(from,to,name)=>card(from,name).dragTo(lane(to),{targetPosition:{x:85,y:155}});
  await drag('pending','done',agent);await panel('需要在任务中处理').waitFor();
  await click('取消',panel('需要在任务中处理'));
  assert.equal((await read(ids)).states[ids.d].status,'ready');
  await drag('pending','running',first);await card('running',first).waitFor();
  await click('查看任务 '+first,main);
  await button('写进展 · '+first,drawer).waitFor();
  assert.equal(await button('启动任务',drawer).count(),0);
  await click('关闭任务面板',drawer);
  await drag('running','blocked',first);
  const reason=panel('标记受阻');
  assert.equal(await button('标记受阻',reason).isDisabled(),true);
  await reason.getByLabel('受阻原因').fill('等供应商提供色温表');
  await click('标记受阻',reason);
  await card('blocked',first).getByText('等供应商提供色温表',{exact:true}).waitFor();
  await shot('07-blocked');
  await button('任务操作 · '+first,main).press('Enter');
  await button('移至进行中',page.locator(':popover-open')).press('Enter');
  await card('running',first).waitFor();
  await main.getByLabel('按项目筛选').selectOption('');await shot('08-board');
  await click('我的今天',nav);
  await button('查看任务 '+first,main).waitFor();
  assert.equal(await button('查看任务 '+agent,main).count(),0);
  const unscheduled=button(/尚未排期/,main);
  if(await unscheduled.getAttribute('aria-expanded')==='false')await unscheduled.click();
  await click('加入今天 · '+free,main);
  await button('移出今天 · '+free,main).waitFor();
  assert.equal((await read(ids)).booking.tasks[ids.c]?.end,undefined);
  await button('开始 · '+free,main).waitFor();
  await main.evaluate(node=>{node.scrollTop=0});
  await shot('09-today');
  await click('完成任务 · '+first,main);await click('取消',panel('完成任务？'));
  assert.equal((await read(ids)).states[ids.a].status,'running');
  await click('完成任务 · '+first,main);await click('确认完成',panel('完成任务？'));
  await click('任务看板',nav);await card('done',first).waitFor();
  await drag('done','pending',first);await click('重新打开',panel('重新打开？'));
  await card('pending',first).waitFor();
  await page.reload({timeout:90000});await activate();
  await click('我的今天',nav);await button('移出今天 · '+free,main).waitFor();
  await click('移出今天 · '+free,main);
  await click('项目总览',nav);await openProject();
  await click('看板',inner);await card('pending',first).waitFor();
  const stored=await read(ids);
  assert.equal(stored.booking.tasks[ids.b].end,ids.followEnd);
  assert.equal(stored.states[ids.a].status,'ready');
  assert.deepEqual(stored.sessions,[]);
  await back();
  await page.emulateMedia({reducedMotion:'reduce'});await page.mouse.move(1,1);await settle();
  const quiet=await transform();await folder.hover();await settle();assert.equal(await transform(),quiet);
  for(const [width,height] of [[1920,960],[1280,768],[1024,760],[800,680],[390,844],[320,680]]){
    await page.setViewportSize({width,height});
    await noSpill(main);
    await click('列表视图',main);await noSpill(main);
    await click('文件夹视图',main);
    await click('我的今天',nav);await noSpill(main);
    await click('任务看板',nav);await noSpill(main);
    await click('项目总览',nav);await openProject();await noSpill(space);
    for(const view of ['任务','时间线','看板','资料与成果']){
      await click(view,inner);await noSpill(space);
      if(width===390&&view!=='资料与成果')await shot('narrow-'+view);
      if(width<=800&&view==='看板'){
        await click(/前往已完成列/,space);
        assert.equal(await lane('done').evaluate(node=>node.matches(':focus')),true);
        const bound=await space.locator('.qpw-board').boundingBox(),last=await lane('done').boundingBox();
        assert.ok(last.x+last.width<=bound.x+bound.width+2);
      }
    }
    await back();
  }
  await page.setViewportSize({width:1360,height:780});
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    for(const name of ['清理读书角','出版社征稿','科普讲座季','公共空间与社区托育中心联合开展的春季儿童周末自然共读活动及志愿者培训','图书馆志愿者面试']){
      const made=await api.createProject({name,ownerName:'城市公共阅读志愿者服务中心协调办公室',deadline:'2029-02-21'});
      if(!made.ok)throw Error(made.message);
    }
    localStorage.removeItem('quandeck.projects.layout.v1');
  });
  await page.reload({timeout:90000});await activate();
  await button('打开项目：清理读书角',main).waitFor();
  assert.equal(await main.locator('.qpf-portfolio').getAttribute('data-layout'),'list');
  assert.equal(await main.locator('.qdesk-row').count(),8);
  await shot('10-list');
  await page.mouse.move(530,525);await page.mouse.wheel(0,370);
  await page.waitForFunction(()=>document.querySelector('.qdesk')?.scrollTop>100);
  assert.equal(await page.evaluate(()=>window.scrollY),0);
  assert.ok(Math.abs((await nav.boundingBox()).y)<2);
  await click('我的今天',nav);await settle();
  assert.equal(await main.evaluate(node=>node.scrollTop),0);
  await click('项目总览',nav);await settle();
  for(const width of [1440,1100,1030,950,940,930,920,910,860,650,390,320]){
    await page.setViewportSize({width,height:820});
    await noSpill(main);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1));
    await click('文件夹视图',main);await noSpill(main);
    await click('列表视图',main);
  }
  await click('文件夹视图',main);
  await page.reload({timeout:90000});await activate();
  await button('打开项目：清理读书角',main).waitFor();
  assert.equal(await main.locator('.qpf-portfolio').getAttribute('data-layout'),'folders');
  assert.deepEqual(errors,[]);
  console.log('PASS project work · folders, risk, phases, linked dates, cancel/confirm, drag, review guard, today, reload, reduced effects, risk history, six full widths and twelve portfolio widths');
}catch(error){
  console.error(errors,(await page.locator('body').innerText()).slice(-1050));
  await page.screenshot({path:join(out,'failure.png')}).catch(()=>{});throw error;
}finally{await browser.close();}
