import {createHash} from 'node:crypto';

// Match on the device, before doing any work with a provider. Only public
// geography + sightseeing themes affect the index, never the full message.
// Labels shared with the read-only public atlas. Only public geography is
// canonicalised. An unrecognised qualifier must survive and force a miss.
const atlasAreas = [
  ['日本', ['japan'], [
    ['北海道','hokkaido'],['青森','aomori'],['岩手','iwate'],['宫城','宮城','miyagi'],['秋田','akita'],
    ['山形','yamagata'],['福岛','福島','fukushima'],['茨城','ibaraki'],['栃木','tochigi'],['群马','群馬','gunma'],
    ['埼玉','saitama'],['千叶','千葉','chiba'],['东京','東京','tokyo'],['神奈川','kanagawa'],['新潟','niigata'],
    ['富山','toyama'],['石川','ishikawa'],['福井','fukui'],['山梨','yamanashi'],['长野','長野','nagano'],
    ['岐阜','gifu'],['静冈','静岡','shizuoka'],['爱知','愛知','aichi'],['三重','mie'],['滋贺','滋賀','shiga'],
    ['京都','kyoto'],['大阪','osaka'],['兵库','兵庫','hyogo'],['奈良','nara'],['和歌山','wakayama'],
    ['鸟取','鳥取','tottori'],['岛根','島根','shimane'],['冈山','岡山','okayama'],['广岛','広島','hiroshima'],
    ['山口','yamaguchi'],['德岛','徳島','tokushima'],['香川','kagawa'],['爱媛','愛媛','ehime'],['高知','kochi'],
    ['福冈','福岡','fukuoka'],['佐贺','佐賀','saga'],['长崎','長崎','nagasaki'],['熊本','kumamoto'],['大分','oita'],
    ['宫崎','宮崎','miyazaki'],['鹿儿岛','鹿児島','kagoshima'],['冲绳','沖縄','okinawa'],
    ['札幌','sapporo'],['小樽','otaru'],['函馆','函館','hakodate'],['旭川','asahikawa'],['富良野','furano'],
    ['美瑛','biei'],['洞爷湖','洞爺湖','lake toya'],['登别','登別','noboribetsu'],['知床','shiretoko'],
    ['二世谷','新雪谷','ニセコ','niseko'],['仙台','sendai'],['松岛','松島','matsushima'],['日光','nikko'],
    ['只见线','只見線','只见线沿线','只見線沿線','jr tadami line','tadami line'],
    ['横滨','横浜','yokohama'],['神户','神戸','kobe'],['镰仓','鎌倉','kamakura'],['箱根','hakone'],
    ['名古屋','nagoya'],['金泽','金沢','kanazawa'],['富士山','mount fuji','mt fuji'],['石垣岛','石垣島','ishigaki'],
    ['屋久岛','屋久島','yakushima'],
    ['奥飞驒','奥飛騨','奥飞騨','okuhida'],['飞驒高山','飛騨高山','高山市','takayama'],
    ['下吕','下呂','gero'],['城崎','kinosaki'],['神锅高原','神鍋高原','kannabe'],
    ['加贺','加賀','kaga'],['白马','白馬','hakuba'],['草津','kusatsu'],['越后汤泽','越後湯沢','echigo yuzawa'],
  ]],
  ['泰国', ['thailand'], [
    ['曼谷','bangkok','กรุงเทพมหานคร','krung thep'],
    ['大城','大城府','大城古都','阿育塔雅','阿瑜陀呀','阿育陀耶','阿瑜陀耶','阿尤塔亚','阿育他亚','阿瑜陀亚','phra nakhon si ayutthaya','ayutthaya','ayuthaya','พระนครศรีอยุธยา'],
    ['清迈','chiang mai'],['清莱','chiang rai'],['普吉','普吉岛','phuket'],['芭提雅','芭堤雅','pattaya'],
    ['素可泰','sukhothai'],['华欣','hua hin'],['甲米','krabi'],['武里南','buri ram','buriram'],
    ['苏梅岛','苏梅','koh samui','ko samui'],['北碧','北碧府','kanchanaburi'],['南邦','lampang'],['呵叻','nakhon ratchasima','korat'],
  ]],
  ['马来西亚', ['malaysia'], [
    ['吉隆坡','kuala lumpur'],['槟城','槟榔屿','penang','乔治市'],['马六甲','melaka','malacca'],
    ['兰卡威','浮罗交怡','langkawi'],['布城','putrajaya'],['亚庇','哥打京那巴鲁','kota kinabalu'],
    ['古晋','kuching'],['怡保','ipoh'],['新山','johor bahru'],['沙巴','sabah'],['砂拉越','沙捞越','sarawak'],
  ]],
  ['土耳其', ['türkiye','turkiye','turkey'], [
    ['伊斯坦布尔','istanbul'],['安卡拉','ankara'],['卡帕多奇亚','卡帕多西亚','cappadocia','kapadokya'],
    ['安塔利亚','antalya'],['伊兹密尔','izmir'],['棉花堡','pamukkale'],['科尼亚','konya'],
    ['以弗所','埃菲索斯','ephesus'],['博德鲁姆','bodrum'],['布尔萨','bursa'],['费特希耶','fethiye'],
    ['加济安泰普','gaziantep'],['尚勒乌尔法','sanliurfa','şanlıurfa'],['特拉布宗','trabzon'],
  ]],
  ['英国', ['uk','united kingdom','great britain','britain'], [
    ['伦敦','london'],['爱丁堡','edinburgh'],['牛津','oxford'],['剑桥','cambridge'],['巴斯','bath'],
    ['约克','york'],['曼彻斯特','manchester'],['利物浦','liverpool'],['格拉斯哥','glasgow'],
    ['贝尔法斯特','belfast'],['卡迪夫','加的夫','cardiff'],['英国湖区','lake district'],['巨石阵','巨石阵周边','stonehenge'],
  ]],
  ['德国', ['germany','deutschland'], [
    ['柏林','berlin'],['慕尼黑','munich','münchen'],['汉堡','hamburg'],['法兰克福','frankfurt'],['科隆','cologne','köln'],
    ['德累斯顿','德勒斯登','dresden'],['海德堡','heidelberg'],['纽伦堡','nuremberg','nürnberg'],['波茨坦','potsdam'],
    ['杜塞尔多夫','düsseldorf','dusseldorf'],['斯图加特','stuttgart'],['莱比锡','leipzig'],['菲森','福森','füssen','fussen'],
  ]],
  ['瑞士', ['switzerland','schweiz'], [
    ['苏黎世','zürich','zurich'],['日内瓦','geneva','genève'],['卢塞恩','琉森','lucerne','luzern'],
    ['伯尔尼','伯恩','bern'],['因特拉肯','interlaken'],['采尔马特','策马特','zermatt'],['巴塞尔','basel'],
    ['蒙特勒','montreux'],['洛桑','lausanne'],['格林德瓦','格林德瓦尔德','格林德尔瓦尔德','grindelwald'],
    ['劳特布龙嫩','劳特布伦嫩','lauterbrunnen'],['圣莫里茨','st moritz'],
  ]],
  ['捷克', ['czechia','czech republic'], [
    ['布拉格','prague','praha'],['布尔诺','brno'],['捷克克鲁姆洛夫','克鲁姆洛夫','克鲁姆洛夫小镇','ck小镇','cesky krumlov','český krumlov'],
    ['卡罗维发利','卡罗维瓦利','karlovy vary'],['库特纳霍拉','kutná hora','kutna hora'],
    ['奥洛穆茨','olomouc'],['比尔森','pilsen','plzeň'],['利贝雷茨','liberec'],['捷克布杰约维采','布杰约维采','české budějovice','ceske budejovice'],
  ]],
  ['克罗地亚', ['croatia','hrvatska'], [
    ['萨格勒布','zagreb'],['杜布罗夫尼克','杜布罗夫纳克','dubrovnik'],['斯普利特','split'],['扎达尔','zadar'],
    ['普拉','pula'],['罗维尼','rovinj'],['十六湖','十六湖国家公园','普利特维采湖群','plitvice lakes','plitvice'],
    ['希贝尼克','šibenik','sibenik'],['赫瓦尔岛','赫瓦尔','hvar'],['里耶卡','rijeka'],
  ]],
];
const names=[
  ...atlasAreas.flatMap(([, ,areas])=>areas),
  ['香港','hong kong'],['香港岛','港岛'],['北京','beijing'],['上海','shanghai'],['杭州','hangzhou'],
  ['巴黎','paris'],['罗马','rome'],['新加坡','singapore'],['首尔','seoul'],
  ['暹粒','siem reap'],['金边','phnom penh'],['河内','hanoi'],['台北','taipei'],
];
const aliases=names.flatMap(([name,...rest])=>[name,...rest].map(label=>[label,name]))
  .sort(([a],[b])=>b.length-a.length);
