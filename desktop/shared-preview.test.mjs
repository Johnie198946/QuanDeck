import test from 'node:test';
import assert from 'node:assert/strict';
import {createRedNoteReader,redNoteId} from './app/share-browser.mjs';
import {EventEmitter} from 'node:events';
import {createSharedPreview,shareMetadata} from './app/shared-preview.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+y4eUAAAAASUVORK5CYII=','base64');
const resolve=async()=>[{address:'8.8.8.8',family:4}];
const host='https://mp.weixin.qq.com/s/article';

test('share cards read inert platform metadata and escaped fields',()=>{
  assert.deepEqual(shareMetadata('<meta content="Hi &amp; you" property="og:title"><meta name="description" content="Excerpt"><meta property="og:image" content="https://mmbiz.qpic.cn/1">'),
    {title:'Hi & you',description:'Excerpt',cover:'https://mmbiz.qpic.cn/1'});
  assert.deepEqual(shareMetadata('<script>var msg_title = "标题"; var msg_desc = "摘录"; var msg_cdn_url = "https://mmbiz.qpic.cn/post.jpg";throw Error()</script>'),
    {title:'标题',description:'摘录',cover:'https://mmbiz.qpic.cn/post.jpg'});
  assert.deepEqual(shareMetadata('<title>安全验证</title>'),{});
});

test('original share title, caption and image survive short links and a cache restart',async()=>{
  for(const [platform,page,target,image] of [
    ['微信',host,host,'https://mmbiz.qpic.cn/abc'],
    ['小红书','https://xhslink.com/a','https://www.xiaohongshu.com/explore/b','https://sns-webpic.xhscdn.com/a'],
    ['抖音','https://v.douyin.com/a','https://www.douyin.com/video/2','https://p3.douyinpic.com/cover'],
  ]){
    const saved=new Map(),requests=[];
    const options={resolve,read:key=>saved.get(key),write:(key,data)=>saved.set(key,data),
      fetchPage:async(url,addresses,signal,asset,limit,head)=>{
        requests.push(url.href);assert.deepEqual(addresses,await resolve());assert.ok(!signal.aborted);
        assert.equal(head,!asset);
        if(asset){assert.equal(url.href,image);return {bytes:png};}
        if(url.href!==target)return {redirect:target};
        return {text:'<title>原帖</title><meta name="description" content="原文说明"><meta property="og:image" content="'+image+'">'};
      }};
    const get=createSharedPreview(options);
    const [card,same]=await Promise.all([get(page),get(page+'#hash')]);
    assert.equal(card.platform,platform);assert.deepEqual(card,same);assert.equal(card.title,'原帖');
    assert.equal(card.description,'原文说明');assert.equal(card.image,'data:image/png;base64,'+png.toString('base64'));
    assert.equal(saved.size,1);
    assert.deepEqual(await createSharedPreview(options)(page),card);
    assert.deepEqual(requests,page===target?[page,image]:[page,target,image]);
  }
});

test('unsupported and restricted pages use only the user-supplied fallback; no private-address fetch',async()=>{
  let requests=0;
  const get=createSharedPreview({resolve:async()=>[{address:'127.0.0.1',family:4}],fetchPage:async()=>{requests++;}});
  await assert.rejects(get('http://mp.weixin.qq.com/s/a'));
  assert.equal((await get('https://example.org')).platform,'example.org');
  for(const url of ['https://127.0.0.1','https://preview.local','https://example.org/?access_token=t',
    'https://user:pass@example.org','https://example.org:5000','file:///tmp/article'])
    await assert.rejects(get(url));
  const fallback=await get(host,{title:'选段',cover:'data:image/png;base64,'+png.toString('base64')});
  assert.equal(requests,0);assert.equal(fallback.title,'选段');assert.ok(fallback.image);
  const redirected=createSharedPreview({resolve,fetchPage:async()=>{requests++;return {redirect:'https://example.org'};}});
  assert.equal((await redirected(host,{title:'分享文案'})).title,'分享文案');
  assert.equal(requests,1);
});

