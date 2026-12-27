export const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const key = 'quandeck.personal-knowledge.v1';

// Only the native bridge is a fixture. Load the real UI and repository,
// deny all external traffic and record attempted preview and Agent calls.
export async function collectionPage(newPage,platform='darwin') {
  const page = await newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(12000);
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(({key,platform}) => {
    if (!localStorage.getItem(key)) {
      const at = new Date().toISOString();
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[
        {id:'route',title:'行前调研',body:'比较机场交通预算。',createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
      ]}));
    }
    let data;
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify([
      {id:'codex',tool:'codex',connectionId:'test',projectPath:'/test'}
    ]));
    window.turns = [];
    window.previews = [];
    window.openedPages = [];
    window.enableSelectionAccessCalls = 0;
    window.quandeckDesktop = {
      platform,
      bootstrap:async () => {
        const {localDataSource} = await import('/src/data/repository.ts');
        data = localDataSource;
        return {};
      },
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      externalSelectionAccessibility: async prompt => {
        if (prompt) window.enableSelectionAccessCalls++;
        return !!window.enableSelectionAccessCalls;
      },
      onStorageError:() => () => {},
      onNavigate:() => () => {},
      onSnapshot:fn => data.subscribe(fn),
      command:(name,args) => data[name](...args),
      onExternalCollect:fn => {
        window.collect = fn;
        return () => { if (window.collect === fn) delete window.collect; };
      },
      readKnowledge:async () => localStorage.getItem(key),
      compareKnowledge:async (before,next) => {
        if (localStorage.getItem(key) !== before) return false;
        localStorage.setItem(key,next);
        return true;
      },
      sharedPreview:async href => {
        window.previews.push(href);
        return {platform:'example.org',source:'城市观察',title:'车站施工进度'};
      },
      openTaskWebPreview:async href=>{window.openedPages.push(href);},
      expandKnowledge:async turn => {
        window.turns.push(turn);
        if (window.turns.length === 1) throw Error('测试连接暂时不可用');
        return {answer:'## 内容概要\n\n- 记录了 **机场列车** 票价。\n\n## 对本篇笔记的意义\n\n可用于 **比较交通预算**。',sourceIds:[turn.noteId]};
      },
    };
    if(platform!=='darwin')delete window.quandeckDesktop.externalSelectionAccessibility;
  },{key,platform});
  await page.goto(origin,{timeout:50000});
  await page.waitForFunction(() => typeof window.collect === 'function',undefined,{timeout:50000});
  const picker = page.getByRole('dialog',{name:'收藏到笔记'});
  const notes = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).notes,key);
  const capture = text => page.evaluate(text => window.collect({text}),text);
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const close=()=>picker.waitFor({state:'hidden'});
  return {page,key,picker,notes,capture,button,close};
}
