import {conversation} from './existing-conversation.mjs';

// Project notes open the full reading workspace. Use a note's existing conversation.
export async function openProjectReading(page,title){
  const {chat,field,open}=conversation(page);
  const inLibrary=page.locator('.qds-start:not(.compact)');
  if(await inLibrary.isVisible()){
    await inLibrary.getByLabel('写下想法').fill('交流验证');
    await inLibrary.getByRole('button',{name:'直接记下',exact:true}).click();
    await page.getByRole('tab',{name:/^对话/}).first().click();
  }else await open(true);
  await field.fill('打开笔记《'+title+'》');
  await field.press('Enter');
  await chat.locator('.qchat-turn').last().getByRole('button',{name:'打开笔记'}).click();
  await chat.waitFor({state:'detached'});
}