const themes=[
  ['lunar',/农历新年|農曆新年|春节(?:期间|假期)?|春節|过年|過年|lunar new year|chinese new year/giu],
  ['khmer',/(?:高棉|吴哥(?:窟)?|柬埔寨(?=式|风))(?:风格?|式|风情|时期|风格特色)?(?:的)?(?:(?:古代|古典|古)?(?:建筑群?|建築群?|寺庙|神庙|佛塔)|历史遗迹|遗址|遗迹|古迹|风格|文化)?|(?:khmer|angkor)(?:[- ]style)?(?: architecture| temples?| ruins?| sites?)?/giu],
  ['temple',/古寺|寺院|寺庙|佛寺|神社|寺廟|庙宇|神庙|temples?|shrines?/giu],
  ['heritage',/历史遗迹|古代遗址|历史古迹|历史遗址|历史建筑|古建筑群?|古迹|遗址|遗迹|古城|古都|文物|historic sites?|ruins?/giu],
  ['modern',/现代建筑|現代建築|modern architecture/giu],['architecture',/建筑群?|建築群?|architecture/giu],
  ['market',/夜市|night markets?/giu],
  ['food',/本地小吃|当地小吃|小吃|美食|美味|street food|food/giu],
  ['museum',/博物馆|博物院|museums?/giu],['art',/美术馆|画廊|艺术馆|艺术展|galleries/giu],
  ['sakura',/赏樱花?|樱花|櫻花|cherry blossoms?/giu],['autumn',/赏枫|枫叶|红叶|秋色|autumn leaves/giu],
  ['snow',/雪景|冬雪|看雪|玩雪|赏雪|雪山|雪地|snow/giu],['onsen',/泡温泉|温泉浴场|温泉|泡汤|hot springs?|onsen/giu],
  ['sea',/海滨|海滩|海边|沙滩|beaches|beach/giu],['hiking',/登山|爬山|徒步|远足|hiking/giu],
  ['night',/夜景|夜色|night views?/giu],['sunset',/夕阳|日落|落日|sunsets?/giu],
  ['rail',/铁路摄影|拍火车|铁道摄影|铁路风光|火车机位/gu],
  ['photo',/摄影|拍照|拍摄|拍片|photography/giu],['garden',/园林|花园|公园|gardens?/giu],
];
// Only this fixed public vocabulary can be passed to the venue researcher.
const interests={khmer:'高棉风格建筑',temple:'寺庙',heritage:'历史遗迹',modern:'现代建筑',
  architecture:'建筑',market:'夜市',food:'当地美食',museum:'博物馆',art:'艺术',sakura:'樱花',
  autumn:'红叶',snow:'雪景',onsen:'温泉',sea:'海滩',hiking:'徒步',night:'夜景',sunset:'日落',
  rail:'铁路摄影',photo:'摄影',garden:'园林',lunar:'春节出游'};
