import test from 'node:test';
import assert from 'node:assert/strict';
import {createTripGuideReader,guideDocument} from './app/trip-guide.mjs';

const root='https://travel.example.org/post';
const resolve=async()=>[{address:'8.8.8.8',family:4}];
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+y4eUAAAAASUVORK5CYII=','base64');
const image=i=>Buffer.concat([png,Buffer.from([i])]);

test('a single venue yields its fields before the image pass, which retains order and rejects private redirects',async()=>{
  const calls=[];
  const hotel={'@type':'Hotel',name:'白沙温泉',address:{addressRegion:'海湾',streetAddress:'北岸路 8 号'},
    geo:{latitude:'33.125',longitude:131.236},image:[{contentUrl:'/pool.jpg'},'/entry.jpg'],
    openingHoursSpecification:[{dayOfWeek:['Monday','Tuesday'],opens:'09:00',closes:'18:00'}]};
  const read=createTripGuideReader({resolve:async host=>host==='private.example.org'?[{address:'127.0.0.1'}]:resolve(),
    fetchPage:async(url,_,signal,asset)=>{
      calls.push(url.pathname);
      if(url.pathname==='/reroute.jpg')return {redirect:'https://private.example.org/secret.jpg'};
      if(asset)return {bytes:image(url.pathname==='/pool.jpg'?1:2)};
      return {text:'<title>预订</title><script type="application/ld+json">'+JSON.stringify({'@graph':[hotel,{'@type':'Person',name:'游客'}]})+
        '</script><article><table><tr><th>入浴料</th><td>800 円</td></tr></table><img src="/pool.jpg"><img src="logo.jpg">'+
        '<img src="/reroute.jpg"><img src="https://a.googleusercontent.com/p/temporary"></article>'};
    }});
  const preview=await read(root,'place');
  assert.deepEqual(calls,['/post']);
  assert.deepEqual(preview.venue,{name:'白沙温泉',address:'海湾 北岸路 8 号',hours:'Monday Tuesday 09:00–18:00',coordinates:'33.125, 131.236'});
  assert.deepEqual(preview.images,[]);
  assert.match(preview.body,/入浴料\s+800 円/);
  assert.ok(preview.photoKey);
  const [a,b]=await Promise.all([read(preview.photoKey,'place-images'),read(preview.photoKey,'place-images')]);
  assert.deepEqual(a,b);
  assert.deepEqual(a.images,[1,2].map(i=>'data:image/png;base64,'+image(i).toString('base64')));
  assert.deepEqual(calls,['/post','/pool.jpg','/entry.jpg','/reroute.jpg']);
  await assert.rejects(read(preview.photoKey,'place-images'));
  await assert.rejects(read(root,'place-images'));
  await assert.rejects(read('https://private.example.org/no','place'));
});

test('a place keeps its own description and Open Graph fallback separate from page navigation',async()=>{
  const read=createTripGuideReader({resolve,fetchPage:async()=>({text:
    '<meta property="og:description" content="海边旅行精选"><meta property="og:image" content="/coast.jpg">'+
    '<script type="application/ld+json">{"@type":"Park","name":"潮汐公园","description":"靠海的步道和木栈桥。"}</script>'+
    '<article>地址：海边路 6 号</article>'})});
  const preview=await read(root,'place');
  assert.equal(preview.description,'海边旅行精选');
  assert.equal(preview.venue.description,'靠海的步道和木栈桥。');
  assert.match(preview.body,/海边路/);
  assert.ok(preview.photoKey);
});

test('a property list, challenge page or multiple ratings cannot silently create a venue',async()=>{
  const listings=[{'@type':'Hotel',name:'海湾店'},{'@type':'Hotel',name:'东城店'}];
  const read=createTripGuideReader({resolve,fetchPage:async url=>url.pathname==='/bad'?{text:'<title>安全验证</title>'}:
    {text:'<h1>酒店列表</h1><script type="application/ld+json">'+JSON.stringify(listings)+'</script><img src="/first.jpg">'}});
  const list=await read(root,'place');
  assert.equal(list.multiple,true);
  assert.equal(list.venue,undefined);
  assert.equal(list.photoKey,undefined);
  await assert.rejects(read('https://travel.example.org/bad','place'));
});

