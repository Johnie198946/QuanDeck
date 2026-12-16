export async function seedReplyThreads(page,title){
  return page.evaluate(async title=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='two-requests',request='对比五月份从甲城出发到乙城的机票，优先查看直飞。';
    const intro=Array.from({length:25},(_,i)=>'行程记录 '+(i+1));
    const body=[...intro,request,'',request].join('\n\n');
    const now=Date.now(),time=minutes=>new Date(now-60000*minutes).toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title,body,revision:1,createdAt:time(120),updatedAt:time(0),attachments:[],history:[],expansions:[],
    }]}));
    const {projectId}=await api.createProject({name:title});
    let latestTask;
    for(const offset of [body.lastIndexOf(request),body.indexOf(request)]) {
      const first=offset===body.indexOf(request);
      const source={noteId,lineIndex:body.slice(0,offset).split('\n').length-1,selection:makeSelection(body,offset,offset+request.length)};
      const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{
        key:noteSelectionTaskKey(source,request),title:'双城机票对比',noteSource:source,
      });
      if(!first)latestTask=taskId;
      api.mutateRuntimeProject(projectId,project=>{
        const task=project.tasks[taskId],id=first?'earlier':'recent',at=time(first?20:1);
        task.sessionIds=[id];
        const rounds=first ? [{id:'old',reply:'上一轮回复。',at:time(30)},{id:'answer',reply:'第一次查询，只查到返程。',at}]
          : [{id:'answer',reply:'第二次查询，甲城出发有直飞方案。\n| 航班 | 时间 |\n| --- | --- |\n| 测试 | 16:45 |',at}];
        project.sessions[id]={id,taskId,agentId:'codex',origin:'dispatch',title:'比较机票',tokens:null,step:null,
          subAgents:[],status:'paused',startedAt:time(45),lastActivity:at,dispatchPhase:'acknowledged',rounds,
          runtime:{runId:'run-'+id,relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,
            stoppedConfirmed:true,finalReplyId:'answer',publicReplyIds:rounds.map(turn=>turn.id),taskInputIds:[task.inputs[0].id]}};
      });
    }
    return latestTask;
  },title);
}
