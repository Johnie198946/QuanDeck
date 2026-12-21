import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readTravelReceipt} from '../../desktop/app/travel-receipt.mjs';

const project='展会选址';
function conversation(title,requests){
  const id=randomUUID(),at=new Date().toISOString();
  const turns=requests.map((question,i)=>{
    const requestId=randomUUID(),time=new Date(Date.now()+1000*i).toISOString();
    return {at:time,id:requestId,question,mode:'note',memoryScope:'',
      result:{at:time,noteId:id,requestId,revision:1,mode:'note',sourceIds:[id+'@1'],stats:[],
        raw:'private response',shape:readTravelReceipt({answer:'建议先核对场地。'})}};
  });
  return {id,title,body:requests[0],revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],
    studio:{kind:'note',seed:requests[0],turns,clips:[],favorites:[]}};
}
export function examples(){
  return [conversation('场地安排',['展览定在周二。','需要容纳两百人。']),conversation('展期变更',['展览改到周三。','需要容纳两百人。'])];
}
export async function exerciseAssociations(page,notes,read,recall){
  const nav=page.getByRole('navigation',{name:'主导航'});
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true}).first();
  const dialog=page.getByRole('dialog',{name:'项目与参考资料',exact:true});
  for(const [index,note] of notes.entries()){
    await button('帮你记',nav).click();
    const item=page.getByText(note.title,{exact:true}).first();
    if(!await item.isVisible()&&await button('笔记库').isVisible())await button('笔记库').click();
    await item.click();
    await button('所属项目').click();
    await dialog.waitFor();
    if(!index){
      await button('新建项目或子项目',dialog).click();
      await dialog.getByLabel('新项目名称').fill(project);
      await button('创建并选中',dialog).click();
      await button(project,dialog).waitFor();
    }else await button(project,dialog).click();
    assert.doesNotMatch(await dialog.innerText(),/会话摘要|勾选记忆|核对摘要|展览定在|需要容纳/);
    assert.equal((await read()).find(v=>v.id===note.id).studio.work,undefined);
    await button('确认',dialog).click();
    await dialog.waitFor({state:'hidden'});
    await page.locator('.qdw-root').waitFor();
    const saved=(await read()).find(v=>v.id===note.id);
    const id=saved.studio.work.owner.project;
    assert.ok(saved.studio.turns.every(t=>t.memoryScope===JSON.stringify([id,''])));
    const rows=await recall(id);
    assert.equal(rows.length,index?3:2);
    assert.equal(rows.filter(r=>r.review).length,index?2:0);
    assert.equal(rows.filter(r=>r.request==='需要容纳两百人。').length,1);
    await button('首页',nav).click();
  }
  console.log('Plain chat to new and existing project, automatic ingestion, de-duplication and conflict handling passed');
}
