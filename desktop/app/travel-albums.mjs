
// Public album references supplied with this answer. No default property,
// destination, guessed URLs for photos, or credential-bearing requests.
import {publicCity,bathType} from './travel-locations.mjs';
const tidy=s=>String(s||'').normalize('NFKC').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const idKey=s=>tidy(s).toLowerCase().replace(/[\s・－_.\-「」【】()（）]+/gu,'')
  .replace(/イン(?=[一-鿿ァ-ヶー])/g,'inn').replace(/舘/g,'館');
const identifier=/^[1-9]\d{1,7}$/;
export function propertyGallery(href){
  let u;
  try{u=new URL(href)}catch{return ''}
  if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
  const hotel=u.host==='travel.rakuten.co.jp'?u.pathname.match(/^\/HOTEL\/(\d+)\//)?.[1]:
    u.host==='hotel.travel.rakuten.co.jp'?u.pathname.match(/^\/(?:hotelinfo\/plan|hinfo)\/(\d+)(?:\/|$)/)?.[1]:'';
  return identifier.test(hotel)?'https://travel.rakuten.co.jp/HOTEL/'+hotel+'/gallery.html':'';
}
export const roomPlanURL=/^https:\/\/hotel\.travel\.rakuten\.co\.jp\/(?:hotelinfo\/plan\/[1-9]\d{1,7}|PLAN\/[1-9]\d{1,7}\/[1-9]\d{1,9})\/?$/;
export async function readRoomPlan(page,signal,request=fetch){
  if(typeof page!=='string'||!roomPlanURL.test(page))throw Error('房型链接无效。');
  return readPropertyPage(page,signal,request);
}
export async function readPropertyGallery(page,signal,request=fetch){
  if(!page||page!==propertyGallery(page))throw Error('未找到所选旅馆的相册。');
  return readPropertyPage(page,signal,request);
}
async function readPropertyPage(page,signal,request){
  const res=await request(page,{redirect:'error',credentials:'omit',signal,headers:{
    'Accept':'text/html','User-Agent':'QuanDeck (https://github.com/Johnie198946/QuanDeck)'}});
  if(!res.ok||!/^text\/html\b/i.test(res.headers.get('content-type')||'')){
    await res.body?.cancel();throw Error('相册暂不可用。')
  }
  const buffers=[];
  let size=0;
  for await (const chunk of res.body){
    size+=chunk.length;
    if(size>1600000)throw Error('相册索引过长');
    buffers.push(chunk);
  }
  return {page,html:Buffer.concat(buffers).toString('utf8')};
}

const skip=/スタッフ|イメージ|モデル|完備|コラージュ|貸出|備品|サンプル|フロアマップ|ご案内|リファ|アメニティ|注意|図|案内|広告|告知|ロゴ|チラシ|イラスト|ポイント|営業時間|イメージ(画像|図)|クーポン|サイト|プラン|感染|ワクチン|周辺|地図|アクセス|送迎|マップ|フォトフレーム|タイム|乗り場|料金|予約|モーニングコール|メンバー|アプリ|サービス券|禁煙マーク|説明|デリバリー|キャンペーン|[¥￥]|[0-9]円|無料貸出|アメニティ|リモコン|モバイル/;
const angles=[
 [/外観|全景|エントランス|正面玄関|外貌|玄関|外立面|exterior/i,'外观'],
 [/景色|眺望|眺め|トレインビュー|夜景|眺望|view from/i,'窗外景色'],
 [/露天|大浴場|内湯|風呂|浴室|温泉浴|浴場|spa\b/i,'浴场'],
 [/シングル|和室|和洋室|客室|ツイン|ルーム|ベッド|室内|ダブル|寝室|客房|room|suite/i,'客房'],
 [/朝食|早餐|ビュッフェ|バイキング|ブッフェ|朝ごはん|breakfast/i,'早餐'],
 [/夕食|食事|料理|会席|ディナー|レストラン|食堂|餐厅|餐食|dinner/i,'餐饮'],
 [/フロント|ロビー|ラウンジ|大堂|lobby/i,'大堂'],
 [/庭|中庭|テラス|garden/i,'庭院'],
 [/雪景|冬景|雪化粧|積雪|snow|winter/i,'冬景'],
 [/洗面|バスルーム|ユニットバス|バスタブ|シャワー/i,'卫浴']
];
// Round-robin subjects so a long album of rooms doesn't obscure the baths,
// dinner and façade. Use only actual public image URLs for the SAME property.
export function propertyPhotos({html,page},place){
  if(!page||page!==propertyGallery(page)||!html)return [];
  const number=page.split('/')[4],title=tidy(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]).split(/写真・動画|【楽天/)[0];
  const property=idKey(title.split(/[(（]/)[0]).replace(/^(?:宿泊|公式)/,'');
  const local=idKey(place[6]||place[1]);
  const basic=local.replace(/^.+?温泉(?:郷)?/,'');
  const specific=local.length>=4&&(property===local||basic!==local&&basic.length>=4&&property.endsWith(basic)||
    local.length>=4&&property.endsWith(local)&&/温泉(?:郷)?$/.test(property.slice(0,-local.length)));
  if(!specific||/^(?:hotel|toyokoinn|東横inn|アパホテル|ルートイン|ホテル|旅館)$/.test(local))return [];
  const groups=angles.map(()=>[]),seen=new Set();
  const body=html.replace(/<!--[\s\S]*?-->|<(script|style|nav|aside|footer|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  for(const [tag] of body.matchAll(/<img\b[^>]{1,3200}>/gi)){
    const attr=key=>String(tag.match(new RegExp('\\s'+key+'\\s*=\\s*["\\x27]([^"\\x27]+)["\\x27]','i'))?.[1]||'').replace(/&amp;/g,'&');
    const src=attr('src'),alt=tidy(attr('alt')).slice(0,120);
    if(!alt||skip.test(alt))continue;
    // Some hotel galleries also advertise a nearby partner restaurant and
    // a public bath. Verify the subject of the caption, not just the hotel id.
    if(/別施設|他館|近隣|提携|姉妹|送迎|徒歩\d|飲食店|周囲|周辺|協力店/.test(alt))continue;
    const named=alt.match(/^([\p{L}\p{N}]{2,20})(?:の|[・:])(?:外観|全景|玄関|エントランス|客室|料理|食事|内観|内風呂|大浴場|露天風呂|ロビー|浴室|店内)/u)?.[1];
    if(named&&!/^(?:施設|建物|旅館|本館|ホテル|当館|宿泊施設|朝食|夕食|和室|洋室|和洋室|客室|館内|温泉|大浴場|冬季|夏季|春季|秋季|雪景色)$/.test(named)&&
        !property.includes(idKey(named)))continue;
    const group=angles.findIndex(([re])=>re.test(alt));
    if(group<0)continue;
    let url;
    try{url=new URL(src)}catch{continue}
    if(url.origin!=='https://trvimg.r10s.jp'||url.username||url.password||!url.pathname.startsWith('/share/image_up/'+number+'/origin/')||
      !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)||[...url.searchParams.keys()].some(k=>k!=='fit')||seen.has(url.pathname))continue;
    seen.add(url.pathname);
    const label=group===2&&/ルーム|客室|部屋|スイート|エグゼクティブ/.test(alt)?'客房卫浴':angles[group][1];
    const caption=place[1]+' · '+label+(alt.length<35?'（'+alt+'）':'');
    groups[group].push({url:url.href,page,caption:caption.slice(0,100),credit:'楽天トラベル · '+title.trim().slice(0,55)});
  }
  // A row of meal options is one view of the property, not four extra rooms.
  for(const k of [4,5])groups[k]=groups[k].slice(0,1);
  const picks=Array.from({length:4},(_,i)=>groups.map(g=>g[i]).filter(Boolean)).flat().slice(0,14);
  // Some small inns only publish an Open Graph cover, without room categories.
  // Accept only an explicit property image on the verified property's own page.
  if(!picks.length){
    const tag=html.match(/<meta\b(?=[^>]*\bproperty=["']og:image["'])[^>]{1,1800}>/i)?.[0]||'';
    const src=tag.match(/\bcontent=["'](https:\/\/trvimg\.r10s\.jp\/share\/HOTEL\/\d+\/\d+\.jpe?g)["']/i)?.[1];
    if(src===`https://trvimg.r10s.jp/share/HOTEL/${number}/${number}.jpg`)
      picks.push({url:src,page,caption:place[1],credit:'楽天トラベル · '+title.trim().slice(0,55)});
  }
  return picks;
}


// This directory has several homonymous venues. Only use an article cited
// for this place, whose heading matches BOTH the name and the municipality.
export const bathArticle=url=>typeof url==='string'&&/^https:\/\/www\.supersento\.com\/[a-z]{2,24}\/[a-z]{2,24}\/[a-z0-9_-]{1,48}\.html$/.test(url);
export function bathPhotos({page,html},place){
  if(!bathArticle(page)||!html||!bathType(place[3]))return [];
  const city=publicCity(place[2]),name=place[6]||place[1];
  const title=tidy(html.match(/<title\b[^>]*>([^<]{1,200})<\/title>/i)?.[1]);
  if(!city||!name||idKey(title.split('(')[0])!==idKey(name)||title.split('(')[1]?.split(')')[0]!==city)return [];
  const photos=new Map();
  for(const [tag] of html.matchAll(/<img\b[^>]{1,600}>/gi)){
    const src=tag.match(/\ssrc=["'](img\/[a-z0-9_-]{1,60}\.(?:jpe?g|webp))["']/i)?.[1];
    const alt=tidy(tag.match(/\salt=["']([^"']{2,95})["']/i)?.[1]);
    const [subject,view]=alt.split(':');
    if(!src||idKey(subject)!==idKey(name)||!view||skip.test(view)||/告示|臨時|休業|バナー/.test(view))continue;
    const tags=[[/外観|建物/,'外观'],[/玄関|入口/,'入口'],[/受付|フロント/,'前台'],[/露天風呂/,'露天浴池'],
      [/内風呂|大浴場/,'室内浴池'],[/サウナ/,'桑拿'],[/食事処|レストラン/,'餐厅'],[/休憩/,'休息区']].filter(([re])=>re.test(view)).map(([,label])=>label);
    if(!tags.length)continue;
    const url=new URL(src,page).href;
    photos.set(url,{url,page,caption:place[1]+' · '+tags.join('、'),credit:'スーパー銭湯全国検索'});
    if(photos.size>=8)break;
  }
  return [...photos.values()];
}

const commonsWord=/^[\p{Letter}\p{Mark}\p{Number} 々・()'.-]{4,54}$/u;
const irregular=/改札|站台|駅|station\b|\bsta\b|plat+form|train\b|railway\b|monorail|モノレール|鉄道|プラットホーム/i;
const labels=[
  [/train|列車/i, '列车'],[/lion.statue/i,'狮子像'],[/at.night/i,'夜景'],[/snow|winter|雪景|冬景|積雪|雪中/i,'冬景'],
  [/summer|夏の|盛夏/i,'夏景'],[/autumn|fall\b|紅葉/i,'秋景'],[/spring|桜|cherry.blossom/i,'春景'],
  [/ticket.office|ticketoffice|きっぷ|切符/i,'售票处'],[/gate|改札/i,'检票口'],
  [/signboard|sign\b|駅名標/i,'站牌'],[/platform|ホーム/i,'站台'],
  [/lobby|hall\b|大厅|ロビー/i,'大厅'],[/entrance|入口|出入口/i,'入口'],[/inside|interior|館内/i,'内部'],
  [/building|facade|外観|駅舎|outside|exterior/i,'外观'],[/departure|出発/i,'出发区'],[/arrival|到着/i,'到达区'],[/デッキ|observation.deck/i,'观景台']
];
export function describeScene(name,title){
  const tags=labels.filter(([re])=>re.test(title.replace(/_/g,' '))).map(([,tag])=>tag);
  return [name,...tags.slice(0,2)].join(' · ').slice(0,100);
}
const shopping=/商場|商店|百货|百貨|购物|商场|購物|デパート|shopping|department store|mall/i;
const railStation=/駅|车站|車站|火车站|铁路站|鉄道駅|鉄道站|rail(?:way)? station|train station|^station$/i;
// Station categories on photo sites also include food, airport lounges,
// special events and the history of the local area.
const unrelatedStation=/寿司|寿し|すし|鮨|食堂|駅弁|弁当|べんとう|わっぱめし|駅そば|丼|ラーメン|麺|定食|弁當|\b(?:sushi|ekiben|bento|noodles?|food|burger|airlines?|aircraft|airbus|boeing|lounge|passport|immigration|airside)\b|rice.ball|飛行機|航空機|空港ラウンジ|internet.kiosk|police.officers?|airport.security.check|スタンプ|記念切符|ポスター|地図|案内図|広告/i;
export const eatery=/^(?:餐饮|餐館|餐厅|餐馆|食堂|咖啡|拉面|面馆|饮食店|料理|饭馆|午餐|晚餐|早餐|喫茶|カフェ|飲食|レストラン|restaurant|cafe|café)/i;
const wrongBuilding=/\b(?:county|interstate|freeway|water tower|state route|highway|traffic interchange|toll booth|county line)\b|郡境|高速道路|給水塔/i;
// A name search is not entity resolution. A foreign-language alias of a
// local restaurant can also denote a county, a river or a surname. Require
// establishment-specific evidence in the *original* file title.
function restaurantSubject(place,title,aliases){
  if(!eatery.test(place[3]||''))return true;
  const line=title.replace(/_/g,' ').normalize('NFKC');
  if(wrongBuilding.test(line))return false;
  const stem=idKey(line);
  const name=idKey(place[6]||place[1]);
  if(name.length>=3&&/[^\x00-\x7F]/.test(name)&&stem.includes(name))return true;
  const hasDining=/喫茶|定食|レストラン|食堂|食事|カフェ|咖啡|食店|餐厅|寿司|弁当|丼|ラーメン|dinner|restaurant|café|coffee|cafe|lunch|bakery|ramen|dining|bistro/i.test(line);
  if(!hasDining)return false;
  const local=String(place[6]||place[1]||'').replace(/[店館]$/,'');
  const localized=/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
  if(localized.test(local)&&!localized.test(line))return false;
  return [local,place[1],...aliases].some(n=>idKey(n).length>=2&&stem.includes(idKey(n)));
}
export function offTopicPhoto(value,kind=''){
  let text=String(value||'');
  try{text=decodeURIComponent(text)}catch{}
  text=text.normalize('NFKC').replace(/_/g,' ');
  if(/toilet|restroom|washroom|lavatory|urinal|便所|トイレ|洗手间|卫生间|厕所|広告ポスター|啓発|平和の日|領土|campaign[- .]poster/i.test(text))return true;
  if(/を卒業(?:いた)?します|営業終了の(?:ご案内|お知らせ)|移転のお知らせ|退店のお知らせ|閉店いたします|店铺搬迁|闭店通知|歇业公告|臨時休業|臨時閉店|営業のお知らせ|閉店のお知らせ|閉鎖のお知らせ|临时[关停]闭|临时休业|temporar(?:y|ily)[\s\w-]{0,35}(?:clos(?:ed|ure)|shutdown)|pandemic related shop signs|closures during|shop closed signs|notice of closure/i.test(text))return true;
  if(eatery.test(kind)&&wrongBuilding.test(text))return true;
  if(railStation.test(kind)&&/旧駅舎|旧站房|代行バス|バス代行|former station building|rail replacement bus|aerial[ -]?(?:photo|view)|空撮|空中写真|航空写真|歴史写真|戦前|廃駅|絵葉書|(?:^|[^\d])(?:18|19)\d{2}(?!\d)/i.test(text))return true;
  if(railStation.test(kind)&&unrelatedStation.test(text))return true;
  return shopping.test(kind)&&/\bcleaning (?:on|of|the|at)\b|清掃作業|jrbus|(?:^|[^a-z])(?:bus|coach|taxi|tram|limousine|subway|train|parade|rally|protest|poster)(?:\b|[- .]|$)|バス(停|車両|乗り場)|広告|イベント|路線バス|交差点|案内所|ポスター/i.test(text);
}
// A category can also contain vehicles, events and tenants. For retail
// require the actual shop (or an attested alias) in the Commons file title.
// Permit one exterior of a named parent building on an exact entity match.
export function subjectPhotos(photos,place,aliases=[],precise=false){
  const kind=place?.[3]||'';
  const names=[place?.[6],place?.[1],...aliases].map(idKey).filter(n=>n.length>=4);
  let building=false;
  return photos.filter(p=>{
    if(offTopicPhoto(p.url+' '+p.page+' '+p.caption,kind))return false;
    if(!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/i.test(p.page))return true;
    let title='';
    try{title=decodeURIComponent(p.page.split('/').at(-1))}catch{return false}
    if(!restaurantSubject(place,title,aliases))return false;
    if(terminalKind(place))return !wrongTerminal(place,title.replace(/_/g,' '));
    if(!shopping.test(kind)&&!railStation.test(kind))return true;
    if(names.some(n=>idKey(title).includes(n)))return true;
    // Untitled camera files on a station's Commons page are weak evidence.
    if(railStation.test(kind))return irregular.test(title.replace(/_/g,' '))||/station(?:ticketoffice|signboard|entrance|platform|building|exterior)/i.test(title);
    if(!precise||building||!/tower|building|exterior|大楼|ビル|外観|全景|タワー/i.test(title))return false;
    building=true;
    return true;
  });
}
const blocked=/map\b|flag|diagram|地図|平面図|図面|断面図|logo|satellite|drawing|postcard|poster|広告|案内図|icon|notice|pamphlet|construction|閉館|昔の|明治|昭和|[._ -]19[0-9]{2}\b|[._ -]18[0-9]{2}\b|illustration|archive|portrait|stamp|painting|poster|閉鎖|shutdown|corona|COVID|SARS|流行|写真集|絵はがき|絵葉書|イベント|nude|cosplay/i;
const terminalKind=place=>/ターミナル|机场|機場|airport|航站/i.test(place[3]+place[6])&&!irregular.test(place[6]||place[1])&&!railStation.test(place[3]);
function wrongTerminal(place,title){
  const id=terminalId(place[6]||place[1]);
  if(id&&terminalId(title)!==id)return true;
  return irregular.test(title)||!/terminal|ターミナル|航站/i.test(title)||
    /livery|airbus|boeing|special.paint|飛行機|JAL\d|ANA\d|vending machine|insurance|poster|views? of .* near terminal|aircraft|tarmac|observation deck|runway|boarding bridge|food|airline|滑走路/i.test(title);
}
export function usefulImage(file,kind){
  const meta=file?.imageinfo?.[0]?.extmetadata;
  const description=tidy(meta?.ImageDescription?.value).slice(0,600);
  const categories=tidy(meta?.Categories?.value);
  // Avoid interpreting the "Signs in ..." category as a useful entrance.
  return !offTopicPhoto([file?.title,meta?.ObjectName?.value,description].join(' '),kind)&&
    !/pandemic related shop signs|temporarily (?:shop )?closed signs|closures during|歴史写真|空中写真|aerial photographs of .*stations/i.test(categories);
}
export function namedPhoto(file,place,names){
  const [,,area,kind]=place;
  const info=file?.imageinfo?.[0],meta=info?.extmetadata;
  const title=tidy(file?.title).replace(/^File:/,'').replace(/_/g,' ');
  const nameBlob=idKey(title),types=tidy(meta?.Categories?.value).split('|').map(idKey);
  if(!title||blocked.test(title)||!usefulImage(file,kind)||!/\.(?:jpe?g|png|webp)$/i.test(title)||!info||
    info.width<480||info.height<320||info.width>info.height*4||info.height>info.width*2.1)return;
  if(!restaurantSubject(place,title,names)||terminalKind(place)&&wrongTerminal(place,title))return;
  if(shopping.test(kind)&&/burger|lunch|food|ramen|飯|ラーメン|案内所|ポスター|広告|交差点|イベント|reception|protest|rally|parade/i.test(title))return;
  const specific=names.find(n=>nameBlob.includes(idKey(n))||terminalKind(place)&&/ terminal \d+$/i.test(n)&&nameBlob.includes(idKey(n.split(/ terminal /i)[0]))&&terminalId(n)===terminalId(title)||types.includes(idKey(n))&&
    !shopping.test(kind));
  if(!specific||!area&&specific.length<6)return;
  const url=info.thumburl,page=info.descriptionurl,lic=tidy(meta?.LicenseShortName?.value);
  const credit=tidy(meta?.Artist?.value||meta?.Attribution?.value);
  if(!/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//i.test(url)||
    !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/i.test(page)||!credit||
    !/^(?:CC BY(-SA)? [\d.]+|CC0|Public domain|PD)\b/i.test(lic))return;
  const terms=String(meta?.LicenseUrl?.value||'').replace(/^http:\/\//,'https://').replace(/^\/\//,'https://');
  return {url:url.split('?')[0],page,caption:describeScene(place[1],title),credit:credit.slice(0,160),lic,
    license:terms.startsWith('https://creativecommons.org/')?terms:page};
}

// Some exact names are aliases. Only follow one unambiguous Commons category
// redirect, not any of the related cities, neighbouring stations or buildings.
async function catalogTerms(names,read,signal){
  const titles=names.filter(n=>/[A-Za-z]/.test(n)&&n.length>=7).flatMap(n=>
    ['Category:'+n,'Category:Interior of '+n,'Category:'+n+' at night']);
  if(!titles.length)return [];
  const api='https://commons.wikimedia.org/w/api.php?';
  const data=await read(api+new URLSearchParams({action:'query',format:'json',formatversion:'2',titles:titles.join('|'),
    prop:'categories|links|categoryinfo',plnamespace:'14',pllimit:'40',cllimit:'40'}),signal).catch(()=>null);
  const results=[];
  for(const p of data?.query?.pages||[]){
    if(!p.pageid||!titles.includes(p.title))continue;
    if(p.categoryinfo?.files)results.push(p.title.slice(9));
    else if(p.categories?.some(c=>c.title==='Category:Category redirects')&&p.links?.length===1){
      const candidate=p.links[0].title.slice(9);
      if(commonsWord.test(candidate)&&!irregular.test(candidate)===!irregular.test(p.title))results.push(candidate);
    }
  }
  return [...new Set(results)].slice(0,3);
}
// Prefer different viewpoints over multiple frames of one sign or statue.
function forScene(pic){
  const label=pic?.caption||'';
  if(!railStation.test(label))return 'main';
  let title='';
  try{title=decodeURIComponent((pic.page||pic.url).split('/').at(-1))}catch{}
  if(unrelatedStation.test(title.normalize('NFKC').replace(/_/g,' ')))return 'other';
  if(/illumination|イルミネーション|電飾|ライトアップ/i.test(title))return 'lights';
  return 'main';
}
// Photo walks can yield dozens of consecutively numbered near-identical
// frames. Keep one per dated camera series and subject before ranking.
function photoSeries(photo){
  let file='';
  try{file=decodeURIComponent(new URL(photo.page).pathname.split('/').at(-1)).replace(/_/g,' ')}catch{return}
  return file.match(/^File:(.{5,100}20\d\d[-.]\d\d[-.]\d\d)[ -]\d{2,4}\.(?:jpe?g|png|webp)$/i)?.[1]||
    file.match(/^File:(.{8,100}terminal ?\d{1,2} (?:arrival|departure) [\w ]+?) 20\d{6}\.(?:jpe?g|png|webp)$/i)?.[1];
}
export function assortedPhotos(list){
  const groups=new Map(),seen=new Set(),series=new Set();
  for(const photo of list){
    const kind=forScene(photo);
    if(!photo?.url||seen.has(photo.url)||kind==='other')continue;
    seen.add(photo.url);
    const label=String(photo.caption||'');
    const scene=kind==='lights'?'夜灯':label.split(' · ').slice(1).join(' · ')||'场景';
    const same=groups.get(scene)||[];
    const key=photoSeries(photo);
    if(key&&series.has(key))continue;
    if(key)series.add(key);
    if(same.length&&kind==='lights')continue;
    if(same.length>=2&&/狮子像|站牌|检票口|售票处|站台/.test(scene))continue;
    same.push(photo);groups.set(scene,same);
  }
  const result=[];
  for(let i=0;i<14;i++)for(const group of groups.values())if(group[i])result.push(group[i]);
  return result;
}
// Do not treat an airport, its railway station and its individual
// terminals as synonyms. Look up only the airport's public Japanese name.
const terminalId=value=>tidy(value).replace(/_/g,' ').match(/(?:terminal|航站楼|ターミナル)\s*[-#]?\s*(\d{1,2})\b/i)?.[1]||
  tidy(value).match(/第?\s*(\d{1,2})\s*(?:ターミナル|号?航站楼)/)?.[1];
async function terminalAlias(place,names,read,signal){
  const local=tidy(place[6]||place[1]);
  const match=local.match(/^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,18}空港)\s*第?(\d{1,2})ターミナル$/u);
  if(!match||!/(?:机场|空港|航站|terminal|airport)/i.test(place[3])||names.some(n=>/airport/i.test(n)&&terminalId(n)===match[2]&&!irregular.test(n)))return;
  const url='https://ja.wikipedia.org/w/api.php?'+new URLSearchParams({action:'query',redirects:'1',prop:'langlinks|extracts',exchars:'240',exintro:'1',explaintext:'1',lllang:'en',lllimit:'1',format:'json',formatversion:'2',titles:match[1]});
  const data=await read(url,signal).catch(()=>null);
  const entry=data?.query?.pages?.[0];
  const label=entry?.langlinks?.find(l=>l.lang==='en')?.title;
  const official=tidy(entry?.extract).slice(0,150).match(/(?:英語|英)[: ]+\s*([A-Za-z '\-]+ Airport)\b/)?.[1]?.trim();
  // Only the official English title in the lead of this exact article
  // and its own English interwiki link. Never nearby airports.
  for(const base of new Set([label,official])){
    if(!commonsWord.test(base)||!/\bAirport$/i.test(base)||irregular.test(base))continue;
    const name=base+' Terminal '+match[2];
    if(commonsWord.test(name)&&!names.includes(name))names.splice(1,0,name);
  }
}
function commonsNames(place,aliases){
  return [...new Set([place[6],...aliases,place[1]].map(tidy).filter(n=>commonsWord.test(n)&&
    !/^\d+$|[:;=]|^hotel$|^station$|^airport$|^viewpoint$|^terminal \d+$/i.test(n)))].slice(0,3);
}
async function commonsFiles(label,category,place,read,signal,cover=false,titleOnly=false){
  const u='https://commons.wikimedia.org/w/api.php?'+new URLSearchParams({action:'query',format:'json',formatversion:'2',
    ...(category?{generator:'categorymembers',gcmtitle:'Category:'+label,gcmtype:'file',gcmlimit:cover?'6':'26'}:
      {generator:'search',gsrnamespace:'6',gsrlimit:cover?'5':terminalKind(place)?'34':'16',
        gsrsearch:titleOnly?'intitle:"'+label+'"':'"'+label+'" filetype:bitmap'}),
    prop:'imageinfo',iiprop:'url|size|extmetadata',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl|Attribution|Categories|ObjectName|ImageDescription',iiurlwidth:cover?'600':'960'});
  const data=await read(u,signal).catch(()=>null);
  return (data?.query?.pages||[]).sort((a,b)=>a.index-b.index);
}
// The exact public category is also available when full-text search is
// busy. Never follow neighbouring categories or download unchosen files.
export async function namedCovers(place,aliases,read,signal,areas=[]){
  const names=commonsNames(place,aliases);
  if(!names.length||/个人|住宅|家里|酒店附近|待定|住处|我家|自宅|私宅|民宅|附近|公寓号/.test(names[0]))return [];
  const regions=areas.map(idKey).filter(n=>n.length>=2);
  for(const method of ['search','title','category']){
    if(signal.aborted)break;
    const files=await commonsFiles(names[0],method==='category',place,read,signal,true,method==='title');
    const photos=files.filter(file=>{
      const meta=file.imageinfo?.[0]?.extmetadata;
      const text=[file.title,meta?.Categories?.value,meta?.ImageDescription?.value].map(v=>idKey(tidy(v)));
      return !regions.length||regions.some(r=>text.some(t=>t.includes(r)));
    }).map(file=>namedPhoto(file,place,names)).filter(Boolean);
    if(photos.length)return photos;
  }
  return [];
}
export async function completeNamedPhotos(records,known,read,signal){
  const tasks=records.filter(({place})=>place[5]&&(known.get(place[0])||[]).length<5&&
    !/个人|住宅|家里|酒店附近|待定|住处|我家|自宅|私宅|民宅|附近|公寓号/.test(place[6]||place[1])).slice(0,18);
  async function work(){
    while(tasks.length&&!signal.aborted){
      const {place,aliases=[]}=tasks.shift(),id=place[0];
      const names=commonsNames(place,aliases);
      const candidates=known.get(id)||[],seen=new Set(candidates.map(p=>p.page));
      await terminalAlias(place,names,read,signal);
      names.splice(3);
      const categories=await catalogTerms(names,read,signal);
      const terms=categories.map(label=>({label,category:true})).concat(names.filter(n=>!categories.includes(n)).map(label=>({label,category:false})));
      if(terminalKind(place))terms.sort((a,b)=>Number(!/airport/i.test(a.label))-Number(!/airport/i.test(b.label))||Number(a.category)-Number(b.category));
      for(const {label,category} of terms){
        if(signal.aborted||assortedPhotos(candidates).length>=12)break;
        for(const row of await commonsFiles(label,category,place,read,signal)){
          const photo=namedPhoto(row,place,shopping.test(place[3])?names:[...names,...categories]);
          if(!photo||seen.has(photo.page))continue;
          candidates.push(photo);seen.add(photo.page);
        }
        if(candidates.length)known.set(id,assortedPhotos(candidates));
      }
    }
  }
  await Promise.all([work(),work(),work()]);
}

// A public property's access page can locate a branch which has no open map
// label. Match the entire Japanese street address, not the nearest station or
// the centre of the embedded map. Use only the property's own coordinate pair.
const addressKey=x=>tidy(x).replace(/^(?:(?:日本|JAPAN)[、, ]*)?(?:〒?\d{3}-?\d{4})?/i,'')
  .replace(/\s/g,'').replace(/[−‐―－]/g,'-').replace(/丁目|番地?/g,'-').replace(/号$/,'');
// Some booking sources omit the rural address markers ōaza / aza.
// Never remove digits, city names, a street component or the 字 in 十文字.
function sameStreet(listed,street){
  if(listed===street)return true;
  const reduce=s=>s.replace(/^(.{1,6}[都道府県].{1,16}?[市町村])大字(?=[一-龥々]{2,}\d)/,'$1')
    .replace(/^(.{1,6}[都道府県].{1,16}?[市町村][一-龥々]{1,10})(?<!文)字(?=[一-龥々]{2,}\d)/,'$1');
  return reduce(listed)===reduce(street);
}
const mapFor=link=>propertyGallery(link).replace(/gallery\.html$/,'rtmap.html');
export function lodgingPoint({page,html},place,address){
  if(!page||mapFor(page)!==page||!html)return;
  const title=tidy(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]).split(/地図・アクセス|【楽天/)[0].trim();
  const local=place[6]||place[1],street=addressKey(address);
  if(!title||idKey(title)!==idKey(local)||street.length<8||!/(都|道|府|県).{1,15}(区|市|町|村|郡).+\d/.test(street))return;
  const locations=[...html.matchAll(/<li\b[^>]{0,350}data-locate=["']hotel-address["'][^>]*>[\s\S]{0,450}?<dd[^>]*>([^<]{4,130})<\/dd>/gi)];
  if(locations.length!==1||!sameStreet(addressKey(locations[0][1]),street))return;
  const readKey=key=>{
    const matches=[...html.matchAll(/<input\b[^>]{1,400}>/gi)].map(m=>m[0]).filter(v=>v.includes('name="'+key+'"')&&v.includes('type="hidden"'));
    if(matches.length!==1)return NaN;
    return Number(matches[0].match(/\bvalue="(\d{2,3}\.\d{4,16})"/)?.[1]);
  };
  const x=readKey('longitude'),y=readKey('latitude');
  if(!(x>=122&&x<=154&&y>=24&&y<=46))return;
  return {name:local,id:place[0],labels:[...new Set([local,place[1]])],matched:title,xy:[x,y],reference:page};
}

export async function locateLodgings(shape,ground,signal,request=fetch){
  const jobs=[];
  for(const place of shape.places){
    const [id,,,kind]=place;
    if(!/住宿|旅馆|酒店|旅館|ホテル|宾馆|民宿|温泉|日帰り|hotel|inn|ryokan/i.test(kind)||ground.points?.some(v=>v.id===id))continue;
    const p=shape.profiles.find(p=>p.id===id);
    if(!p?.address)continue;
    const refs=p.sources.split(',');
    const links=[...p.albums||[],...p.photos.map(t=>t.page),...p.links.map(x=>x[1]),...shape.sources.filter(s=>refs.includes(s[0])).map(s=>s[2])];
    const maps=[...new Set(links.map(mapFor).filter(Boolean))];
    if(maps.length===1)jobs.push([place,p.address,maps[0]]);
    if(jobs.length>=5)break;
  }
  if(!jobs.length||signal.aborted)return;
  const stop=AbortSignal.any([signal,AbortSignal.timeout(5200)]);
  const records=await Promise.allSettled(jobs.map(async([place,address,page])=>{
    const record=await readPropertyPage(page,stop,request);
    return lodgingPoint(record,place,address);
  }));
  for(const r of records){
    if(signal.aborted)return;
    if(r.status==='fulfilled'&&r.value)(ground.points??=[]).push(r.value);
  }
}
