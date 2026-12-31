export type PlaceSymbol=keyof typeof symbolGroup;
type Theme='餐饮'|'游玩'|'住宿'|'交通'|'购物'|'地点';
export const symbolGroup={
  'map-pin':'地点',flag:'地点','fork-knife':'餐饮',coffee:'餐饮',bar:'餐饮',bed:'住宿',
  airplane:'交通',train:'交通',bus:'交通',ferry:'交通','shopping-bag':'购物',
  landmark:'游玩',temple:'游玩',shrine:'游玩',park:'游玩',mountain:'游玩',coast:'游玩',camera:'游玩',onsen:'游玩',star:'游玩',
} as const satisfies Record<string,Theme>;
const types:[PlaceSymbol,RegExp][]=[
  ['flag',/^(?:国家|國家|country)$/i],
  ['coffee',/咖啡|café|茶屋|茶馆|喫茶|甜品|面包店|カフェ|\b(?:cafe|coffee|bakery|tea house|dessert)\b/iu],
  ['bar',/酒吧|居酒屋|酒馆|清吧|\b(?:bar|pub|brewery|night club)\b/iu],
  ['fork-knife',/餐[廳厅馆館饮飲]|美食|早午餐|猪排店|牛排店|炸物店|天妇罗|[早餐中午晚夜]餐|饭[店馆]|食堂|食事|[料割]理|寿司|鮨|[拉荞]面|烧肉|焼肉|烤肉|大排档|小吃|火锅|餃子|蕎麦|うどん|ラーメン|レストラン|飲食店|\b(?:restaurant|dining|eatery|lunch|dinner|breakfast|ramen|sushi|bistro|food|meal takeaway)\b/iu],
  ['bed',/住宿|入住|住在|宿于|温泉旅[馆館]|酒店|旅[馆館店]|民宿|度假村|客栈|旅舍|ホテル|\b(?:stay|hotel|resort|hostel|lodging|motel|ryokan|guest house|staying at)\b/iu],
  // An airport railway or bus station is a separate stop from its terminal.
  ['bus',/(?:机场|機場|空港|airport)\s*(?:公交站|巴士站|巴士总站|バス停|バスターミナル|bus (?:station|stop|terminal))$/iu],
  ['train',/(?:机场|機場|空港|airport)\s*(?:地铁站|地鐵站|站|駅|(?:railway |train )?station)$/iu],
  ['airplane',/机场|機場|空港|航站楼|\bairport\b/iu],
  ['bus',/公交|巴士|客运站|バス|\bbus\b/iu],
  ['ferry',/码头|碼頭|渡口|渡轮|轮渡|フェリー|\b(?:ferry|pier|marina)\b/iu],
  ['train',/地铁|地鐵|高铁|列车|火车|动车|铁路|车站|車站|站(?:西口|东口|南口|北口|出口|入口|地图|检票口|[（( ]|$)|駅|\b(?:rail|subway|metro|train|railway|station)\b/iu],
  ['shopping-bag',/商场|商場|商城|购物|購物|百货|百貨|商店|商圈|市场|市場|夜市|书店|書店|デパート|\b(?:mall|shop|store|shopping|market|department store|outlets?)\b/iu],
  ['coast',/瀑布|の滝$|\bwaterfall\b/iu],
  ['onsen',/温泉|溫泉|泡汤|足汤|室[内外]浴场|露天浴场|浴場|銭湯|湯屋|汤屋|温浴|泡湯|水疗|\b(?:onsen|spa|hot springs?|bathhouse)\b/iu],
  ['shrine',/神社|神宫|神宮|鸟居|鳥居|大社|\bshrine\b/iu],
  ['landmark',/教堂|清真寺|\b(?:church|mosque|cathedral|synagogue)\b/iu],
  ['temple',/[寺庙廟祠]|\btemple\b/iu],
  ['landmark',/博物|美术馆|美術館|展馆|展览|纪念馆|城堡|古迹|古蹟|遗址|宮殿|宫殿|城楼|城門|城门|[城宮]$|[安平][門门]$|\b(?:museum|gallery|landmark|castle|palace|monument|historical place)\b/iu],
  ['park',/公园|公園|花园|庭园|庭園|花園|植物園|动物园|動物園|森林|自然保护区|自然保護區|红树林|紅樹林|赏花|赏樱|\b(?:park|garden|zoo|forest|botanical|nature reserve|nature preserve)\b/iu],
  ['coast',/海[滨边灘滩岸]|沙滩|海水浴|海岛|湖畔|海景|\b(?:beach|lake|island|seaside)\b/iu],
  ['mountain',/登山|徒步|峡谷|山峰|雪山|滑雪|火山|高原|步道|[山岳]$|\b(?:mountain|hiking|ski|natural feature|trail|volcano)\b/iu],
  ['camera',/观景|攝影|摄影|拍摄|拍照|展望|打卡|\b(?:viewpoint|observation deck|photography|scenic spot)\b/iu],
  ['star',/景点|景點|景區|景区|旅游胜地|旅遊勝地|观光胜地|觀光勝地|游玩|观光|體驗|体验|活动|游乐|主題樂園|\b(?:sight|attraction|activity|experience|amusement)\b/iu],
];

// A provider type outranks guesses from the name. Generic experiences can
// still use a more specific sightseeing symbol, e.g. a temple or hot spring.
export function placeIcon(kind:string|undefined,label:string):PlaceSymbol{
  const category=(kind||'').replace(/_/g,' ').trim();
  const explicit=types.find(([,test])=>test.test(category))?.[0];
  // Some general catalogues group Buddhist temples and Shinto shrines.
  if(explicit==='temple'&&/(?:神社|大社|神宮|神宫)$/.test(label))return 'shrine';
  if(explicit==='fork-knife'&&/^(?:餐饮|餐飲|美食|food|dining)$/i.test(category)){
    const specific=types.find(([,test])=>test.test(label))?.[0];
    if(specific==='coffee'||specific==='bar')return specific;
  }
  if(explicit&&explicit!=='star')return explicit;
  return types.find(([,test])=>test.test(label))?.[0]||explicit||'map-pin';
}

/** The same semantic choice for itinerary cards, note previews and printed cards. */
export function cardPlaceIcon(template:string,title:string):PlaceSymbol|undefined{
  if(template==='stay')return 'bed';
  if(template==='visit')return placeIcon(undefined,title);
  if(template==='food')return placeIcon('餐饮',title);
}