test('public articles use the final page as the cover base, retaining the source and original host',async()=>{
  const urls=[];
  const get=createSharedPreview({resolve,fetchPage:async(url,addresses,_signal,image)=>{
    urls.push(url.href);assert.deepEqual(addresses,await resolve());
    if(image)return {bytes:png};
    if(url.pathname==='/a')return {redirect:'https://reader.example.org/news/today'};
    return {text:'<title>旧标题</title><meta property="og:title" content="每日观察">'+
      '<meta name="author" content="小林"><meta property="og:image" content="cover.jpg">'};
  }});
  const result=await get('https://www.example.org/a#copy');
  assert.equal(result.platform,'example.org');assert.equal(result.title,'每日观察');
  assert.equal(result.source,'小林');
  assert.equal(result.image,'data:image/png;base64,'+png.toString('base64'));
  assert.deepEqual(urls,['https://www.example.org/a','https://reader.example.org/news/today','https://reader.example.org/news/cover.jpg']);
  assert.equal(shareMetadata('<script>var nickname = "分享作者";</script>').source,'分享作者');
  assert.equal(shareMetadata('<meta name="article:author" content="https://example.org/user"><meta property="og:site_name" content="读者">').source,'读者');
});

test('general previews check every redirect and cover, including mixed public/private DNS answers',async()=>{
  for(const target of ['https://intranet.example.org/x','https://127.0.0.1/a','http://other.example.org/','https://other.example.org/?token=a']){
    for(const image of [false,true]){
      let requests=0;
      const get=createSharedPreview({resolve:async host=>host==='intranet.example.org'?[...await resolve(),{address:'::1',family:6}]:resolve(),
        fetchPage:async()=>{requests++;return image?{text:'<title>新闻</title><meta property="og:image" content="'+target+'">'}:{redirect:target}}});
      const card=await get('https://example.org/article',{title:'剪贴板标题'});
      assert.equal(requests,1);assert.equal(card.image,undefined);assert.equal(card.title,image?'新闻':'剪贴板标题');
    }
  }
});

test('WeChat uses the public account credit and tries a usable inline photo when the poster is broken',async()=>{
  const requests=[];
  const get=createSharedPreview({resolve,fetchPage:async(url,_,signal,image,limit,head,view)=>{
    requests.push(url.href);assert.ok(view.mobile);
    if(!image)return {text:'<meta name="author" content="撰稿人"><meta property="og:title" content="秋日游记">'+
      '<meta property="og:image" content="https://mmbiz.qpic.cn/not-a-photo"></head>'+
      '<script>const item={nick_name:"小溪散步"};throw Error("not executed")</script>'+
      '<div id="js_content"><img width="16" src="https://mmbiz.qpic.cn/badge">'+
      '<img data-src="https://mmbiz.qpic.cn/cover?fmt=png&amp;size=0"></div>'};
    assert.equal(view.origin,'https://mp.weixin.qq.com');
    if(url.pathname==='/not-a-photo')return {bytes:Buffer.from('<html>denied</html>')};
    return {bytes:png};
  }});
  const preview=await get(host);
  assert.equal(preview.source,'小溪散步');assert.equal(preview.title,'秋日游记');assert.ok(preview.image);
  assert.deepEqual(requests,[host,'https://mmbiz.qpic.cn/not-a-photo','https://mmbiz.qpic.cn/cover?fmt=png&size=0']);
});

test('Douyin resolves the matching share item after the head, ignoring avatar, sound and recommendations',async()=>{
  const id='1234567890123456789';
  const item={aweme_id:id,desc:'清晨的渡口',author:{nickname:'小桥',avatar_thumb:{url_list:['https://p3.douyinpic.com/avatar']}},
    music:{cover_hd:{url_list:['https://p3.douyinpic.com/music']}},
    video:{cover:{url_list:['https://foreign.example.org/unsafe','https://p1.douyinpic.com/expired','https://p2.douyinpic.com/still']}}};
  const state={loaderData:{'video_(id)/page':{videoInfoRes:{item_list:[
    {aweme_id:'other',desc:'推荐视频',video:{cover:{url_list:['https://p3.douyinpic.com/other']}}},item]}}}};
  const touched=[];
  const get=createSharedPreview({resolve,fetchPage:async(url,addrs,signal,image)=>{
    touched.push(url.href);
    if(url.hostname==='v.douyin.com')return {redirect:'https://www.iesdouyin.com/share/video/'+id+'/'};
    if(!image)return {text:'<title>视频 - 抖音</title></head><script>window._ROUTER_DATA = '+JSON.stringify(state).replaceAll('/','\\u002F')+';</script>'};
    if(url.pathname==='/expired')throw Error('expired');
    return {bytes:png};
  }});
  const preview=await get('https://v.douyin.com/post/');
  assert.equal(preview.title,'清晨的渡口');assert.equal(preview.source,'小桥');assert.ok(preview.image);
  assert.deepEqual(touched,['https://v.douyin.com/post/','https://www.iesdouyin.com/share/video/'+id+'/',
    'https://p1.douyinpic.com/expired','https://p2.douyinpic.com/still']);
});

