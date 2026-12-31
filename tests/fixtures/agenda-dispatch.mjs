import {installNoteBridge} from '../note-dispatch-fixture.mjs';

// Same-titled reminders at 15:00 and 18:00. Only the first owns a project task.
export async function calendarFixture(page){
  await installNoteBridge(page,{projectName:'开放日筹备',relayTasks:true,parallel:true,agentCount:4,multiTurn:true,withBrief:true});
  await page.addInitScript(()=>{
    const ids=['codex','antigravity','claude','hermes'];
    const profiles=ids.map((tool,i)=>({id:'id-'+tool,agentId:tool,tool,scope:'application',
      displayName:['Codex','Antigravity','Claude Code','Hermes'][i],projectPath:'/isolated/notes-ui',
      connectionId:i?'isolated-'+tool:'isolated',capabilities:{dispatch:true}}));
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(profiles));
    window.availableCount=2;
    // One obsolete project binding, one live connection with no task capability.
    window.addEventListener('DOMContentLoaded',()=>{
      window.quandeckDesktop.agentGateway=async route=>route==='/v1/connections'
        ?{connections:[...profiles.slice(0,window.availableCount),{...profiles[3],capabilities:{dispatch:false}}]}:{};
      window.dispatchEvent(new Event('quandeck:agent-configured'));
    });
  });
  const change=n=>page.evaluate(n=>{window.availableCount=n;window.dispatchEvent(new Event('quandeck:agent-configured'));},n);
  const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
  return {change,calls};
}

export async function seedAgenda(page,base,title){
  await page.goto(base,{timeout:45000});
  await page.waitForFunction(()=>!!window.noteDispatchRuntime);
  const ref=await page.evaluate(async title=>{
    const api=window.noteDispatchRuntime;
    const project=(await api.listProjects())[0].project.id;
    const {createScheduleTodo}=await import('/src/data/knowledgeStore.ts');
    const {registerProjectTodo}=await import('/src/data/projectTodo.ts');
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const day=(await import('/src/data/timeline.ts')).dateInZone(Date.now(),zone);
    const ref=await createScheduleTodo(title,day,'15:00',zone,'first');
    await createScheduleTodo(title,day,'18:00',zone,'second');
    const id=await registerProjectTodo(api,project,ref);
    if(await registerProjectTodo(api,project,ref)!==id)throw Error('duplicate task');
    return {id,...ref};
  },title);
  await page.reload({timeout:45000});
  return ref;
}