const broad=new Map(atlasAreas.flatMap(([name,aliases])=>[name,...aliases].map(a=>[a,name])));
const atlasCities=new Set(atlasAreas.flatMap(([, ,areas])=>areas.map(([city])=>city)));
const atlasLabels=new Set(aliases.filter(([,city])=>atlasCities.has(city)).map(([name])=>name));
const word=label=>/[a-z]/.test(label)?'(?<![a-z])'+label+'(?![a-z])':label;
const countries=[
  ...atlasAreas.map(([name,aliases,areas])=>[new RegExp([name,...aliases].map(word).join('|'),'iu'),areas.map(([city])=>city).join(' ')]),
  [/中国/u,'北京 上海 杭州 香港 香港岛 台北'],[/韩国/u,'首尔'],[/意大利/u,'罗马'],
  [/法国/u,'巴黎'],[/越南/u,'河内'],[/柬埔寨/u,'暹粒 金边'],
];
const countryPattern=countries.map(([pattern])=>pattern.source).join('|');
const countryPrefix=new RegExp('^(?:'+countryPattern+')(?=.{2})','iu');
const clean=s=>s.normalize('NFKC').trim().toLowerCase().replace(/臺/g,'台').replace(/風/g,'风').replace(/國/g,'国').replace(/東京都|东京都/gu,'东京')
  .replace(/\bjr\s*(?=只見線|只见线)/gu,'');