test('RedNote expands both short domains, drops legacy logos, enforces item identity and restricts the image host',async()=>{
  const target='https://www.xiaohongshu.com/discovery/item/0123456789abcdef01234567?source=webshare';
  const readRedNote=async(url,signal)=>{
    assert.equal(url.href,target);assert.ok(!signal.aborted);
    return {title:'观鸟记录',source:'河边',covers:['//picasso-static.xiaohongshu.com/fe-platform/logo.png',
      'https://attacker.example.org/not-a-cover','http://sns-webpic-qc.xhscdn.com/book.webp']};
  };
  for(const name of ['xhslink.com','xhslink.cn']){
    const requests=[];
    const get=createSharedPreview({resolve,readRedNote,read:()=>({expires:Date.now()+100000,card:{title:'小红书 - 你的生活兴趣社区',image:'bad'}}),
      fetchPage:async(url,addrs,signal,image)=>{
        requests.push(url.href);return image?{bytes:png}:{redirect:target};
      }});
    const start='https://'+name+'/o/fake';
    const card=await get(start);
    assert.equal(card.source,'河边');assert.equal(card.platform,'小红书');assert.equal(card.title,'观鸟记录');
    assert.ok(card.image.startsWith('data:image/png;'));
    assert.deepEqual(requests,[start,'https://sns-webpic-qc.xhscdn.com/book.webp']);
  }
  assert.equal(redNoteId(new URL(target)),'0123456789abcdef01234567');
  for(const link of [target.replace('www.','cdn.'),target.replace('https','http'),target.replace('item/','item/non-post/'),
    target.replace('www.','person:pass@www.'),target.replace('.com/','.com.example.org/')])assert.equal(redNoteId(new URL(link)),undefined);
  let called=0;
  const privatePage=createSharedPreview({resolve:async()=>[{address:'::1'}],readRedNote:()=>{called++}});
  assert.equal((await privatePage(target)).image,undefined);assert.equal(called,0);
});

test('RedNote can also read a scoped note object without running embedded code or selecting related notes',async()=>{
  const id='0123456789abcdef01234567',origin='https://www.xiaohongshu.com/explore/'+id;
  const text='<script>window.__INITIAL_STATE__ = {"ignored":undefined,"note":{"noteDetailMap":{'+
    '"wrong":{"note":{"title":"无关笔记"}},"'+id+'":{"note":{"noteId":"'+id+'","title":"一页速写","user":{"nickname":"速写员"},'+
    '"imageList":[{"urlDefault":"https:\\u002F\\u002Fsns-webpic.xhscdn.com\\u002Fsketch"}]}}}}};</script>';
  const get=createSharedPreview({resolve,fetchPage:async(url,_a,_s,image)=>image?{bytes:png}:{text}});
  const card=await get(origin);
  assert.equal(card.title,'一页速写');assert.equal(card.source,'速写员');assert.ok(card.image);
});