test('article title, paragraphs and lazy gallery survive redirects and image failures',async()=>{
  const seen=[];
  const read=createTripGuideReader({resolve,fetchPage:async(url,_,signal,asset)=>{
    seen.push(url.href);
    if(url.href===root)return {redirect:'/notes/one'};
    if(asset){
      if(url.pathname==='/bad')throw Error('missing');
      return {bytes:image(url.pathname==='/notes/first.jpg'?1:2)};
    }
    return {text:'<html><head><title>站点</title></head><body><nav>登录</nav><main>导航<article><h1>山 &amp; 海</h1>'+
      '<p>去<b>灯塔</b>。<br>带水。</p><img data-src="first.jpg" src="blank"><img src="/bad"><img srcset="small 1x, /big 2x">'+
      '<img src="/big"><img src="logo.png"><script>throw Error()</script><div class="related">推荐<img src="other"></div>'+
      '</article></main><footer>页尾</footer></body></html>'};
  }});
  const [a,b]=await Promise.all([read(root),read(root+'#top')]);
  assert.deepEqual(a,b);assert.equal(a.title,'山 & 海');assert.equal(a.body,'去灯塔。\n带水。');
  assert.deepEqual(a.images,[1,2].map(i=>'data:image/png;base64,'+image(i).toString('base64')));
  assert.equal(a.partial,true);assert.equal(seen.length,5);
});
test('login walls and private destinations do not import, even after redirects',async()=>{
  const read=createTripGuideReader({resolve:async h=>h==='private.example.org'?[{address:'127.0.0.1'}]:resolve(),
    fetchPage:async url=>{
      if(url.pathname==='/post/login-wall')return {text:'<title>安全验证</title><p>扫码</p>'};
      if(url.pathname==='/post')return {redirect:'https://private.example.org/x'};
      throw Error('unexpected request');
    }});
  await assert.rejects(read(root),/公开来源/);
  await assert.rejects(read(root+'/login-wall'),/登录或验证/);
  for(const link of ['file:///etc/hosts','https://127.0.0.1','https://a.example.org/?token=x'])await assert.rejects(read(link));
});
test('public social posts import only the selected gallery and its full caption',async()=>{
  const id='abcdef0123456789abcdef01',body='小巷\n'+ '海边'.repeat(400);
  const note={noteId:id,title:'春游',desc:body,imageList:[1,2].map(i=>({urlDefault:'https://sns.xhscdn.com/'+i}))};
  const state={note:{noteDetailMap:{[id]:{note}}}};
  const read=createTripGuideReader({resolve,fetchPage:async(url,_,signal,asset)=>asset?{bytes:image(Number(url.pathname.slice(1)))}:
    {text:'<meta name="description" content="简短摘要"><script>window.__INITIAL_STATE__='+JSON.stringify(state)+'</script><img src="https://sns.xhscdn.com/3">'}});
  const result=await read('https://www.xiaohongshu.com/explore/'+id);
  assert.equal(result.title,'春游');assert.equal(result.body,body);assert.equal(result.images.length,2);
});
test('description is labelled, JSON-LD articleBody is limited and visible text excludes sidebars',()=>{
  const doc=text=>guideDocument({url:new URL(root),platform:{name:'example.org'},response:{text}});
  assert.equal(doc('<meta name="description" content="摘要">').summary,true);
  assert.equal(doc('<div id="js_content"><p>第一站</p><aside>推荐</aside><p>第二站</p></div>广告').body,'第一站\n第二站');
  const data=doc('<script type="application/ld+json">'+JSON.stringify({'@type':'Article',headline:'旅行',articleBody:'字'.repeat(51000)})+'</script>');
  assert.equal(data.body.length,50000);assert.equal(data.partial,true);
});

test('a tourism portal may put its site name in H1 and the actual venue in both its social title and H2',async()=>{
  const html='<meta property="og:title" content="山里的汤屋｜住宿｜温泉指南">'+
    '<h1>温泉指南 旅行协会</h1><main><h2>山里的汤屋</h2><p>山间的露天泡池。</p></main>';
  const read=createTripGuideReader({resolve,fetchPage:async url=>({text:url.pathname==='/other'?html.replace('<h2>山里的汤屋','<h2>交通'):html})});
  assert.equal((await read(root,'place')).title,'山里的汤屋');
  assert.equal((await read(root)).title,'温泉指南 旅行协会');
  assert.equal((await read('https://travel.example.org/other','place')).title,'温泉指南 旅行协会');
});
