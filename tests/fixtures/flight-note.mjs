// The synthetic desktop bridge is confined to a new, empty test context.
export const flightLibraryKey='quandeck.personal-knowledge.v1';
export async function startFlightNote(page,origin) {
  const key=flightLibraryKey;
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(origin);
  const nav=page.getByRole('navigation',{name:'主导航'});
  const notes=nav.getByRole('button',{name:'帮你记',exact:true});
  await notes.click();
  const prompt=page.getByLabel('写下想法',{exact:true});
  await prompt.waitFor();
  await page.evaluate(key=>{
    if(window.quandeckDesktop||localStorage.getItem(key)&&JSON.parse(localStorage.getItem(key)).notes.length)throw Error('Use a fresh test context');
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);return true;
      },
      onNoteAnswerProgress:handler=>{window.emit=handler;return ()=>{window.emit=undefined}},
      composeStudio:input=>window.localStudio(input),stopAssistant:id=>window.cancelStudio(id),
    };
  },key);
  await prompt.fill('我想去曼谷玩');
  await button('整理成').click();
  await button('规划旅行').click();
  const setup=page.getByRole('dialog',{name:'旅行条件'});
  await setup.getByRole('button',{name:/出行日期/}).click();
  const calendar=page.getByRole('dialog',{name:'出行日期'});
  await calendar.getByLabel('出行日期',{exact:true}).fill('2035年12月29日');
  await calendar.getByLabel('共几天').fill('12');
  await calendar.getByRole('button',{name:'确定',exact:true}).click();
  await setup.getByRole('button',{name:/同行人/}).click();
  await setup.getByRole('button',{name:'稍后决定',exact:true}).click();
  await setup.getByText('开始梳理').click();
  return {nav,notes};
}
