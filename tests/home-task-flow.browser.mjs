import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch(process.platform==='darwin'?{executablePath:(await import('node:os')).homedir()+'/.codex/browser-tests/chromium'}:{});
try{
  const page=await browser.newPage({viewport:{width:1330,height:920},timezoneId:'Asia/Shanghai'});
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-12-01T08:00:00+08:00'));
  await page.addInitScript(()=>{
    window.LanguageModel={
      availability:async()=> 'available',
      create:async()=>({
        destroy(){},
        promptStreaming(prompt){
          const value=prompt.includes('我的选择') ? {kind:'proposal',title:'制作验收页',background:'给审核方提供一页说明',plan:'生成并打开页面核对',deliverable:'HTML 文件与文字摘要',criteria:['页面可阅读']}: {kind:'question',question:'需要什么交付格式？',options:['可打开的 HTML','纯文本说明']};
          return new ReadableStream({start(controller){
            const fence=String.fromCharCode(96).repeat(3);
            controller.enqueue('已核对公开字段。\n\n'+fence+'quandeck-brief\n'+JSON.stringify(value)+'\n'+fence);
            controller.close();
          }});
        },
      }),
    };
  });
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4390');
  const taskArea=page.getByRole('region',{name:'任务管理'});
  await taskArea.getByRole('button',{name:'新建任务',exact:true}).click();
  const wizard=page.getByRole('dialog',{name:'新建任务'});
  assert.ok(await wizard.getByRole('button',{name:'下一步'}).isDisabled());
  await wizard.getByLabel('项目名称').fill('任务流程验收');
  await wizard.getByRole('button',{name:'下一步'}).click();
  assert.ok(await wizard.getByRole('button',{name:'创建任务'}).isDisabled());
  await wizard.getByLabel('任务名称').fill('撰写交付页');
  await wizard.getByRole('button',{name:'补充要求'}).click();
  await wizard.getByLabel('任务背景').fill('便于阅读成果');
  await wizard.getByLabel('方案',{exact:true}).fill('核对链接');
  await wizard.getByLabel('输出物').fill('交付页 HTML');
  await wizard.getByLabel('交付标准').fill('链接正确\n有摘要');
  await wizard.getByRole('button',{name:'创建任务'}).click();
  await wizard.waitFor({state:'detached'});
  const data=await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createScheduleTodo,readKnowledge,saveNoteTodoOutcome}=await import('/src/data/knowledgeStore.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    const {saveOutputFile}=await import('/src/data/outputFiles.ts');
    const first=(await api.listProjects())[0];
    const original=Object.values(first.tasks)[0];
    const text='AI 核对报告';
    const task=await api.createTaskWithAttachments(text,[],first.project.id,{key:noteTaskKey('demo-flow-note',0,text),title:'验收',noteSource:{noteId:'demo-flow-note',lineIndex:0},schedule:{date:'2026-12-01',start:'20:00'}});
    await api.setTaskOwner(task.taskId,'agent');
    await createScheduleTodo('预览归档结果','2026-12-01','09:00','Asia/Shanghai');
    const note=(await readKnowledge()).notes[0];
    const file=await saveOutputFile('personal-knowledge',new File(['<h1>报告预览正文</h1>'],'报告.html',{type:'text/html'}));
    await saveNoteTodoOutcome(note.id,note.todos[0].id,{text:'已复核报告',url:'',appendFiles:[file],finish:true,expectedAt:null});
    return {projectId:first.project.id,originalTaskId:original.id,brief:original.brief,aiTaskId:task.taskId};
  });
  assert.equal(data.brief.deliverable,'交付页 HTML');
  await page.reload();
  const schedule=page.getByRole('region',{name:'日程',exact:true});
  const row=schedule.getByRole('list',{name:'日程事项'}).getByRole('listitem').filter({hasText:'AI 核对报告'});
  await row.getByRole('button',{name:'查看日程 AI 核对报告',exact:true}).click();
  const detail=page.getByRole('dialog',{name:'AI 核对报告',exact:true});
  await detail.locator('summary[aria-label="更多日程操作"]').click();
  await detail.getByRole('button',{name:'完成任务 · AI 核对报告',exact:true}).click();
  const completion=page.getByRole('dialog').filter({has:page.getByRole('button',{name:'确认完成'})});
  await completion.getByLabel(/完成说明/).fill('人工跟进结束');
  await completion.getByRole('button',{name:'确认完成'}).click();
  await completion.waitFor({state:'detached'});
  await detail.getByRole('button',{name:'重新打开 · AI 核对报告',exact:true}).waitFor();
  assert.equal(await detail.getByRole('button',{name:'完成任务 · AI 核对报告'}).count(),0);
  await detail.getByRole('button',{name:'关闭详情'}).click();
  await taskArea.getByRole('button',{name:'展开任务管理'}).click();
  await taskArea.getByRole('button',{name:'甘特图',exact:true}).click();
  const gantt=page.locator('.qhg-task').filter({hasText:'AI 核对报告'});
  // The fixture was manually completed above. Its real finish point now
  // supersedes the estimated range and must not invent an Agent start.
  await gantt.getByText(/已完成.*排期 12-01 08:00.*暂无执行开始记录/).waitFor();
  await gantt.getByText('完成 08:00',{exact:true}).waitFor();
  assert.equal(await gantt.getByTitle(/创建至预计结束/).count(),0);
  await taskArea.getByRole('button',{name:'收起任务管理'}).click();
  await schedule.getByRole('button',{name:'展开日程'}).click();
  await schedule.getByRole('button',{name:/^成果库/}).click();
  await schedule.getByRole('button',{name:/报告.html/}).first().click();
  const preview=schedule.getByRole('region',{name:'成果预览'});
  await preview.getByText('已复核报告').waitFor();
  await preview.frameLocator('iframe[title*="报告.html"]').getByText('报告预览正文').waitFor();
  await schedule.getByRole('button',{name:'收起成果库',exact:true}).click();
  await taskArea.getByRole('button',{name:'展开任务管理'}).click();
  await taskArea.getByRole('button',{name:'甘特图',exact:true}).click();
  await taskArea.getByRole('button',{name:'打开项目 任务流程验收',exact:true}).click();
  await page.getByRole('main',{name:'项目空间'}).getByRole('button',{name:'项目对话',exact:true}).click();
  const chat=page.getByRole('region',{name:'项目对话消息'});
  await chat.getByRole('textbox',{name:'项目消息'}).fill('基于我的项目说明，帮我填写对应的内容');
  await chat.getByRole('textbox',{name:'项目消息'}).press('Enter');
  await chat.getByRole('button',{name:'可打开的 HTML',exact:true}).click();
  const proposed=chat.getByRole('region',{name:'任务字段建议'});
  await proposed.getByText('HTML 文件与文字摘要',{exact:true}).waitFor();
  await proposed.getByRole('combobox',{name:'应用到'}).selectOption(data.originalTaskId);
  await proposed.getByRole('button',{name:'应用任务字段'}).click();
  await proposed.getByText('已保存到任务').waitFor();
  assert.equal(await page.evaluate(async ids=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const snapshot=await api.getProjectSnapshot(ids.projectId);
    return snapshot.tasks[ids.originalTaskId].brief.deliverable;
  },data),'HTML 文件与文字摘要');
  console.log('PASS · linked project and task, AI schedule completion, actual-completion Gantt, HTML and text preview, chat choice and saved brief.');
}finally{try{await Promise.all(browser.contexts().map(context=>context.close()))}finally{await browser.close()}}
