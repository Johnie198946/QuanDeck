import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coverQueries,browserCovers,createCoverSearch,articleLinks,createVenueSearch} from './app/travel-cover-browser.mjs';

const hotel=['p1','海湾杉木酒店','海湾·南岸','酒店','私人需求','s2','The Cedar Hotel Portbury','私人备注'];
const listing={title:'The Cedar Hotel, Portbury – rooms and photos',
  page:'https://www.agoda.com/the-cedar-hotel/hotel/portbury.html',url:'https://pix.agoda.net/hotelImages/23/cedar.jpg?s=960x560'};

test('a mixed-script market needs its own publication or an attested distinctive name, never an adjacent branch or a stock library',()=>{
  const row=['m','海湾夜市','南岸','夜市','','s1','Bay Market Pier 9'];
  const item={title:'Bay Market Pier 9 in Southbank',page:'https://visitsouth.example.org/bay-market-pier-9',url:'https://visitsouth.example.org/pier.jpg'};
  assert.deepEqual(browserCovers(row,[item]),[]);
  assert.deepEqual(browserCovers(row,[item],[],['https://visitsouth.example.org/bay-market-pier-2']),[]);
  assert.equal(browserCovers(row,[item],[],[item.page+'/'])[0].page,item.page);
  for(const title of ['海湾夜市 南岸','Bay Market Pier 2','Bay Market Pier 9 closes','Bay Market Pier 9 stock photos'])
    assert.deepEqual(browserCovers(row,[{...item,title}],[],[item.page]),[]);
  const temple=['v','山中寺','南岸','寺庙','','s1','Pale Mountain Sanctuary'];
  const article='https://visitsouth.example.org/pale-mountain-sanctuary';
  const photo={title:'Pale Mountain Sanctuary, Southbank',page:'https://city.example.com/pale-mountain-sanctuary-southbank',url:'https://city.example.com/temple.jpg'};
  assert.equal(browserCovers(temple,[photo],[],[article]).length,1);
  assert.equal(browserCovers(temple,[{...photo,page:'https://city.example.com/highlights'}],[],[article]).length,0);
  assert.equal(browserCovers(temple,[{...photo,page:'https://www.dreamstime.com/pale-mountain-sanctuary',
    url:'https://thumbs.dreamstime.com/temple.jpg'}],[],[article]).length,0);
  assert.equal(new Set(coverQueries(temple)).size,3);
});

test('browser lookup considers only public venue and area, ignores trip text and protects non-public places',()=>{
  const queries=coverQueries(hotel);
  assert.ok(queries.length<=3);
  assert.ok(queries.every(q=>decodeURIComponent(q).includes(hotel[6])&&!/私人|s2/.test(decodeURIComponent(q))));
  assert.ok(queries.some(q=>q.includes('booking')));
  for(const invalid of ['我的住处','家','住所附近','某公司','入住待定','联系方式1234567','person@example.org','https://example.org','token test']){
    assert.equal(coverQueries(['id',invalid,'港口','住宿']),undefined);
    assert.equal(coverQueries(['id','蓝湾酒店',invalid,'住宿']),undefined);
  }
  assert.equal(coverQueries(['id','酒店','青港','酒店']),undefined);
});