const canonical=label=>aliases.find(([alias])=>alias===label)?.[1]??label;

// Cross-script references for public guides that don't print the Thai
// spelling in their page titles. These are lookup hints, never results.
// Read the actual article, checking its heading, romanisation AND city.
const guideKey=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
const tourismGuides=[
  ['曼谷','バンコク','wat-arun','ワット・アルン (暁の寺)','Wat Arun',
    ['วัดอรุณราชวราราม','วัดอรุณราชวรารามราชวรมหาวิหาร','วัดอรุณ','郑王庙','黎明寺','Wat Arun Ratchawararam']],
  ['大城','アユタヤ','wat-chai-wattanaram','ワット・チャイワッタナラーム','Wat Chai Wattanaram',
    ['วัดไชยวัฒนาราม','柴瓦塔那兰寺','柴瓦塔纳兰寺','Wat Chaiwatthanaram']],
  ['大城','アユタヤ','wat-rajaburana','ワット・ラチャブラナ','Wat Rajaburana',
    ['วัดราชบูรณะ','拉差布拉纳寺','拉嘉布拉那寺','Wat Ratchaburana']],
  ['大城','アユタヤ','wat-putthai-sawan','ワット・プッタイサワン','Wat Putthai Sawan',
    ['วัดพุทไธศวรรย์','普泰沙旺寺','Wat Phutthaisawan']],
];
export function publisherGuide({name,local,region}){
  const nameKey=guideKey(name?.replace(/[（(][^()（）]+[）)]$/u,''));
  const key=guideKey(local);
  for(const [city,area,slug,title,latin,aliases] of tourismGuides){
    if(city!==region)continue;
    const keys=[...aliases,title,latin].map(guideKey);
    if(!keys.includes(key||nameKey))continue;
    // Do not use a contradictory pair of labels for two sites.
    if(tourismGuides.some(([,,,,,list])=>list.some(n=>guideKey(n)===nameKey))&&!keys.includes(nameKey))return;
    return {url:'https://www.thailandtravel.or.jp/'+slug+'/',title,local:aliases[0],
      matches:read=>read?.title?.split('|')[0].trim()===title&&
        read.text.split('\n').slice(0,8).some(s=>s.trim()===area)&&
        read.text.split('\n').slice(0,8).some(s=>s.trim()===latin||s.trim().startsWith(latin+' '))};
  }
}

