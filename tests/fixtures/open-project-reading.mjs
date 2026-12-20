// Project notes open the full reading workspace. Ordinary notes use the unified annotation and task sidebar.
export async function openProjectReading(page,title){
  await page.getByRole('button',{name:'帮你记',exact:true}).first().waitFor();
  await page.keyboard.press('Control+j');
  const chat=page.getByRole('dialog',{name:'QuanDeck Chat'});
  const prompt=chat.getByRole('textbox',{name:'发消息给 Chat'});
  await prompt.fill('打开笔记《'+title+'》');
  await prompt.press('Enter');
  await chat.locator('.qchat-turn').last().getByRole('button',{name:'打开笔记'}).click();
  await chat.waitFor({state:'detached'});
}