test('a browser hit must identify this exact business, have a publisher photo and a safe page',()=>{
  const [pic]=browserCovers(hotel,[listing,listing]);
  assert.deepEqual(pic,{url:listing.url,page:listing.page,caption:hotel[1],credit:'www.agoda.com'});
  assert.deepEqual(browserCovers(hotel,[listing],[pic]),[]);
  for(const edit of [
    {title:'The Cedar Hotel, Westland'},{title:'The Cedar Hotel Portbury Airport branch'},
    {title:'Best hotels near The Cedar Hotel Portbury'},{title:'The Cedar Hotel Portbury floor plan'},
    {page:listing.page+'?token=private'},{page:'https://127.0.0.1/hotel'},
    {url:'https://pix.agoda.net.example.org/photo.jpg'},{url:'https://pix.agoda.net/map-1.jpg'},
    {url:'https://pix.agoda.net/a.jpg?signature=x'},{url:'https://pix.agoda.net/a.jpg?u=3'},
    {url:'https://lh3.googleusercontent.com/cover.jpg'},{url:'https://t.bing.net/thumb.jpg'},
    {page:'https://fakeagoda.com/property'}, {url:'javascript:void(0)'},{url:'data:image/png;base64,abc'}
  ])assert.deepEqual(browserCovers(hotel,[{...listing,...edit}]),[],JSON.stringify(edit));
  const other=['p2','蓝湾度假村','海湾·北岸','住宿','','','Blue Dunes'];
  const resort={title:'Blue Dunes, a Boutique Hotel in the Bay',page:'https://stay.example.org/hotels/blue-dunes',
    url:'https://stay.example.org/blue-dunes-bay.jpg'};
  assert.equal(browserCovers(other,[resort]).length,1);
  assert.equal(browserCovers(other,[{...resort,url:'https://stay.example.org/other.jpg'}]).length,0);
  const chain=['p2','大饭店','海湾','住宿','','','Grand Hotel'];
  assert.equal(browserCovers(chain,[{title:'Grand Hotel in North City',page:'https://stay.example.org/grand-hotel',
    url:'https://stay.example.org/grand-hotel.jpg'}]).length,0);
  for(const [name,kind] of [['青禾面馆','餐厅'],['观潮灯塔','景点'],['南湾火车站','车站']]){
    const place=['p1',name,'南港',kind];
    const entry={title:name+'，南港',page:'https://visit.example.org/info',url:'https://visit.example.org/photo.jpg'};
    assert.equal(browserCovers(place,[entry]).length,1);
    assert.equal(browserCovers(place,[{...entry,title:name+'，北港'}]).length,0);
  }
});

test('a missing photo uses bounded, anonymous browser reads and never opens the result links',async()=>{
  const sessions=[],loads=[],windows=[],hooks={};
  const on=key=>cb=>{hooks[key]=cb};
  const partition={webRequest:{onBeforeRequest:on('request'),onHeadersReceived:on('received'),onBeforeSendHeaders:on('headers')},
    setPermissionCheckHandler:on('permission'),setPermissionRequestHandler:on('ask'),on:()=>{}};
  const session={fromPartition:name=>{sessions.push(name);return partition}};
  class BrowserWindow{
    constructor(options){
      this.options=options;
      windows.push(this);
      this.webContents={setWindowOpenHandler:on('popup'),executeJavaScriptInIsolatedWorld:async()=>{
        if(!this.again){this.again=true;return [{...listing,title:'Another hotel'}]}
        return [listing];
      }};
    }
    loadURL(url){loads.push(url)}
    isDestroyed(){return this.closed}
    destroy(){this.closed=true}
  }
  const search=createCoverSearch({BrowserWindow,session});
  const controller=new AbortController();
  const work=[1,2,3,4].map(()=>search(hotel,controller.signal));
  assert.equal(windows.length,3);
  const found=await Promise.all(work);
  assert.equal(found.filter(rows=>rows[0]?.url===listing.url).length,4);
  assert.equal(sessions.length,1);
  assert.ok(!sessions[0].startsWith('persist:'));
  assert.ok(windows.every(w=>w.closed&&!w.options.show&&w.options.webPreferences.sandbox&&!w.options.webPreferences.nodeIntegration));
  assert.equal(loads.length,8);
  assert.ok(loads.every(url=>/^(?:www\.bing\.com|images\.search\.yahoo\.com)$/.test(new URL(url).hostname)&&!decodeURIComponent(url).includes('私人')));
  assert.equal(loads.filter(url=>url.startsWith('https://images.search.yahoo.com/search/images?p=')).length,4);
  assert.equal(hooks.permission(),false);
  assert.equal(hooks.popup().action,'deny');
  for(const [url,cancel] of [[loads[0],false],[loads.at(-1),false],[listing.page,true],['https://www.bing.com/account',true],
    ['http://www.bing.com/images/search',true],['https://images.search.yahoo.com/other',true]]){
    hooks.request({resourceType:'mainFrame',method:'GET',url},reply=>assert.equal(reply.cancel,cancel));
  }
  hooks.request({resourceType:'script',method:'GET',url:loads[0]},r=>assert.ok(r.cancel));
  hooks.headers({requestHeaders:{Cookie:'private',Authorization:'private',referer:'private'}},r=>assert.deepEqual(r.requestHeaders,{}));
  hooks.received({responseHeaders:{'Set-Cookie':['private']}},r=>{
    assert.equal(r.responseHeaders['Set-Cookie'],undefined);
    assert.match(r.responseHeaders['Content-Security-Policy'][0],/default-src 'none'/);
  });
  controller.abort();
  assert.deepEqual(await search(hotel,controller.signal),[]);
  assert.equal(windows.length,4);
});

