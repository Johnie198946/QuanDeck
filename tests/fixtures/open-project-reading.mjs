import {conversation,recordDirectly} from './existing-conversation.mjs';

// Keep synthetic map calls and the local editor on the same test library.
export async function bindTestLibrary(page){
  await page.evaluate(()=>{
    const host=window.quandeckDesktop;
    if(!host || host.readKnowledge || host.compareKnowledge)throw Error('Expected an isolated map fixture');
    const key='quandeck.personal-knowledge.v1';
    host.readKnowledge=async()=>localStorage.getItem(key);
    host.compareKnowledge=async(previous,next)=>{
      if(localStorage.getItem(key)!==previous)return false;
      localStorage.setItem(key,next);
      return true;
    };
  });
}

// Project notes open the full reading workspace. Use a note's existing conversation.
export async function openProjectReading(page,title){
  const {chat,field,open}=conversation(page);
  const inLibrary=page.locator('.qds-start:not(.compact)');
  if(await inLibrary.isVisible()){
    await inLibrary.getByLabel('写下想法').fill('交流验证');
    await recordDirectly(inLibrary);
    const tab=page.getByRole('tab',{name:/^对话/}).first();
    const side=page.getByRole('button',{name:'展开批注与对话',exact:true});
    await tab.or(side).first().waitFor();
    if(!await tab.isVisible())await side.click();
    await tab.click();
  }else await open(true);
  await field.fill('打开笔记《'+title+'》');
  await field.press('Enter');
  await chat.waitFor({state:'detached'});
}
