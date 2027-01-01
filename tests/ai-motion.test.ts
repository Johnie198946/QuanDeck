import assert from 'node:assert/strict';
import { observePromptPress } from '../src/components/ui/ai/promptPress';
import { dockLayout, dockProximity, dockTransform, stepDock, type DockSpring } from '../ui/workbench/dockMotion';
import { flightSourceRows, sourceBrand, webSources, type SourceRow } from '../src/components/ui/ai/webSources';
import { boundedReplyChunk, revealBudgetMs, nextReplyChunk, replyWordEnds, streamingMarkdownPreview } from '../src/components/ui/ai/streamPacing';
import { rehypeStreamWords, tailStart, words } from '../src/components/ui/ai/streamWords';

// A real button click transfers focus away from the prompt before pointerup.
// Only the window itself losing focus should suppress the pending click.
for (const end of ['click','escape','windowBlur','cancel','unmount'] as const) {
  const host = new EventTarget() as Window;
  const results: boolean[] = [];
  const dispose = observePromptPress(host, 4, cancelled => results.push(cancelled));
  const pointer = (type: string, pointerId: number) =>
    host.dispatchEvent(Object.assign(new Event(type), {pointerId}));
  const blur = new Event('blur');
  Object.defineProperty(blur, 'target', {get: () => new EventTarget()});
  host.dispatchEvent(blur);
  host.dispatchEvent(Object.assign(new Event('keydown'), {key:'Enter'}));
  pointer('pointercancel', 7);
  pointer('pointerup', 5);
  assert.deepEqual(results, []);
  if (end==='escape') host.dispatchEvent(Object.assign(new Event('keydown'), {key:'Escape'}));
  if (end==='windowBlur') host.dispatchEvent(new Event('blur'));
  if (end==='cancel') pointer('pointercancel', 4);
  if (end==='unmount') dispose();
  pointer('pointerup', 4);
  host.dispatchEvent(new Event('blur'));
  dispose();
  assert.deepEqual(results, [end!=='click' && end!=='unmount'], end);
}

// A sweep across the resting centres, an abrupt reversal, then pointer leave.
assert.equal(dockProximity(0,0),1);
assert.equal(dockProximity(0,94),0);
assert.ok(Math.abs(dockProximity(0,-47)-.5)<1e-9);
assert.ok(dockProximity(25,25)<dockProximity(0,25));
// The rail can contain a divider, a return action and running-task activity
// between the last navigation item and settings. None may be covered.
for (const room of [0, .4, 1]) {
  let cursor=10;
  const items=[38,38,38,38,38,1,38,38,22,38].map((height,i)=>{
    if(i===7)cursor+=Math.ceil(room*38)+9;
    const y=cursor+height/2;
    cursor+=height+9+(i===0?11:0);
    return {x:28,y,height,magnify:![5,8].includes(i),end:i>=7};
  });
  for(let y=0;y<=cursor;y+=3){
    const poses=dockLayout(items,28,y,room,8);
    let previous=-Infinity;
    poses.forEach(({offset,scale,shift},i)=>{
      const item=items[i], half=item.height*scale/2;
      const top=item.y+offset-half;
      assert.ok(top>=1.999 && top-previous>=8.999,'painted navigation items stay separate');
      if(!room || !item.magnify)assert.equal(shift,0);
      if(!room)assert.equal(offset,0);
      previous=top+2*half;
    });
    assert.ok(Math.abs(previous-(cursor-9))<1e-8,'footer bottom stays fixed');
  }
}
for (const hz of [30,60,120,144]) {
  const items:DockSpring[]=Array.from({length:7},()=>({lift:0,target:0,velocity:0}));
  let rebound=false;
  for (const y of [0,47,91,126,160,132,47,47,188,94,Infinity]) {
    for(let frame=0;frame<(Number.isFinite(y)?Math.ceil(.1*hz):hz);frame++) {
      let previous=-Infinity;
      let offset=0;
      for(const [i,tile] of items.entries()) {
        tile.target=dockProximity(0,y-47*i);
        stepDock(tile,1/hz);
        const {scale,shift,space,inverse}=dockTransform(tile.lift,38);
        assert.ok(scale>=.95 && scale<=1.46 && shift<=11 && shift>=-1);
        assert.ok(Math.abs(12*scale*inverse-12)<1e-9,'label must remain 12px');
        const centre=i*47+offset+space;
        assert.ok(centre-scale*19-previous>=8.999,'dynamic margin reserves each icon’s painted height');
        previous=centre+scale*19;
        offset+=space*2;
        if(!Number.isFinite(y) && scale<1) rebound=true;
      }
    }
  }
  assert.ok(rebound);
  assert.ok(items.every(s=>!s.velocity && !s.lift));
}