test('the inert RedNote window allows just the requested main document and closes on success and cancellation',async()=>{
  const note='https://www.xiaohongshu.com/explore/0123456789abcdef01234567';
  const session=new EventEmitter(),hooks={};
  session.webRequest={onBeforeRequest:f=>hooks.request=f,onHeadersReceived:f=>hooks.response=f,onBeforeSendHeaders:f=>hooks.before=f};
  session.setPermissionRequestHandler=()=>{};session.setPermissionCheckHandler=()=>{};session.setDevicePermissionHandler=()=>{};
  let win,delay=false;
  class Window{
    constructor(options){
      assert.ok(options.webPreferences.sandbox&&options.webPreferences.contextIsolation&&!options.webPreferences.nodeIntegration);
      this.webContents=Object.assign(new EventEmitter(),{id:17,setWindowOpenHandler:()=>{},getURL:()=>note,
        executeJavaScriptInIsolatedWorld:async(world)=>{assert.equal(world,1);return {title:'画册 - 小红书',covers:['https://sns-webpic.xhscdn.com/image']}}});
      win=this;
    }
    isDestroyed(){return this.closed}
    destroy(){this.closed=true;this.stop?.()}
    async loadURL(url){
      for(const [target,resource,cancel] of [[url,'mainFrame',false],[url,'image',true],[url+'/next','mainFrame',true],
        ['https://example.org/','mainFrame',true]]){
        hooks.request({url:target,resourceType:resource,webContentsId:17,method:'GET'},v=>assert.equal(v.cancel,cancel));
      }
      hooks.before({requestHeaders:{Cookie:'test',Authorization:'test',Referer:'test',Accept:'text/html'}},v=>
        assert.deepEqual(v.requestHeaders,{Accept:'text/html'}));
      hooks.response({responseHeaders:{'Set-Cookie':['nocookie']},statusCode:200},v=>{
        assert.ok(!v.responseHeaders['Set-Cookie']);assert.match(v.responseHeaders['Content-Security-Policy'][0],/default-src 'none'/);
      });
      if(delay)await new Promise(resolve=>{this.stop=resolve});
    }
  }
  const read=createRedNoteReader({BrowserWindow:Window,session:{fromPartition:()=>session}});
  const abort=new AbortController();
  assert.equal((await read(new URL(note),abort.signal)).title,'画册');assert.ok(win.closed);
  delay=true;
  const pending=read(new URL(note),abort.signal);abort.abort();await assert.rejects(pending);assert.ok(win.closed);
});

test('public links use structured data, relative images and lazy lead photos, with no executable markup',async()=>{
  const origin='https://www.example.org/news/story';
  for(const [html,expected] of [
    ['<script type="application/ld+json">{"@graph":[{"@type":"Organization","image":"logo.png"},'+
      '{"@type":"NewsArticle","headline":"图书馆","image":{"contentUrl":"./shelf.jpg"}}]}</script>','shelf.jpg'],
    ['<link rel="image_src" href="./photo.jpg"><img src="other.jpg">','photo.jpg'],
    ['<meta name="twitter:image:src" content="tweet.png">','tweet.png'],
    ['<meta property="og:image:url" content="view.png">','view.png'],
    ['<script>var fake="<img src=bad>";</script><img src="header"><article><img class="avatar" src="face.png">'+
     '<img width="1" height="1" src="track"><img data-original="river.webp" src="loading.gif"></article>','river.webp'],
    ['<main><picture><source srcset="small.webp 1x, large.webp 2x"><img src="else.jpeg"></picture></main>','large.webp'],
    ['<main><video poster="poster.jpg"></video></main>','poster.jpg'],
  ]){
    const calls=[];
    const get=createSharedPreview({resolve,fetchPage:async(url,_a,_s,image)=>{
      calls.push(url.href);return image?{bytes:png}:{text:html};
    }});
    assert.ok((await get(origin)).image,expected);
    assert.deepEqual(calls,[origin,'https://www.example.org/news/'+expected]);
  }
  const direct=createSharedPreview({resolve,fetchPage:async()=>({type:'image/png',bytes:png})});
  assert.ok((await direct('https://www.example.org/photo.png')).image);
});

test('login walls and unavailable posts keep the supplied caption and never reuse the site artwork',async()=>{
  for(const page of [{redirect:'https://www.xiaohongshu.com/login?next=fixture'},{redirect:'https://www.xiaohongshu.com/404/unavailable'},
    {text:'<title>小红书 - 你访问的页面不见了</title><meta property="og:image" content="https://sns-webpic.xhscdn.com/logo">'}]){
    let calls=0;
    const read=createSharedPreview({resolve,fetchPage:async()=>{calls++;return page}});
    const card=await read('https://xhslink.com/o/fake',{title:'日记',source:'读书人'});
    assert.equal(calls,1);assert.equal(card.title,'日记');assert.equal(card.source,'读书人');assert.equal(card.image,undefined);
  }
});

test('a full clipboard card stays offline and does not overwrite a working image with a later failure',async()=>{
  let calls=0;
  const saved=new Map();
  const options={resolve:async()=>{calls++;throw Error('offline')},read:k=>saved.get(k),write:(k,v)=>saved.set(k,v)};
  const image='data:image/png;base64,'+png.toString('base64');
  const first=await createSharedPreview(options)(host,{title:'图文',cover:image});
  assert.equal(first.image,image);assert.equal(calls,0);
  saved.values().next().value.expires=0;
  const again=await createSharedPreview(options)(host);
  assert.equal(again.title,'图文');assert.equal(again.image,image);assert.equal(calls,1);
});
