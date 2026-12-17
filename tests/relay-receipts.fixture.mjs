// Reopen a persisted pair of task replies shared by the acceptance and discard flows.
export async function seedRelayReceipts(page,{repository,noteTitle,taskTitles,fromHome}) {
  await page.evaluate(async ({repository,noteTitle,taskTitles,fromHome})=>{
    const {localDataSource:api} = await import(repository);
    const {noteDefaultDelivery}=await import('/src/data/noteRequirement.ts');
    const {noteSelectionTaskKey} = await import('/src/data/noteTaskSource.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected an isolated browser profile');
    const noteId = 'abu-dhabi-itinerary';
    const at = new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({
      schema:1,decisions:[],notes:[{id:noteId,title:noteTitle,body:taskTitles.join('\n'),
        createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]}],
    }));
    const itinerary = [
      '已整理本次查询的结果。', '',
      '| 日期 | 参观地点 | 开放时间 | 建议停留 | 换乘站点 | 预约说明 |',
      '|---|---|---|---|---|---|',
      ...Array.from({length:18},(_,i)=>'| 12 月 '+(i+1)+' 日 | 展览馆 '+(i+1)+' | 09:00 – 18:00 | 2 小时 | 博物馆站 | 提前一天预约 |'),
      '', '请保留预约凭证。',
    ].join('\n');
    const created = await api.createProject({name:noteTitle,timeZone:'Asia/Dubai'});
    if (!created.ok) throw Error(created.message);
    const {projectId} = created;
    for (const [index,title] of taskTitles.entries()) {
      const offset = index ? taskTitles[0].length+1 : 0;
      const source = {noteId,lineIndex:index,selection:{quote:title,offset}};
      const registration = await api.createTaskWithAttachments(title,[],projectId,{
        key:noteSelectionTaskKey(source,title),title,noteSource:source,dispatch:{agentId:'codex',logic:[]},
      });
      if (!registration.ok) throw Error(registration.message);
      const {taskId} = registration;
      await api.mutateRuntimeProject(projectId,project=>{
        const sid = 'session-'+index;
        const rid = 'reply-'+index;
        const task = project.tasks[taskId];
        task.sessionIds = [sid];
        if(fromHome && !index){
          const spec=project.collaboration.specs.find(s=>s.key===taskId);
          if(!spec)throw Error('Task requirement is missing');
          spec.reason='note-requirement';
          spec.goal=title;
          spec.criteria=[title];
          task.owner='agent';
          task.brief={background:'',plan:'',criteria:[],deliverable:noteDefaultDelivery};
        }
        project.sessions[sid] = {id:sid,taskId,agentId:'codex',origin:'dispatch',title,
          tokens:null,step:null,subAgents:[],status:'paused',startedAt:at,lastActivity:at,
          dispatchPhase:'acknowledged',rounds:[{id:rid,reply:index ? '[阅读汇报](briefing.html)' : itinerary,at}],
          runtime:{runId:'run-'+index,relay:true,purpose:'execution',projectId,taskId,
            reviewWaitInterrupted:true,stoppedConfirmed:true,finalReplyId:rid,
            ...(index===0 && !fromHome && {confirmedReplyId:rid}),taskInputIds:[task.inputs[0].id]},
        };
      });
    }
  },{repository,noteTitle,taskTitles,fromHome});
  await page.reload();
}