test('browser switches provider on a failed image and discards the broken URL even if repeated',async()=>{
  const second={...listing,url:'https://pix.agoda.net/hotelImages/23/entrance.jpg'};
  const loads=[],checked=[];
  class BrowserWindow{
    webContents={setWindowOpenHandler(){},executeJavaScriptInIsolatedWorld:async()=>loads.length===1?[listing]:[listing,second]};
    loadURL(url){loads.push(url)}
    isDestroyed(){return false}
    destroy(){}
  }
  const session={fromPartition:()=>({setPermissionRequestHandler(){},setPermissionCheckHandler(){},on(){},
    webRequest:{onBeforeRequest(){},onBeforeSendHeaders(){},onHeadersReceived(){}}})};
  const search=createCoverSearch({BrowserWindow,session});
  const found=await search(hotel,new AbortController().signal,[],async photos=>{
    checked.push(photos.map(p=>p.url));
    return photos.filter(p=>p.url===second.url);
  });
  assert.deepEqual(checked,[[listing.url],[second.url]]);
  assert.deepEqual(loads.map(url=>new URL(url).hostname),['www.bing.com','images.search.yahoo.com']);
  assert.equal(found[0].url,second.url);
});

test('article discovery reads only isolated search results and returns public candidates, never snippets or tracking links',async()=>{
  const title='The Cedar Hotel Portbury';
  const site='https://tourism.example.org/venue';
  const links=[{title:'A different hotel',href:site+'/other'},...[
    'https://127.0.0.1/venue','https://host.local/venue','https://example.org/user/joe',
    'https://guide.example.org/visitor.pdf','https://example.org/a?code=123','https://www.bing.com/search?q=value',
    'https://examples.org/path#has-id','https://public.example.org/login','https://www.bing.com/ck/a?u=a1'+Buffer.from(site).toString('base64url'),
    site,'https://city.example.org/cedar',
  ].map(href=>({title,href}))];
  assert.deepEqual(articleLinks(hotel,links),['https://city.example.org/cedar',site]);
  const hooks={},loads=[];
  class BrowserWindow{
    webContents={setWindowOpenHandler(){},executeJavaScriptInIsolatedWorld:async()=>links};
    loadURL(url){loads.push(url)}
    isDestroyed(){return false}
    destroy(){}
  }
  const session={fromPartition:key=>{
    assert.ok(!key.startsWith('persist:'));
    return {setPermissionRequestHandler(){},setPermissionCheckHandler(){},on(){},
      webRequest:{onBeforeRequest(f){hooks.before=f},onBeforeSendHeaders(){},onHeadersReceived(){}}};
  }};
  const search=createVenueSearch({BrowserWindow,session}),stop=new AbortController();
  assert.deepEqual(await search(hotel,stop.signal),['https://city.example.org/cedar',site]);
  assert.deepEqual(await search(['p1','我家','私人住址'],stop.signal),[]);
  assert.equal(loads.length,1);
  assert.doesNotMatch(decodeURIComponent(loads[0]),/私人|s2/);
  for(const url of [loads[0],site,'https://www.bing.com/images/search?q=trip'])
    hooks.before({url,method:'GET',resourceType:'mainFrame'},r=>assert.equal(r.cancel,url!==loads[0]));
});