const pages:SourceRow[]=[
  ['s1',' 网站一 ','https://www.example.org'],
  ['s2','重复','https://www.example.org/'],
  ['s3','',' https://example.org/second '],
  ['s4','坏链接','javascript:alert(1)'],
  ['s5','不可用','https://me:example@example.org/'],
  ['s6','无地址',''],
  ['s7','本地','file:///sample.html'],
];
const clean=webSources(pages);
assert.equal(sourceBrand('ja.wikipedia.org'),'wikipedia');
assert.equal(sourceBrand('ZH.m.wikipedia.org.'),'wikipedia');
assert.equal(sourceBrand('openstreetmap.org'),'openstreetmap');
assert.equal(sourceBrand('xhslink.com'),'xiaohongshu');
assert.equal(sourceBrand('www.xiaohongshu.com'),'xiaohongshu');
for(const host of ['notwikipedia.org','xhslink.com.example.org','openstreetmap.example','localhost'])
  assert.equal(sourceBrand(host),undefined);
assert.deepEqual(clean.map(p=>p.title),['网站一','example.org']);
assert.deepEqual(clean.map(p=>p.host),['example.org','example.org']);
assert.deepEqual(clean.map(p=>p.url),['https://www.example.org/','https://example.org/second']);
assert.deepEqual(flightSourceRows(),[]);
const flight=flightSourceRows({directOnly:false,sourceUrl:pages[0][2],offers:[
  {airline:'测试航司',flightNumber:'QA123',sourceUrl:pages[0][2],
    otherQuotes:[{price:123,currency:'HKD',sourceUrl:pages[2][2]}]},
  {airline:'另一家航司'},
],references:[{route:'HKG–KIX',fare:'已列出',sourceUrl:pages[1][2]}]});
assert.deepEqual(webSources(flight).map(s=>s.title),['测试航司 QA123','测试航司 QA123']);

// Roll out single responses and animate only the latest part of a live answer.
for(const content of ['','  ','**只见线** 🚃 2027 年 2 月。\n','\n到达 11:30, confirm.','日本語 🎿\n\n','🌨️'.repeat(1500)+' end']) {
  const parts=words(content,0,tailStart(content.length));
  assert.equal(parts.map(p=>p.text).join(''),content);
  assert.ok(parts.filter(p=>p.ink).length<=768);
  assert.ok(parts.every(p=>!/[\uD800-\uDBFF]$/.test(p.text)));
  const ends=replyWordEnds(content);
  let index=0;
  while(index<content.length) {
    const next=nextReplyChunk(content,ends,index,()=>0);
    assert.ok(next.end>index && next.end<=content.length && next.delay>=0);
    index=next.end;
  }
}
assert.equal(streamingMarkdownPreview('转车 [班次](https://www.example.org/ti'),'转车 班次');
assert.equal(streamingMarkdownPreview('**换乘**，备选 _巴士'),'**换乘**，备选 _巴士_');

const decorate=rehypeStreamWords();
type Node=Parameters<typeof decorate>[0];
const raw=(value:string,offset:number):Node=>({type:'text',value,position:{start:{offset},end:{offset:offset+value.length}}});
const code:Node={tagName:'code',children:[raw('x=42',9)]};
const url:Node={tagName:'a',properties:{href:pages[0][2]},children:[raw('原文',23)]};
const body:Node={tagName:'p',children:[raw('资料',0),code,url]};
const tree:Node={type:'root',children:[body]};
decorate(tree,{value:'资料 `x=42` 参见 [原文](https://www.example.org/)'});
function all(n:Node):Node[]{return [n,...(n.children??[]).flatMap(all)];}
const nodes=all(tree);
assert.equal(nodes.map(n=>n.value??'').join(''),'资料x=42原文');
assert.equal(code.children?.length,1);
assert.equal(code.children?.[0].type,'text');
assert.equal(url.properties?.href,pages[0][2]);
assert.equal(nodes.filter(n=>n.properties?.['data-slot']==='streaming-response-caret').length,1);
assert.equal(nodes.filter(n=>n.properties?.['data-qd-token']).length,2);
// A completed answer should not wait for a second, simulated generation.
for (const answer of ['一段话。', '已经确认。👨‍👩‍👧‍👧 颁奖会将在下午开始。'.repeat(470)]) {
  const stops=replyWordEnds(answer);
  let offset=0, elapsed=0;
  while (offset<answer.length) {
    const {end,delay}=boundedReplyChunk(answer,stops,offset,elapsed);
    assert.ok(end>offset && stops.includes(end));
    offset=end;
    elapsed+=delay;
  }
  assert.ok(elapsed<=revealBudgetMs+1);
  assert.deepEqual(boundedReplyChunk(answer,stops,0,5000),{end:answer.length,delay:0});
}
console.log('AI motion checks passed · navigation, reply pacing, source cards, Markdown');