// Only a closed set of countries can be used as broad discovery scopes.
// Keep the public destination on the card, not a traveller's original wording.
export function catalogRegion(city,region){
  if(typeof region!=='string')return;
  if(!broad.has(city))return matchesCity(city,region)?city:undefined;
  const value=clean(region).replace(/東京都/gu,'東京');
  const allowed=countries.find(([pattern])=>pattern.test(city))[1].split(' ');
  const hits=countries.filter(([pattern])=>pattern.test(value));
  if(hits.some(([pattern])=>!pattern.test(city)))return;
  const areas=[];
  for(const [alias,canonical] of aliases){
    if(areas.some(a=>a.city===canonical))continue;
    const at=/[a-z]/.test(alias)?value.search(new RegExp('\\b'+alias+'\\b')):value.indexOf(alias);
    if(at<0||canonical==='大城'&&/大城市|大城区|大城县/.test(value))continue;
    if(!allowed.includes(canonical))return;
    areas.push({city:canonical,at});
  }
  if(!areas.length)return hits.length?city:undefined;
  return areas.sort((a,b)=>a.at-b.at).slice(0,2).map(a=>a.city).join('·');
}
// A memory request is never a new public destination, including in Explore.
const personalHistory=/历史(?!遗迹|遗址|古迹|建筑)|上次|上回|那次|曾经|以往|以前|之前|过去|前年|去年|去过(?!年)|住过|来过|看过|游过|记录|回忆|我(?:们)?的/iu;
const exclusions=/[\d@#:\/\\\n]|大城市|大城区|大城县|原文|笔记|项目|素材|攻略|行程|规划|推荐过|历史记录|收藏|刚才|附近|周边|更多|换一|另[外一]|补充|重[查新]|核[查实对]|最新|实时|今天|明天|下周|周末|暑假|寒假|时间|交通|路线|机票|酒店|住宿|票价|门票|预订|预算|免费|便宜|亲子|孩子|老人|朋友|家人|带着|同行|无障碍|过敏|避开|不要|不想|除[了外]|别去|不去|没有|私人|隐私|写一|翻译|分析|研究|报告|公司|住宅|房子|住处|家里|家中|办公室|公寓|姓名|电话|小区|住所|地址|客户|联系人|邻居|单位|校友|同学|老板|自己|见面|出差|返乡|文章|设计|[他她它]的|再来|again|instead|avoid|except|without|nearby/iu;
const filler=/(?:我(?:们)?|帮忙|帮|请问|请|打算|计划|准备|希望|推荐|建议|给|想要?|这次|主要|喜欢|对|感兴趣|专门|着重|顺便|偏爱|偏好|比较|一去|一看|想了解|了解|为目的|方面|之旅|重点|最|特别|哪些|有什么|有啥|有哪些|哪里|哪儿|哪玩|哪些地方|一些|几个|几处|什么|一下|看看|看一看|看下|看|欣赏|参观|游览|逛逛|游玩|玩玩|探索|体验|找找|找|旅行|旅游|卡片|值得|适合|可以|地方|地点|景点|打卡|好去处|去处|怎么玩|玩什么|游|玩|的|了|吧|呢|吗|呀|好玩|想法|风格|特色|为主|风|式|前往|去往|前去|去|到|在)|\b(?:i|we|want|would|like|love|to|go|visit|in|see|explore|things|do|places|for|please|suggest|recommend|sights?|where|can|the|of|and|thailand|japan)\b/giu;
const countryNames=new RegExp(countryPattern,'giu');
const wholeCountry=new RegExp('('+countryPattern+')(?:全境|全国)','giu');
const normalizeScope=value=>clean(value).replace(wholeCountry,(phrase,name)=>broad.has(name)?name:phrase);
const separators=/[\s,、。.!?;·&+~…“”「」『』'’\-]+|以及|还有|和|与|及|跟|或|并|再/gu;

function destinations(line) {
  // Parse unrestricted city names only inside a destination phrase. An
  // unfamiliar modifier elsewhere must force a miss, not disappear as noise.
  const countryOnly=line.replace(countryNames,s=>broad.get(s)||s)
    .replace(filler,'').replace(separators,'');
  if(broad.has(countryOnly))return [broad.get(countryOnly)];
  const found=[];
  let rest=line;
  for(const [alias,city] of aliases){
    if(!rest.includes(alias))continue;
    const pattern=new RegExp(word(alias),'gu');
    rest=rest.replace(pattern,(label,at)=>{
      if(!found.some(t=>t.city===city))found.push({city,at});
      return ' '.repeat(label.length);
    });
  }
  if(found.length){
    const unknown=rest.replace(countryNames,'').replace(filler,'').replace(separators,'');
    if(unknown)return;
    const cities=found.sort((a,b)=>a.at-b.at).filter((t,i)=>{
      const next=found[i+1];
      return !(t.city==='北海道'&&next&&/^(札幌|小樽|函馆|旭川|富良野|美瑛|登别|洞爷湖|知床|二世谷)$/u.test(next.city)&&
        !rest.slice(t.at,next.at).trim());
    }).map(t=>t.city);
    const country=countries.filter(([re])=>re.test(rest));
    if(country.length>1)return;
    if(country.length&&cities.some(city=>!country.some(([,list])=>list.split(' ').includes(city))))return;
    return cities;
  }
  const place=line.replace(/^(?:(?:请|帮我|我|我们|推荐|计划|打算|准备|想|去|到|前往|在|看看|逛逛)\s*)+/u,'')
    .split(/[,。!?;]|看看|想看|游览|欣赏|体验|参观|旅行|旅游|景点|推荐|的|有哪些|有什么|看|逛|玩|找|去看/u)[0].trim();
  if(!place||line.replace(place,'').replace(filler,'').replace(separators,''))return;
  const parts=place.split(/、|和|与|及|以及|跟/).map(s=>s.trim().replace(countryPrefix,'').replace(/市$/u,''));
  return parts.every(s=>/^[\p{Script=Han}·]{2,10}$/u.test(s)&&!/(?:家|路|街|村|巷|号|楼|室|区内|门口|那里|这里|推荐|喜欢|那个)$/u.test(s)&&!countries.some(([re])=>re.test(s)))?[...new Set(parts.map(canonical))]:undefined;
}

export function travelTopics(value){
  if(typeof value!=='string'||value.length>110)return;
  let q=normalizeScope(value);
  const everyday=/值得一?去|好去处/u.test(q);
  const guide=/攻略/u.test(q);
  // A public guide is eligible only when the whole remaining phrase is
  // a known destination + optional themes, without planning instructions.
  if(guide)q=q.replace(/(?:做|来|给我?)?一份/gu,' ').replace(/(?:旅行|旅游|游玩|景点)?攻略/gu,' 景点 ');
  if(q.includes('巨石阵周边'))q=q.replace('巨石阵周边','巨石阵');
  // A broad discovery request can name the card fields. Date-specific
  // opening and pricing questions still use the normal live lookup.
  if(/推荐|想去|打算去|计划去|想看|景点|旅行/u.test(q))
    q=q.replace(/(?:请|给出|包括|包含|附上|带上|配上|附带|带|附|有|想要|请给)?(?:实景照片|实景图|图片|照片|相片|配图|推荐理由|玩法|怎么玩|门票(?:价格)?|开放时间|开放时段)/gu,' ');
  if(!q||personalHistory.test(q)||exclusions.test(q))return;
  if(/(?:过年|春节|农历新年|過年|春節)/u.test(value)&&/开放|开门|休息|营业|涨价|门票|当日|当天|哪天|几号|除夕|初[一二三四五六七八九十]|期间能|闭馆|是否/u.test(value))return;
  // Accept the catalogue's own theme names. These extra phrasings are
  // restricted to listed places, never a guessed name from free text.
  const phrasing=q.replace(/(?:当地|本地)(?:的?美食|的小吃)/gu,'美食')
    .replace(/艺术(?!馆|展)/gu,'艺术馆').replace(/春节出游/gu,'春节')
    .replace(/推荐几[家座]/gu,'推荐几个');
  const listedOnly=guide||phrasing!==q;
  q=phrasing;
  const labels=[];
  for(const [name,pattern] of themes){
    const next=q.replace(pattern,' ');
    if(next!==q)labels.push(name);
    q=next;
  }
  const explicit=labels.length>0||/推荐|旅游|旅行|想去|计划去|打算去|景点|探索|怎么玩|好玩|只见线|只見線|tadami line|places to visit|things to do/u.test(q);
  if(!explicit&&!everyday)return;
  const cities=destinations(q);
  if(!cities?.length||cities.length>4||labels.length>3)return;
  if((listedOnly||!explicit)&&cities.some(city=>!atlasCities.has(city)&&!broad.has(city)))return;
  return cities.map(city=>({
    city,interest:labels.map(name=>interests[name]).join('、'),
    key:createHash('sha256').update(JSON.stringify(['qd.venues.1',city,labels])).digest('hex'),
  }));
}

// A specific sightseeing theme or a request for suggestions is sufficient.
// A date and destination alone still start the ordinary travel conversation.
export function wantsPlaces(question,topics){
  return /攻略|推荐|值得|有哪些|景点|怎么玩|好玩|去处|看什么|suggest|recommend|places to visit|things to do/iu.test(question)||
    topics.some(t=>t.city==='只见线'||!!t.interest&&t.interest!==interests.lunar);
}

export function matchesCity(city,region){
  if(typeof region!=='string'||city==='大城'&&/大城市|大城区|大城县/.test(region))return false;
  if(broad.has(city))return !!catalogRegion(city,region);
  const value=clean(region);
  const country=countries.filter(([re])=>re.test(value));
  if(country.length&&names.some(([c])=>c===city)&&!country.some(([,list])=>list.split(' ').includes(city)))return false;
  if(aliases.some(([alias,canonical])=>canonical===city&&
    (/[a-z]/.test(alias)?new RegExp('\\b'+alias+'\\b').test(value):value.includes(alias))))return true;
  return value.replace(countryPrefix,'').startsWith(city);
}

// Derive eligibility from the committed turn and its real note, not an IPC
// option. A More request may only continue an unambiguous public discovery
// turn. Seen labels are used locally, never as lookup keys or contributions.
export function travelRequest(note,input){
  const s=note?.studio;
  const turn=s?.turns.find(t=>t.id===input.requestId);
  if(!turn||turn.stopped||turn.dismissed||turn.result||turn.mode!==input.mode||turn.question!==input.question||
    !['ideas','explore'].includes(turn.mode)||s.kind!=='travel'&&input.interpret?.scope!=='note'||
    s.dates?.start||s.work?.refs?.length||s.clips?.length||s.collected?.length||note.projectTripPlan?.days?.length||
    turn.reference||turn.bookingFor||turn.workspace||turn.media||turn.originalId||turn.operation||
    input.direct||input.workspace||input.imageIds||input.pictures||input.recognizeOriginal||
    input.channel||input.work||input.operation||input.flight||input.planBrief||input.interpret?.itinerary||
    input.interpret&&!['note','travel','trip'].includes(input.interpret.scope))return;
  if(s.trip?.start||s.trip?.days||s.trip?.companions&&!/^(?:待定|稍后确定|稍后决定|未定)$/.test(s.trip.companions))return;
  let question=turn.question,originMode=turn.mode;
  if(turn.expansion||input.expandIdeas){
    if(!turn.expansion||turn.mode!=='ideas'||input.interpret||!Array.isArray(input.expandIdeas?.seen)||
      !['再推荐一些没看过的地点。','再推荐一批没看过的地点，每处一句玩法。'].includes(turn.question)||
      !input.expandIdeas.seen.length||s.turns.at(-1)!==turn||turn.updateView!=='ideas')return;
    const base=s.turns.slice(0,-1).reverse().find(t=>!t.expansion);
    if(!base?.result?.catalog||base.stopped||base.dismissed||base.reference||base.media||base.workspace||
      base.operation||base.originalId||(base.basedOnBrief??0)!==(turn.basedOnBrief??0)||(base.basedOnPlan??0)!==(turn.basedOnPlan??0)||
      !['ideas','explore'].includes(base.mode))return;
    question=base.question;
    originMode=base.mode;
  }
  // In the Explore search field a bare, listed destination has an explicit
  // meaning. Never infer a public query from a place name in an ordinary note.
  if(s.kind==='travel'&&originMode==='explore'&&typeof question==='string'&&question.length<=64){
    const label=normalizeScope(question).replace(/[.!?。]+$/u,'').trim();
    const local=label.replace(countryPrefix,'').trim();
    if(broad.has(label)||atlasLabels.has(label)||atlasLabels.has(local))question=label+'旅行攻略';
  }
  const topics=travelTopics(question);
  if(s.trip?.when&&!/^(待定|稍后确定|未定)$/u.test(s.trip.when)&&
    !(/^(过年|春节|农历新年)$/u.test(s.trip.when)&&topics?.every(t=>t.interest.includes(interests.lunar))))return;
  if(!topics||s.trip?.destination&&!topics.every(t=>matchesCity(t.city,s.trip.destination)))return;
  return topics;
}

// This is a read-only, closed-vocabulary lookup. An itinerary can name several
// cities, an origin, and a holiday without being safe to publish as a new card.
const geography=atlasAreas.flatMap(([name,other,areas])=>[
  ...[name,...other].map(alias=>[alias,name,name]),
  ...areas.flatMap(([city,...rest])=>[city,...rest].map(alias=>[alias,city,name])),
]).sort(([a],[b])=>b.length-a.length);
const placePattern=new RegExp(geography.map(([alias])=>word(alias)).join('|'),'giu');
function publicAreas(value){
  const line=clean(value).replace(/(?:从|由)\s*[\p{L}· ]{1,24}?(?=出发|启程|飞往|前往|去往|往返|来回|到|去)/gu,'')
    .replace(/[\p{L}· ]{2,12}(?:出发|起飞)(?=[,。!?\n]|$)/gu,'');
  return [...line.matchAll(placePattern)].flatMap(m=>{
    const [,city,country]=geography.find(([a])=>a===m[0])??[];
    if(!city||city==='大城'&&/^[市区县]/.test(line.slice(m.index+m[0].length)))return [];
    const lead=line.slice(0,m.index).slice(-12);
    const tail=line.slice(m.index+m[0].length,m.index+m[0].length+12);
    return [{city,country,round:/往返|来回|进出/.test(lead.slice(-3)+tail.slice(0,4)),
      brief:/短暂|短游|逛一下|过一下|半天|只留一[天晚]|一晚|一天就够|匆匆/.test(tail)||
        /短暂|短游|只留一天去/.test(lead),
      asked:/几天|几晚|多久/.test(lead+tail)}];
  });
}
export function outlineRequest({days,statements,area}){
  const q=statements.join('\n');
  if(!Number.isInteger(days)||days<1||days>21||
    /不去|不要去|不想去|不想玩|别去|排除|避开|不泡|不要温泉|不要雪|取消|只去|只在|不要推荐|不要安排|不排行程|except|avoid|instead of/i.test(q))return;
  const all=statements.flatMap(publicAreas);
  const explicit=area?publicAreas(area):[];
  if(!all.length)all.push(...explicit);
  if(!all.length||new Set(all.map(t=>t.country)).size>1||area&&(!explicit.length||
    !explicit.some(t=>all.some(a=>a.city===t.city||t.city===a.country))))return;
  const byCity=new Map();
  for(const item of all){
    if(item.city===item.country)continue;
    const first=byCity.get(item.city);
    byCity.set(item.city,{...item,brief:item.brief||!!first?.brief,round:item.round||!!first?.round,asked:item.asked||!!first?.asked});
  }
  if(!byCity.size||byCity.size>4||byCity.size>days)return;
  const places=[...byCity.values()];
  const gate=places.find(t=>t.round)??places[0];
  if(gate.round&&gate!==places[0])places.unshift(...places.splice(places.indexOf(gate),1));
  // A holiday is a window, never evidence of an event or of opening hours.
  const labels=themes.filter(([name,re])=>name!=='lunar'&&q.search(re)>=0).map(([name])=>name);
  const snow=labels.includes('snow')||/滑雪|雪场|打雪仗/.test(q);
  const spa=labels.includes('onsen');
  const mountains=places.every(t=>['大阪','京都','神户','名古屋','奈良','东京','金泽'].includes(t.city));
  if((snow||spa)&&mountains&&days>=places.length+3&&!/只玩|不出|市内|不要离开|不想出/.test(q)){
    // Adjacency selects regional indices. No itinerary, venue IDs, hotel,
    // transport, prices or day counts are stored in the gateway table.
    const nearby=gate.city==='东京'?['白马']:days>=7&&snow?['飞驒高山','奥飞驒']:
      snow?['神锅高原']:['城崎'];
    for(const city of nearby.slice(0,4-places.length))places.push({city,extra:true});
  }
  const keys=[];
  const add=(city,tags=[])=>{
    const topic={city,key:createHash('sha256').update(JSON.stringify(['qd.venues.1',city,tags])).digest('hex')};
    keys.push(topic);
    return topic;
  };
  for(const p of places)p.base=add(p.city);
  for(const p of places){
    if(keys.length>=4)break;
    const tags=labels.filter(t=>!['snow','onsen'].includes(t)||!places.some(v=>v.extra));
    if(tags.length)p.theme=add(p.city,tags.slice(0,2));
  }
  return {days,keys,places,snow,spa,gate};
}
