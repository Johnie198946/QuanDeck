import assert from 'node:assert/strict';

// Collecting ideas is personal until the author explicitly chooses a project.
export async function confirmTravelProject(page,key){
  const prompt=page.getByRole('group',{name:'确认项目归属'});
  await prompt.waitFor();
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  assert.equal((await read()).studio.work?.owner,undefined);
  const id=(await read()).id;
  await prompt.getByRole('button',{name:'新建项目',exact:true}).click();
  const name=await prompt.getByLabel('新项目名称').inputValue();
  assert.ok(name);
  assert.equal((await read()).studio.work?.owner,undefined);
  await prompt.getByRole('button',{name:'创建并关联',exact:true}).click();
  await prompt.waitFor({state:'hidden'});
  const saved=await read();
  assert.equal(saved.id,id);
  assert.ok(saved.studio.work?.owner?.project);
  assert.equal(saved.studio.turns.at(-1).projectDecision,'linked');
  return saved;
}
