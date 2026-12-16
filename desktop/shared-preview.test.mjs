import test from 'node:test';
import assert from 'node:assert/strict';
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
  await assert.rejects(get('https://example.org'));
  const fallback=await get(host,{title:'选段',cover:'data:image/png;base64,'+png.toString('base64')});
  assert.equal(requests,0);assert.equal(fallback.title,'选段');assert.ok(fallback.image);
  const redirected=createSharedPreview({resolve,fetchPage:async()=>{requests++;return {redirect:'https://example.org'};}});
  assert.equal((await redirected(host,{title:'分享文案'})).title,'分享文案');
  assert.equal(requests,1);
});
