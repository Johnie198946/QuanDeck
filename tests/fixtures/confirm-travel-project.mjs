import assert from 'node:assert/strict';

// Collecting ideas is personal until the author explicitly chooses a project.
export async function confirmTravelProject(page,key,discoveryRequests){
  const prompt=page.getByRole('group',{name:'确认项目归属'});
  await prompt.waitFor();
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes[0],key);
  const id=discoveryRequests?discoveryRequests[0].noteId:(await read()).id;
  const checkPersonal=async()=>{
    const note=await read();
    if(discoveryRequests){
      assert.equal(discoveryRequests[0].discovery,true);
      assert.equal(note,undefined);
    }else assert.equal(note.studio.work?.owner,undefined);
  };
  await checkPersonal();
  await prompt.getByRole('button',{name:'新建项目',exact:true}).click();
  const name=await prompt.getByLabel('新项目名称').inputValue();
  assert.ok(name);
  await checkPersonal();
  await prompt.getByRole('button',{name:'创建并关联',exact:true}).click();
  await prompt.waitFor({state:'hidden'});
  const saved=await read();
  assert.equal(saved.id,id);
  assert.ok(saved.studio.work?.owner?.project);
  assert.equal(saved.studio.turns.at(-1).projectDecision,'linked');
  return saved;
}
