import {additionalPlaceTopics} from './travel-sources.mjs';

// Labels shared with the read-only public atlas. Only public geography is
// canonicalised. An unrecognised qualifier must survive and force a miss.
// Provinces and their public subregions form a closed set. A province
// immediately followed by one of its cities is one scope, not a route.
const provinces={
  北京:'',
  天津:'',
  河北:'承德 秦皇岛 石家庄 张家口 保定 邯郸 唐山',
  山西:'太原 大同 晋中 忻州 朔州 运城 晋城 临汾',
  内蒙古:'呼和浩特 鄂尔多斯 呼伦贝尔 兴安盟 包头 赤峰 阿拉善 通辽',
  辽宁:'沈阳 大连 丹东 本溪 鞍山 阜新',
  吉林:'长春 吉林市 延边 通化 白山',
  黑龙江:'哈尔滨 牡丹江 大兴安岭 黑河 齐齐哈尔',
  上海:'',
  江苏:'南京 苏州 扬州 无锡 常州 镇江 泰州',
  浙江:'杭州 宁波 绍兴 湖州 嘉兴 台州 温州 金华',
  安徽:'合肥 黄山 池州 安庆 宣城 六安 芜湖',
  福建:'福州 厦门 泉州 龙岩 宁德 南平 漳州 三明',
  江西:'南昌 九江 上饶 萍乡 景德镇 鹰潭 吉安',
  山东:'济南 青岛 泰安 济宁 威海 烟台 潍坊 临沂 日照',
  河南:'郑州 洛阳 开封 安阳 焦作 信阳',
  湖北:'武汉 宜昌 十堰 恩施 襄阳 神农架 荆州 孝感 黄冈',
  湖南:'长沙 张家界 湘西 岳阳 郴州',
  广东:'广州 深圳 江门 潮州 汕头 佛山 梅州 惠州 顺德 中山 珠海 揭阳 清远 阳江',
  广西:'南宁 桂林 北海 崇左 柳州 百色 贺州',
  海南:'海口 三亚 陵水 万宁 琼海',
  重庆:'',
  四川:'成都 阿坝 乐山 甘孜 广元 雅安 眉山 德阳 巴中 南充',
  贵州:'贵阳 安顺 黔东南 铜仁 毕节 遵义 黔西南 黔南 六盘水',
  云南:'昆明 大理 丽江 迪庆 西双版纳 红河',
  西藏:'拉萨 日喀则 林芝 山南 阿里',
  陕西:'西安 渭南 延安 宝鸡 汉中 咸阳',
  甘肃:'兰州 酒泉 张掖 天水 甘南 嘉峪关 武威',
  青海:'西宁 海南州 海西 黄南 海东 海北',
  宁夏:'银川 固原 吴忠 中卫',
  新疆:'乌鲁木齐 昌吉 吐鲁番 伊犁 博尔塔拉 喀什 阿勒泰 阿克苏 巴音郭楞 克拉玛依 哈密',
  香港:'香港岛',
  澳门:'',
  台湾:'台北 新北 台中 台南 南投 花莲 高雄 屏东',
};
const regionNames=new Map(Object.entries(provinces).flatMap(([p,areas])=>areas?areas.split(' ').map(city=>[city,p]):[]));
// Only reviewed parent/child pairs may occur at depth four. A locality
// on a card need not be a separate destination in the public query menu.
const districts=new Map([
  ['顺德','佛山'],['鼓浪屿','厦门'],['平潭','福州'],['东山岛','漳州'],['武夷山','南平'],
]);
const chinaAliases={
  惠州:['huizhou'],佛山:['foshan'],顺德:['shunde','佛山顺德','佛山顺德区','佛山市顺德','佛山市顺德区','佛山·顺德'],
  中山:['zhongshan'],珠海:['zhuhai'],潮州:['chaozhou'],汕头:['shantou'],揭阳:['jieyang'],
  清远:['qingyuan'],阳江:['yangjiang'],
  北京:['beijing'],上海:['shanghai'],天津:['tianjin'],重庆:['重慶','chongqing'],香港:['hong kong','香港特别行政区'],
  香港岛:['港岛'],澳门:['澳門','macau','macao','澳门特别行政区'],台北:['taipei'],台湾:['台灣','taiwan'],
  杭州:['hangzhou'],南京:['nanjing'],广州:['guangzhou'],深圳:['shenzhen'],西安:['xian',"xi'an"],
  成都:['chengdu'],武汉:['wuhan'],苏州:['suzhou'],厦门:['xiamen'],青岛:['qingdao'],昆明:['kunming'],
  内蒙古:['内蒙古自治区'],广西:['广西壮族自治区'],西藏:['西藏自治区'],宁夏:['宁夏回族自治区'],新疆:['新疆维吾尔自治区'],
  海南州:['海南藏族自治州'],阿坝:['阿坝州','阿坝藏族羌族自治州'],甘孜:['甘孜州','甘孜藏族自治州'],
  大兴安岭:['大兴安岭地区'],阿拉善:['阿拉善盟'],西双版纳:['西双版纳州','西双版纳傣族自治州'],
};
const chinaAreas=[...Object.keys(provinces),...regionNames.keys()].map(name=>{
  const suffix=districts.has(name)?'区':['北京','天津','上海','重庆'].includes(name)?'市':
    Object.hasOwn(provinces,name)?/^(内蒙古|广西|西藏|宁夏|新疆|香港|澳门)$/.test(name)?'':'省':
    /^(吉林市|海南州|香港岛|兴安盟|武夷山|大兴安岭|神农架|阿拉善|延边|恩施|湘西|阿坝|甘孜|黔西南|黔南|黔东南|红河|西双版纳|阿里|甘南|海西|海北|黄南|昌吉|伊犁|博尔塔拉|巴音郭楞|喀什|阿克苏|阿勒泰)$/.test(name)?'':'市';
  return [name,...chinaAliases[name]??[],...suffix?[name+suffix]:[]];
});
const atlasAreas = [
  ['中国',['china'],chinaAreas],
  ['法国',['france'],[['巴黎','paris']]],
  ['意大利',['italy','italia'], [
    ['罗马','rome','roma'],['佛罗伦萨','佛羅倫斯','florence','firenze'],['威尼斯','venice','venezia'],
    ['米兰','米蘭','milan','milano'],['那不勒斯','那波利','naples','napoli'],['庞贝','庞培','pompeii','pompei'],
    ['阿马尔菲海岸','阿玛菲海岸','amalfi coast'],['五渔村','五漁村','cinque terre'],['托斯卡纳','托斯卡纳山谷','tuscany','toscana'],
    ['锡耶纳','西耶纳','siena'],['圣吉米尼亚诺','san gimignano'],['皮恩扎','pienza'],
  ]],
  ['西班牙',['spain','españa','espana'], [
    ['巴塞罗那','巴塞隆納','barcelona'],['马德里','馬德里','madrid'],['塞维利亚','塞維利亞','seville','sevilla'],
    ['格拉纳达','格拉納達','granada'],['瓦伦西亚','巴伦西亚','valencia','valència'],
    ['圣塞巴斯蒂安','圣塞巴斯提安','san sebastián','san sebastian','donostia'],['科尔多瓦','科尔多巴','córdoba','cordoba'],
  ]],
  ['波兰',['poland','polska'], [
    ['华沙','華沙','warsaw','warszawa'],['克拉科夫','kraków','krakow','cracow'],
    ['奥斯维辛','奥斯威辛','oświęcim','oswiecim','auschwitz'],['格但斯克','gdańsk','gdansk'],
    ['弗罗茨瓦夫','弗罗兹瓦夫','wrocław','wroclaw'],['扎科帕内','扎科帕涅','zakopane'],
  ]],
  ['匈牙利',['hungary','magyarország'], [
    ['布达佩斯','布達佩斯','budapest'],['巴拉顿湖','lake balaton','balaton'],['埃格尔','埃格爾','eger'],
    ['佩奇','佩奇市','pécs','pecs'],['多瑙河湾','多瑙河弯','danube bend'],['圣安德烈','szentendre'],
    ['维谢格拉德','维塞格拉德','visegrád','visegrad'],['埃斯泰尔戈姆','埃斯泰尔戈穆','esztergom'],
  ]],
  ['美国',['usa','united states of america','united states'], [
    ['纽约','紐約','纽约市','new york','new york city','nyc'],['旧金山','舊金山','三藩市','san francisco'],
    ['洛杉矶','洛杉磯','los angeles'],['圣莫尼卡','santa monica'],
    ['大峡谷','大峡谷国家公园','科罗拉多大峡谷','grand canyon','grand canyon national park'],['拉斯维加斯','拉斯維加斯','las vegas'],
    ['黄石国家公园','黄石公园','yellowstone','yellowstone national park'],['芝加哥','chicago'],['新奥尔良','new orleans'],
    ['华盛顿特区','华盛顿dc','华盛顿哥伦比亚特区','washington dc'],['夏威夷','hawaii'],['欧胡岛','瓦胡岛','oahu'],
    ['茂宜岛','毛伊岛','maui'],['夏威夷岛','夏威夷大岛','hawaii island','big island'],
  ]],
  ['摩洛哥',['morocco','maroc'], [
    ['马拉喀什','马拉凯什','marrakech','marrakesh'],['菲斯','非斯','fes','fez'],['梅尔祖卡','梅尔祖加','merzouga'],
    ['舍夫沙万','沙夫沙万','chefchaouen'],
  ]],
  ['埃及',['egypt'], [
    ['开罗','開羅','cairo'],['吉萨','吉薩','giza'],['卢克索','路克索','luxor'],['阿布辛贝','阿布辛贝勒','abu simbel'],
  ]],
  ['南非',['south africa'], [
    ['开普敦','开普城','cape town'],['克鲁格国家公园','克鲁格公园','kruger national park'],['花园大道','花园之路','garden route'],
  ]],
  ['坦桑尼亚',['tanzania'], [
    ['塞伦盖蒂','塞伦盖蒂国家公园','serengeti','serengeti national park'],['恩戈罗恩戈罗','恩戈罗恩戈罗保护区','ngorongoro'],
    ['乞力马扎罗','乞力马扎罗山','乞力马扎罗国家公园','kilimanjaro','mount kilimanjaro'],['桑给巴尔','桑给巴尔岛','zanzibar'],
  ]],
  ['肯尼亚',['kenya'], [
    ['马赛马拉','马赛马拉国家保护区','马萨伊马拉','masai mara','maasai mara'],['内罗毕','nairobi'],
  ]],
  ['纳米比亚',['namibia'], [
    ['苏丝斯黎','索苏斯弗雷','苏丝斯雷','sossusvlei'],['埃托沙','埃托沙国家公园','etosha','etosha national park'],
    ['斯瓦科普蒙德','swakopmund'],['埃龙戈','erongo'],
  ]],
  ['墨西哥',['mexico','méxico'], [
    ['女人岛','isla mujeres'],['坎昆','cancún','cancun'],['尤卡坦','尤卡坦州','yucatan','yucatán'],['图卢姆','图伦','tulum'],
    ['墨西哥城','墨西哥市','mexico city','ciudad de méxico','cdmx'],['特奥蒂瓦坎','特奥蒂华坎','teotihuacan','teotihuacán'],
    ['瓜纳华托','瓜纳华托市','guanajuato'],
  ]],
  ['秘鲁',['peru','perú'], [
    ['马丘比丘','马秋比丘','machu picchu'],['库斯科','库斯柯','cusco','cuzco'],['利马','利馬','lima'],
    ['的的喀喀湖','的的卡卡湖','lake titicaca'],['普诺','puno'],
  ]],
  ['巴西',['brazil','brasil'], [
    ['里约热内卢','里约','里約熱內盧','rio de janeiro'],['伊瓜苏市','巴西伊瓜苏','巴西伊瓜苏市','foz do iguaçu','foz do iguacu'],
    ['萨尔瓦多市','巴伊亚萨尔瓦多','salvador da bahia'],
  ]],
  ['阿根廷',['argentina'], [
    ['布宜诺斯艾利斯','布宜诺斯艾利斯市','布宜諾斯艾利斯','buenos aires'],['巴塔哥尼亚','patagonia'],['埃尔卡拉法特','埃尔卡拉法蒂','el calafate'],
    ['伊瓜苏港','阿根廷伊瓜苏','puerto iguazú','puerto iguazu'],
  ]],
  ['哥伦比亚',['colombia'], [
    ['波哥大','bogotá','bogota'],['咖啡区','哥伦比亚咖啡区','zona cafetera'],['萨伦托','萨伦托镇','salento'],
  ]],
  ['智利',['chile'], [
    ['复活节岛','拉帕努伊','easter island','rapa nui'],
    ['阿塔卡马沙漠','阿塔卡马','圣佩德罗德阿塔卡马','atacama','atacama desert','san pedro de atacama'],
    ['百内国家公园','百内公园','百内','torres del paine','torres del paine national park'],
  ]],
  ['韩国',['south korea'],[['首尔','首爾','seoul']]],
  ['越南',['vietnam'],[['河内','河內','hanoi']]],
  ['柬埔寨',['cambodia'],[['暹粒','siem reap'],['金边','phnom penh']]],
  ['新加坡',['singapore'],[]],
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
    ['仓敷','倉敷','kurashiki'],['高松','takamatsu'],['屋久岛','屋久島','yakushima'],['宫津','宮津','miyazu'],['轮岛','輪島','wajima'],
    ['直岛','直島','naoshima'],['高野山','koyasan'],
    ['奥飞驒','奥飛騨','奥飞騨','okuhida'],['飞驒高山','飛騨高山','高山市','takayama'],
    ['下吕','下呂','gero'],['城崎','kinosaki'],['神锅高原','神鍋高原','kannabe'],
    ['加贺','加賀','kaga'],['白马','白馬','hakuba'],['草津','kusatsu'],['越后汤泽','越後湯沢','echigo yuzawa'],
    ['浅虫','浅虫温泉','淺蟲溫泉','asamushi','asamushi onsen'],
    ['八甲田山','八甲田','hakkoda','hakkōda','mt hakkoda','mount hakkoda'],
    ['八户','八戸','八戶','hachinohe'],['三泽','三沢','三澤','misawa'],
    ['奥入濑溪流','奥入濑','奥入瀬渓流','奥入瀬','奧入瀨溪流','奧入瀨','oirase stream','oirase gorge','oirase'],
    ['十和田湖','lake towada'],['弘前','hirosaki'],['岩木山','mt iwaki'],['大鳄','大鰐','大鱷','owani'],['黑石','黒石','kuroishi'],
    ['五所川原','goshogawara'],['金木','kanagi'],['五能线','五能線','五能线沿线','五能線沿線','gono line','gonō line'],
    ['鲹泽','鰺ヶ沢','鰺ケ沢','鯵ヶ沢','鯵ケ沢','ajigasawa'],['深浦','fukaura'],['白神山地','shirakami sanchi','shirakami-sanchi'],
    ['秋田市','akita city'],['男鹿','oga'],['能代','能带','能帶','noshiro'],['二井','二ツ井','futatsui'],
    ['三种町','三種町','mitane'],['八峰','八峰町','happo'],['北秋田','kitaakita'],
    ['大馆','大館','odate','ōdate'],['鹿角','kazuno'],['八幡平','hachimantai'],
    ['田泽湖','田沢湖','田澤湖','lake tazawa','tazawako'],['田泽湖高原','田沢湖高原','田澤湖高原','tazawako kogen'],
    ['水泽温泉','水沢温泉','水澤溫泉','mizusawa onsen'],['玉川温泉','玉川溫泉','tamagawa onsen'],
    ['乳头温泉乡','乳头温泉','乳頭温泉郷','乳頭温泉鄉','乳頭溫泉鄉','乳頭温泉','乳頭溫泉','nyuto onsen','nyuto onsenkyo','nyūtō onsen','nyūtō onsenkyō'],
    ['角馆','角館','角舘','kakunodate'],
  ]],
  ['泰国', ['thailand'], [
    ['佛统','nakhon pathom'],['曼谷','bangkok','กรุงเทพมหานคร','krung thep'],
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
    ['安塔利亚','antalya'],['贝尔加马','bergama'],['伊兹密尔','izmir'],['棉花堡','pamukkale'],['科尼亚','konya'],
    ['以弗所','埃菲索斯','ephesus'],['博德鲁姆','bodrum'],['布尔萨','bursa'],['费特希耶','fethiye'],
    ['加济安泰普','gaziantep'],['尚勒乌尔法','sanliurfa','şanlıurfa'],['特拉布宗','trabzon'],
  ]],
  ['英国', ['uk','united kingdom','great britain','britain'], [
    ['伦敦','london'],['爱丁堡','edinburgh'],['牛津','oxford'],['剑桥','cambridge'],['巴斯','bath'],
    ['约克','york'],['曼彻斯特','manchester'],['利物浦','liverpool'],['格拉斯哥','glasgow'],
    ['贝尔法斯特','belfast'],['卡迪夫','加的夫','cardiff'],['英国湖区','lake district'],['巨石阵','巨石阵周边','stonehenge'],
  ]],
  ['德国', ['germany','deutschland'], [
    ['吕贝克','呂貝克','lübeck','lubeck'],['柏林','berlin'],['慕尼黑','munich','münchen'],['汉堡','hamburg'],['法兰克福','frankfurt'],['科隆','cologne','köln'],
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
// One parent and one locality can be a single atlas scope. Keep the
// province table separate so foreign names cannot validate Chinese rows.
const localParents=new Map([...regionNames,
  ...'浅虫 八甲田山 八户 三泽 奥入濑溪流 弘前 岩木山 大鳄 黑石 五所川原 金木 鲹泽 深浦'.split(' ').map(name=>[name,'青森']),
  ...'秋田市 男鹿 能代 二井 三种町 八峰 北秋田 大馆 鹿角 八幡平 田泽湖 田泽湖高原 水泽温泉 玉川温泉 乳头温泉乡 角馆'.split(' ').map(name=>[name,'秋田']),
  ['锡耶纳','托斯卡纳'],['圣吉米尼亚诺','托斯卡纳'],['皮恩扎','托斯卡纳'],
  ['圣安德烈','多瑙河湾'],['维谢格拉德','多瑙河湾'],['埃斯泰尔戈姆','多瑙河湾'],
  ['欧胡岛','夏威夷'],['茂宜岛','夏威夷'],['夏威夷岛','夏威夷'],
  ['普诺','的的喀喀湖'],['埃尔卡拉法特','巴塔哥尼亚'],['萨伦托','咖啡区'],
]);
const names=atlasAreas.flatMap(([, ,areas])=>areas);
const aliases=names.flatMap(([name,...rest])=>[name,...rest].map(label=>[label,name]))
  .sort(([a],[b])=>b.length-a.length);
const themes=[
  ['camp',/(?:房车|帐篷|自驾)?(?:露营(?:地点|场地|地|区|点|基地)?|露營(?:地|點|區)?|营地|camping|campsites?)/giu],
  ['hotspot',/网红(?:打卡)?(?:地点|地|景点|景区|点)?|打卡(?:地点|地|点)|熱門打卡地|網紅打卡地/gu],
  ['nature',/自然(?:风景区|风光|风景|景观|景色|景点|景区|地点|地點|景區|景觀)/gu],
  ['scenic',/旅游景区|风景名胜区|景区|景區|风景区/gu],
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
  ['photo',/摄影|拍照|拍摄|拍片|photography/giu],['garden',/园林|花园|(?<!中山)公园|gardens?/giu],
];
// Only this fixed public vocabulary can be passed to the venue researcher.
const interests={camp:'露营地',hotspot:'网红打卡地',scenic:'景区',khmer:'高棉风格建筑',temple:'寺庙',heritage:'历史遗迹',modern:'现代建筑',
  architecture:'建筑',market:'夜市',food:'当地美食',museum:'博物馆',art:'艺术',sakura:'樱花',
  autumn:'红叶',snow:'雪景',onsen:'温泉',sea:'海滩',hiking:'徒步',night:'夜景',sunset:'日落',
  rail:'铁路摄影',photo:'摄影',garden:'园林',nature:'自然风光',lunar:'春节出游'};
const broad=new Map(atlasAreas.flatMap(([name,aliases])=>[name,...aliases].map(a=>[a,name])));
const atlasCities=new Set(atlasAreas.flatMap(([, ,areas])=>areas.map(([city])=>city)));
const atlasLabels=new Set(aliases.filter(([,city])=>atlasCities.has(city)).map(([name])=>name));
// A person's name, a street and a monument are not city mentions.
const word=label=>label==='中山'?'(?<![孙孫])中山(?!陵|路|街|大道|区|區|纪念|紀念|大学|大學|广场|廣場|公园|公園|[东西南北]路)':
  /^能[带帶]$/u.test(label)?'(?<![不可只才还谁怎我你])'+label+'(?=$|[市站县県，、。！？,!?·\\s]|的?(?:温泉|溫泉|住宿|酒店|旅[馆館]|景点|周边|附近|玩法|怎么玩|攻略|旅行|旅游|有什|推荐|好玩|泡汤))':
  label==='大館'?'(?<!香港)大館':label==='大馆'?'(?<!香港)大馆':
  districts.has(label)?label+'(?!市)':/[a-z]/.test(label)?'(?<![a-z])'+label+'(?![a-z])':label;
// A public place name can contain an interest, e.g. 黄石国家公园 or 花园大道.
// Keep its exact span for destination matching in both chat and discovery.
function stripInterest(line,name,pattern){
  const embedded=name==='garden'?/公园|花园|garden/u:name==='onsen'?/温泉|溫泉|onsen/u:null;
  if(!embedded||!embedded.test(line))return line.replace(pattern,' ');
  const spans=[...line.matchAll(placePattern)].filter(([s])=>embedded.test(s));
  if(!spans.length)return line.replace(pattern,' ');
  return line.replace(pattern,(s,...rest)=>{
    const at=rest.at(-2);
    return spans.some(m=>at>=m.index&&at+s.length<=m.index+m[0].length)?s:' ';
  });
}
const countries=[
  ...atlasAreas.map(([name,aliases,areas])=>[new RegExp([name,...aliases].map(word).join('|'),'iu'),areas.map(([city])=>city).join(' ')]),
];
const countryPattern=countries.map(([pattern])=>pattern.source).join('|');
const countryPrefix=new RegExp('^(?:'+countryPattern+')(?=.{2})','iu');
const clean=s=>s.normalize('NFKC').trim().toLowerCase().replace(/景點/g,'景点').replace(/臺/g,'台').replace(/風/g,'风').replace(/國/g,'国').replace(/東京都|东京都/gu,'东京').replace(/群馬/gu,'群马')
  .replace(/\bwashington,?\s+d\.?\s*c\b\.?/gu,'washington dc').replace(/华盛顿\s*d\.?\s*c\b\.?/gu,'华盛顿dc')
  .replace(/南非花园路线/gu,'南非花园大道')
  .replace(/\bjr\s*(?=只見線|只见线)/gu,'');
const canonical=label=>aliases.find(([alias])=>alias===label)?.[1]??label;

// Only a closed set of countries can be used as broad discovery scopes.
// Keep the public destination on the card, not a traveller's original wording.
export function catalogRegion(city,region){
  if(typeof region!=='string')return;
  if(!broad.has(city))return matchesCity(city,region)?city:undefined;
  const value=clean(region).replace(/東京都/gu,'東京');
  const parts=value.split('·');
  if(parts[0]==='中国'&&Object.hasOwn(provinces,parts[1])){
    if(city!=='中国'||parts.length>4||parts.length>=3&&regionNames.get(parts[2])!==parts[1])return;
    if(parts.length===4&&districts.get(parts[3])!==parts[2])return;
    return parts.slice(1).join('·');
  }
  const allowed=countries.find(([pattern])=>pattern.test(city))[1].split(' ');
  const hits=countries.filter(([pattern])=>pattern.test(value));
  if(hits.some(([pattern])=>!pattern.test(city)))return;
  // Greedy, non-overlapping names prevent 北海 from matching 北海道,
  // and 海南 from matching the prefecture 海南州 in Qinghai.
  const areas=[];
  for(const m of value.matchAll(placePattern)){
    const name=placeNames.get(m[0]);
    if(!name||areas.some(a=>a.city===name)||name==='大城'&&/大城市|大城区|大城县/.test(value))continue;
    if(!allowed.includes(name))return;
    areas.push({city:name,at:m.index});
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
// Only the listed Japanese administrative names can shed a prefectural
// suffix. Keep 市, addresses, unknown qualifiers and venue spellings intact.
const prefectures=atlasAreas.find(([name])=>name==='日本')[2].slice(0,47);
const prefectureNames=new Map(prefectures.flatMap(([city,...aliases])=>
  [city,...aliases].map(label=>[label,city])));
const prefecturePattern=new RegExp('('+[...prefectureNames.keys()].map(word).join('|')+')(县|縣|県|府|\\s+prefecture\\b)','gu');
const normalizeScope=value=>clean(value).replace(prefecturePattern,(whole,name,suffix)=>{
  const city=prefectureNames.get(name);
  if(suffix==='府')return /^(大阪|京都)$/.test(city)?city:whole;
  if(/^(北海道|东京|京都|大阪)$/.test(city)&&!suffix.includes('prefecture'))return whole;
  return city;
}).replace(wholeCountry,(phrase,name)=>broad.has(name)?name:phrase);
const separators=/[\s,、。.!?;·&+~…“”「」『』'’\-]+|以及|还有|和|与|(?<!埃)及|跟|或|并|再/gu;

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
      if(next&&localParents.get(next.city)===t.city&&!rest.slice(t.at,next.at).replace(/[·\s]/gu,''))return false;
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

// Only a complete sightseeing question supplies route order. Do not strip
// negatives, dates, people's names, quoted text or unknown waypoints. A
// return to an earlier stop affects the advice but needs no duplicate key.
export function routeQuery(value){
  if(typeof value!=='string'||value.length>110||/[\r\n]/.test(value))return;
  const line=normalizeScope(value).replace(/[?!.。]+$/u,'').trim();
  const match=/^(?:请问|帮我看看|想知道|推荐一下)?\s*(?:从|由)?(.+?)\s*[,、]?\s*(?:这条路|这条线|这一路|这条线路|一线|沿线|沿途|一路上|路上|途中)?\s*[,、]?\s*(?:(?:都有|有|都能|能|可以|都)?(?:哪些|什么|啥)(?:好玩(?:儿)?的(?:地方|景点)?|可玩(?:的)?|好去处|值得(?:一)?去的地方|景点|地方值得去)|(?:可以|能)?玩(?:什么|啥)|怎么玩|推荐(?:哪些|几个)?景点|景点推荐)(?:吗|呢)?$/u.exec(line);
  if(!match)return;
  const parts=match[1].split(/\s*(?:[-—–]+>?|→|⇒|至|到|途经|经过|经由|经|再去|再到|前往|返回|、)\s*/u);
  if(parts.length<2||parts.length>8)return;
  const cities=[];
  for(const part of parts){
    const label=atlasLabels.has(part)?part:part.replace(/[县縣県市府]$/u,'');
    if(!atlasLabels.has(label)||districts.has(label)&&part!==label)return;
    if(part.endsWith('市')&&prefectureNames.has(label))return;
    const city=canonical(label);
    if(cities.at(-1)!==city)cities.push(city);
  }
  if(cities.length>=2&&new Set(cities).size<=4)return cities;
}

// This describes the requested presentation. It never authorizes a read.
// The strict routeQuery above still owns direct, anonymous guest searches.
// Route feedback may refer to the last answer without asking for history.
// Strip it only for intent checks. The full message still reaches the Agent.
export const withoutRouteFeedback=value=>value.replace(/(?:(?:上次|上回|之前|原来|刚才|刚刚)(?:你(?:给的|推荐的|排的|设计的)?|的)?|你(?:的|给的|推荐的|排的|设计的))(?:这条|那条)?路线(?=不对|有误|不合理|错了|没(?:有)?形成环线)/u,'路线');

function requestText(value){
  const q=String(value||'').normalize('NFKC')
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|\x60[^\x60\n]*\x60|^[ \t]*>[^\n]*|https?:\/\/[^\s，。]+|[《「“‘"][^》」”’"\n]+[》」”’"]/gmu,' ')
    .trim();
  return withoutRouteFeedback(q);
}

// Asking how to tour an area is different from asking how to get
// from one stop to the next. Keep transfer-only questions in chat.
function sightseeingRoute(q){
  return /(?:游览|游玩|观光)(?:路线|线路)(?:应该|可以|一般|要)?(?:怎么走|怎样走|怎么安排|怎么排|怎么逛|如何走)(?:好|合适|比较好|呢|啊|呀)?[?。!]*$/u.test(q)&&
    !/换乘|转车|接驳|末班|公交|地铁|机场|车站|时刻|步行|导航|交通|从.{1,20}到/u.test(q);
}

export function alongRouteIdeas(value){
  if(typeof value!=='string'||value.length>2800)return false;
  const q=requestText(value);
  if(discussionOnly(q))return false;
  if(/(?:别|不(?:要|用|必|想|需要)?|无需|禁止|取消|只做翻译|仅记录|只记下)[^,。;!?\n]{0,8}(?:推荐|找景点|列景点)|(?:翻译|改写|润色).{0,12}(?:沿线|沿途|沿路)/u.test(q))return false;
  if(sightseeingRoute(q))return true;
  const path=/沿[途线線路]|顺路|一路上|(?:这条|环)(?:路?线|線)|途中|途经|on the way|along (?:the |this )?route/iu;
  const sights=/推荐|好玩|可玩|景[点點]|值得|去哪|看什么|玩什么|怎么玩|哪些地方|去处|停留|游览|打卡|吃喝|sights?|recommend|things to (?:do|see)|stops?/iu;
  return sights.test(q)&&(path.test(q)||/(?:[\p{L}]{2,14}\s*(?:→|⇒|[-—–]+>?)\s*){2}[\p{L}]{2,14}/u.test(q));
}

// "高山" by itself can describe the scenery. Only a waypoint in an
// explicitly Japanese circuit has the same meaning as 飞驒高山.
export function routeWaypoints(value){
  const line=normalizeScope(value);
  if(!line.includes('高山')||!alongRouteIdeas(value))return line;
  const cities=publicAreas(line);
  if(cities.length&&cities.every(a=>a.country==='日本'))
    return line.replace(/([-—–→⇒、>]\s*)高山(?=\s*[-—–→⇒、])/gu,'$1飞驒高山');
  return line;
}

export function publicQuery(value){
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
  if(quiet.test(q))return;
  const labels=[];
  for(const [name,pattern] of themes){
    const next=stripInterest(q,name,pattern);
    if(next!==q)labels.push(name);
    q=next;
  }
  const explicit=labels.length>0||/推荐|旅游|旅行|想去|计划去|打算去|景点|探索|怎么玩|好玩|只见线|只見線|tadami line|places to visit|things to do/u.test(q);
  if(!explicit&&!everyday)return;
  const cities=destinations(q);
  if(!cities?.length||cities.length>4||labels.length>3)return;
  if((listedOnly||!explicit)&&cities.some(city=>!atlasCities.has(city)&&!broad.has(city)))return;
  return {cities,labels,interest:labels.map(name=>interests[name]).join('、')};
}

export function matchesCity(city,region,reviewedName){
  if(typeof region!=='string'||city==='大城'&&/大城市|大城区|大城县/.test(region))return false;
  if(broad.has(city))return !!catalogRegion(city,region);
  const value=clean(region);
  if(value.startsWith('中国·')&&(regionNames.has(city)||Object.hasOwn(provinces,city))){
    if(!catalogRegion('中国',region))return false;
    const parts=value.split('·');
    if(parts.includes(city))return true;
    // Older reviewed venues retain the city-level identity of saved guide links.
    return parts.length===3&&districts.get(city)===parts[2]&&typeof reviewedName==='string'&&reviewedName.startsWith(city);
  }
  // An explicit country takes precedence over the same word inside
  // a foreign city name, e.g. 秘鲁·墨西哥城 cannot satisfy a Mexico City query.
  const first=value.split('·',1)[0];
  const country=countries.filter(([re])=>re.test(broad.has(first)?first:value));
  if(country.length&&names.some(([c])=>c===city)&&!country.some(([,list])=>list.split(' ').includes(city)))return false;
  const found=[...value.matchAll(placePattern)].map(m=>placeNames.get(m[0])).filter(Boolean);
  if(found.includes(canonical(clean(city))))return true;
  if(found.length&&atlasCities.has(city))return false;
  return value.replace(countryPrefix,'').startsWith(city);
}

// This is a read-only, closed-vocabulary lookup. An itinerary can name several
// cities, an origin, and a holiday without being safe to publish as a new card.
const geography=atlasAreas.flatMap(([name,other,areas])=>[
  ...[name,...other].map(alias=>[alias,name,name]),
  ...areas.flatMap(([city,...rest])=>[city,...rest].map(alias=>[alias,city,name])),
]).sort(([a],[b])=>b.length-a.length);
// These names are also usable as destinations outside the public atlas.
// They must not enlarge the discovery / contribution scopes above.
const extraDestinations=[
  ['中国','中国','china'],
  ['法国','法国','france'],
  ['阿联酋','阿联酋','uae','united arab emirates','阿拉伯联合酋长国'],
  ['韩国','韩国','south korea'],
  ['加拿大','加拿大','canada'],
  ['荷兰','荷兰','netherlands','the netherlands'],
  ['葡萄牙','葡萄牙','portugal'],
  ['奥地利','奥地利','austria'],
  ['澳大利亚','澳大利亚','australia','澳洲'],
  ['新西兰','新西兰','new zealand','紐西蘭'],
  ['印度尼西亚','印度尼西亚','indonesia','印尼'],
  ['柬埔寨','柬埔寨','cambodia'],
  ['越南','越南','vietnam'],
  ['中国','北京','beijing'],['中国','上海','shanghai'],['中国','杭州','hangzhou'],
  ['中国','香港','hong kong'],['中国','台北','taipei'],['韩国','首尔','首爾','seoul'],
  ['法国','巴黎','paris'],['阿联酋','迪拜','杜拜','dubai'],
  ['新加坡','新加坡','singapore'],['柬埔寨','暹粒','siem reap'],['柬埔寨','金边','phnom penh'],
  ['越南','河内','hanoi'],
  ['澳大利亚','悉尼','雪梨','sydney'],['澳大利亚','墨尔本','墨爾本','melbourne'],
  ['中国','重庆','重慶','chongqing'],['中国','深圳','shenzhen'],['中国','广州','廣州','guangzhou'],
  ['中国','成都','chengdu'],['中国','西安',"xi'an",'xi’an','xian'],['中国','苏州','蘇州','suzhou'],
  ['中国','武汉','武漢','wuhan'],['中国','厦门','廈門','xiamen'],['韩国','釜山','busan'],['韩国','济州','濟州','jeju city','jeju'],
  ['日本','富士河口湖','富士河口湖町','fujikawaguchiko'],['日本','涩谷','渋谷','澀谷','shibuya'],['日本','新宿','shinjuku'],
  ['奥地利','维也纳','維也納','vienna'],
  ['荷兰','阿姆斯特丹','amsterdam'],['葡萄牙','里斯本','lisbon'],
  ['美国','圣迭戈','聖地牙哥','san diego'],['加拿大','温哥华','溫哥華','vancouver'],
  ['新西兰','奥克兰','奧克蘭','auckland'],['印度尼西亚','巴厘岛','峇里島','bali'],
];
const pickerDestinations=[...geography,...extraDestinations.flatMap(([country,city,...aliases])=>
  [city,...aliases].map(alias=>[alias,city,country]))];
const municipalities=new Set(('青森 八户 三泽 弘前 黑石 五所川原 秋田 男鹿 能代 大馆 北秋田 鹿角 山形 福岛 水户 宇都宫 埼玉 千叶 横滨 新潟 富山 福井 长野 岐阜 静冈 名古屋 津 大津 京都 大阪 神户 奈良 和歌山 鸟取 冈山 广岛 山口 德岛 高松 高知 福冈 佐贺 长崎 熊本 大分 宫崎 鹿儿岛 札幌 小樽 函馆 旭川 富良野 登别 仙台 日光 镰仓 金泽 高山 飞驒高山 下吕 加贺 北京 上海 杭州 台北 重庆 深圳 广州 成都 西安 苏州 武汉 厦门 釜山 济州').split(' '));
// The picker accepts a whole public name, never a mention in private text.
// A photograph of a landmark in a city is not a coordinate for the city.
export function destinationArea(value){
  if(typeof value!=='string'||value.length>80||/[\r\n]/.test(value))return;
  const name=clean(value);
  const entry=pickerDestinations.find(([alias])=>alias===name)||
    pickerDestinations.find(([alias,city,country])=>city!==country&&(
      (municipalities.has(city)&&(name===alias+'市'||name===country+alias+'市')&&!alias.endsWith('市')&&/^\p{Script=Han}+$/u.test(alias))||
      name===country+alias||name===country+'·'+alias||name===alias+','+country||name===alias+', '+country));
  if(!entry){
    const [country,parent,city,...tail]=name.split('·');
    if(country==='中国'&&tail.length===1&&catalogRegion(country,name))return {city:tail[0],country};
    if(!tail.length&&city&&localParents.get(city)===parent&&catalogRegion(country,name)&&broad.has(country))
      return {city,country:broad.get(country)};
    return;
  }
  const [,city,country]=entry;
  return {city,country};
}
const placeNames=new Map(aliases);
const placePattern=new RegExp(geography.map(([alias])=>word(alias)).join('|'),'giu');
// Only a complete place label can use a country/province prefix as a
// shortcut. Dates, street names and personal qualifiers cannot be stripped.
export function atlasLabel(value){
  const line=normalizeScope(value).replace(/[.!?。]+$/u,'').trim();
  if(broad.has(line)||atlasLabels.has(line))return line;
  if(line.replace(placePattern,'').replace(/[·\s]/gu,''))return;
  const query=publicQuery(line+'旅行攻略');
  if(query?.cities.length===1&&!query.labels.length)return query.cities[0];
}

export function publicAreas(value){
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

export {themes,interests,normalizeScope,atlasLabels,countryPrefix,broad};

// Only canonical public filters can be turned into an anonymous search key.
const quiet=/秘境|小眾|小众|冷门|人少|清静|清幽|安静|秘[汤湯]|隐秘|宁静|幽静/u;
const preference=/小众|冷门|人少|清静|清幽|安静|隐秘|宁静|幽静/gu;
const textKey=s=>clean(s||'').replace(/\s+/gu,'')
  .replace(/hirayuonsen/gu,'平汤温泉').replace(/shinhotakaonsen/gu,'新穗高温泉');

// Full, reviewed public names only. These spellings still need an approved
// name digest and a unique result in the same region. Never trim a prefix
// out of prose, a street address or a longer venue name.
const stopAliases=new Map([
  ['白川乡合掌村','白川乡'],['白川郷荻町合掌造り集落','白川郷'],
  ['三町传统建筑群','高山三町老街'],['三町伝統的建造物群保存地区','三町'],
  ['二宁坂','二年坂'],
  ['京都岚山','岚山'],['京都嵐山','嵐山'],['琵琶湖山谷','琵琶湖谷'],
].map(([name,alias])=>[textKey(name),textKey(alias)]));
export function stopName(name){
  const key=textKey(name);
  return stopAliases.get(key)??key;
}

// Only for joining one named stop. A free-standing search for a city must
// never be widened to its parent. Keep conflicting municipalities apart.
function prefecturalStop(value){
  const line=clean(value).replace(/^日本·?/u,'');
  const label=line.split(/[县県縣府市·]/u,1)[0];
  const parent=prefectureNames.get(label);
  if(!parent||!publicAreas(value).every(p=>p.country==='日本'))return;
  const tail=line.slice(label.length);
  if(tail==='市')return {parent,area:parent};
  if(tail&&!/^(?:[县県縣府]·?|·)[\p{Script=Han}ヶ]{0,14}$/u.test(tail))return;
  const local=tail.replace(/^[县県縣府]?·?/u,'').replace(/[市村]$/u,'');
  // The atlas groups some stops by resort, whereas a recommendation
  // often uses the municipality. Keep distinct resorts distinct.
  if(parent==='兵库'){
    if(/^(丰冈|豊岡)$/u.test(local))return {parent,area:'丰冈'};
    if(/^(城崎町?|神[锅鍋]高原)$/u.test(local))
      return {parent,area:'丰冈',resort:local.replace(/町$/u,'').replace('鍋','锅')};
  }
  const area=local==='白川乡'?'白川':/^(飞驒高山|奥飞驒)$/u.test(local)?'高山':local;
  return {parent,area};
}
export function samePrefecturalStop(left,right){
  const a=prefecturalStop(left),b=prefecturalStop(right);
  if(!a||!b)return;
  return a.parent===b.parent&&(!a.area||!b.area||a.area===b.area)&&
    (!a.resort||!b.resort||a.resort===b.resort);
}

export function articleAlias(url){
  if(!/^(en|ja|zh|th)\.wikipedia\.org$/.test(url.host)||!url.pathname.startsWith('/wiki/'))return '';
  try{return decodeURIComponent(url.pathname.slice(6)).replace(/_/g,' ').trim()}catch{return ''}
}
// Only a complete, reviewed card label denotes one Japanese locality.
// Parsing itinerary prose or coalescing two requested areas uses the
// ordinary geography below, not this catalogue hierarchy.
const japaneseCardAreas=new Map(Object.entries({
  青森:'浅虫 八甲田山 八户 三泽 奥入濑溪流 十和田湖 弘前 黑石 五所川原',
  秋田:'秋田市 男鹿 能代 大馆 田泽湖 角馆 十和田湖',
  '青森·五能线':'鲹泽 深浦','青森·弘前':'岩木山 大鳄','青森·五所川原':'金木 五能线',
  '秋田·田泽湖':'乳头温泉乡 水泽温泉 玉川温泉 田泽湖高原 角馆',
  '秋田·能代':'五能线 二井','秋田·能代周边':'三种町','秋田·鹿角':'八幡平','秋田·大馆周边':'鹿角',
  '秋田·能代周边·八峰':'五能线','秋田·能代周边·藤里':'白神山地','秋田·角馆':'北秋田',
  北海道:'札幌 小樽 函馆 旭川 美瑛 富良野 二世谷 洞爷湖 登别 知床',
  宫城:'仙台 松岛',福岛:'只见线',栃木:'日光',群马:'草津',神奈川:'箱根 镰仓 横滨',
  新潟:'越后汤泽',石川:'加贺 金泽',山梨:'富士山',长野:'白马',岐阜:'奥飞驒 飞驒高山 下吕',
  爱知:'名古屋',兵库:'神户 城崎 神锅高原',鹿儿岛:'屋久岛',冲绳:'石垣岛',
}).flatMap(([parent,places])=>places.split(' ').map(place=>['日本·'+parent+'·'+place,place])));
for(const area of ['五能线','白神山地'])japaneseCardAreas.set('日本·青森·'+area+'·秋田',area);
japaneseCardAreas.set('日本·秋田·大馆·能代周边·北秋田','北秋田');
japaneseCardAreas.set('日本·秋田·田泽湖·角馆周边','田泽湖');

export function areaOf(text){
  if(!text||typeof text!=='string'||text.length>640)return '';
  const locality=japaneseCardAreas.get(text);
  if(locality)return locality;
  const areas=publicAreas(text);
  const countries=new Set(areas.map(a=>a.country));
  if(countries.size!==1)return '';
  const places=[...new Set(areas.filter(a=>a.country!==a.city).map(a=>a.city))];
  if(places.length===2&&localParents.get(places[1])===places[0])return places[1];
  return places.length===1?places[0]:areas[0].country;
}

// Only consume a fully understood request for places. In particular, a day,
// a price, a negative, a personal reference or an unknown qualifier is not
// evidence for a recommendation. The caller can still ask the original agent.
export function browseQuery(value,scope=''){
  if(!value||value.length>110)return;
  let q=normalizeScope(value);
  if(exclusions.test(q)||personalHistory.test(q)||/实时|最新|实时客流|营业|门票|开放|预定|照片|图片|攻略|小众文化|小众艺术家|[“”"'「」『』]/u.test(q))return;
  const secluded=quiet.test(q);
  q=q.replace(/(?:小众|小眾|冷门)?秘境|小[众眾](?=\s*$)/gu,'景点').replace(/秘[汤湯]/gu,'温泉').replace(preference,' ')
    .replace(/泡湯|溫泉|温泉乡|温泉地/gu,'温泉').replace(/拍车机位/gu,'火车机位')
    .replace(/滑雪场?|雪场/gu,'玩雪').replace(/查一?下|搜一?下|找一?下|帮我搜|^搜|^查|一点儿?|小镇里的|比较|几家|几座|一些|有点|有没有|去哪儿|哪里有|有什么|来点|一批|找些|一家|几处|看看有|来一些/gu,' ');
  const labels=[];
  if(/少走路|少走几步|少走点路|不想走太多路/u.test(q)){
    labels.push('shortwalk');
    q=q.replace(/少走路|少走几步|少走点路|不想走太多路/gu,' ');
  }
  for(const [name,pattern] of themes){
    const next=stripInterest(q,name,pattern);
    if(next!==q)labels.push(name);
    q=next;
  }
  if(!labels.length&&!(secluded&&/景点|地方|地点|去处/.test(q))||labels.length>3||labels.includes('lunar')&&labels.length===1)return;
  const remaining=q.replace(filler,'').replace(separators,'');
  const named=remaining?destinations(q):undefined;
  if(remaining&&(named?.length!==1||!broad.has(named[0])&&!atlasCities.has(named[0])))return;
  const city=named?.[0]||areaOf(scope);
  if(!city&&scope)return;
  return {city,labels:labels.filter(t=>t!=='lunar'),secluded,explicit:!!named};
}

// Topic generation and local filtering of reviewed nearby cards share a vocabulary.
const scenic=/山间|山谷|村落|村里|村内|山村|小村|村庄|温泉村|溪谷|山里|林间|河谷|分散|田野|山脚|小镇|小巷|静谧|僻静|偏远/u;
const nounHints={
  temple:/神社|寺庙|寺院|神庙|古寺|佛寺/,
  food:/餐厅|餐馆|小吃|美食|料理|食堂|咖啡|甜点|小摊/,
  museum:/博物馆|博物院/,art:/美术馆|画廊|艺术馆|艺术展|艺术中心/,
  garden:/园林|花园|庭园|公园|庭院/,hiking:/步道|徒步|登山/,
  snow:/积雪|雪岭|白雪|玩雪|雪景|冬雪|赏雪|雪山|雪地|滑雪|雪场|雪后|雪中/,
  shortwalk:/站前广场|车站旁|车站直连|站内|车站相接|站前的街景|车站紧邻/,
  rail:/铁路摄影|只见线|只见站|拍火车|行车机位|铁道摄影|桥上.{0,8}列车|列车.{0,8}构图/,photo:/摄影|取景|拍摄|机位|拍照/,
};
function fitsTheme(row,label,text){
  // A mention such as “禁止露营” or “离开景区” is not a designation.
  if(row.tags?.includes(label))return true;
  if(['camp','hotspot','scenic','nature'].includes(label))return false;
  if(label==='onsen')return row.kind==='温泉'&&!/瀑布|地狱|喷气口|长廊|观赏泉/.test(row.name+row.play);
  const re=nounHints[label]??themes.find(([name])=>name===label)?.[1];
  return !!re&&text.search(re)!==-1;
}

const themesToCheck=[...themes.map(([id])=>id).filter(t=>t!=='lunar'),'shortwalk'];
export function catalogTraits(row){
  const text=[row.kind,row.name,row.play,row.reason].join('·');
  return {labels:themesToCheck.filter(t=>fitsTheme(row,t,text)),
    secluded:row.tags?row.tags.includes('quiet'):scenic.test(text)};
}

// Shared geography only. The manual field and the Agent choose activities
// independently, and neither may mint a new destination key.
export function queryAreas(line){
  const areas=publicAreas(line);
  const cities=[...new Set(areas.filter(a=>a.city!==a.country||!areas.some(b=>b.country===a.country&&b.city!==a.city))
    .map(a=>a.city))].filter(city=>!areas.some(a=>localParents.get(a.city)===city));
  const exact=atlasLabel(line);
  if(exact)cities.splice(0,cities.length,canonical(broad.get(exact)??exact));
  return cities;
}

// These shortcuts are for the two independent search boxes only. The
// Agent menu continues to use its original, exact category vocabulary.
export function manualVenues(question,scope){
  const line=normalizeScope(question)
    .replace(/伴手[礼禮]店?|[纪紀]念品店?/gu,'礼品店')
    .replace(/咖啡(?![厅館馆店])/gu,'咖啡店').replace(/咖啡館/gu,'咖啡馆');
  const dishes=line.match(/拉面|寿司|乌冬面?|咖喱|咖哩|豆腐|大阪烧|玉子|沾面/gu);
  if(!dishes)return catalogVenues(line,scope);
  if(dishes.length!==1||/(?:和|与|及|、|还有|分别|[+])(?:拉面|寿司|乌冬|咖喱|咖哩|豆腐|大阪烧|玉子|沾面|餐厅|餐馆)/u.test(line))return {unsupported:true};
  const dish=dishes[0].replace('乌冬面','乌冬').replace('咖哩','咖喱');
  // Keep every qualifier except the dish and its restaurant suffix.
  // In particular 「东京站拉面」 must not become all ramen in Tokyo.
  const request=line.replace(new RegExp(dishes[0]+'(?:店|馆|餐厅|餐馆|料理)?','u'),'餐厅');
  const plan=catalogVenues(request,scope);
  return plan?.types?.length===1&&plan.types[0]==='dining'?{...plan,dish}:{unsupported:true};
}

// The independent search box has no Agent to resolve qualifiers. Recognise
// only a complete category request. Unknown text, intersections and missing
// providers must not turn "mall" into all sightseeing in the selected city.
export function catalogVenues(question,scope){
  const line=normalizeScope(question);
  const types=additionalPlaceTopics(line);
  if(/餐厅|餐馆/u.test(line))types.push('dining');
  if(!types.length)return;
  const cities=queryAreas(line);
  const city=cities.length?cities[0]:areaOf(scope);
  const japan=city&&city!=='日本'&&publicAreas(city).some(a=>a.country==='日本');
  // Existing non-Japanese park searches use the public garden filter.
  if(!japan&&types.length===1&&types[0]==='park')return;
  const rest=line.replace(placePattern,' ').replace(/\s+/gu,'')
    .replace(/(?:只|仅)(?:查询|搜索|使用|查|搜|用|在)?(?:本机(?:地图)?|openstreetmap|osm|云库)|(?:禁止|不要|不)联网|断网|离线(?:查|模式)?/giu,' ')
    .replace(/夜生活|酒吧|百货(?:商店|公司|店|商场)|购物中心|商场|礼品店|购物|逛街|游乐园|游乐场|主题乐园|主题公园|娱乐(?:项目|场所|活动)?|咖啡[厅馆店]|公园|餐厅|餐馆/gu,' ')
    .replace(/还?有哪些|有什么|哪里有|哪几家|有啥|请问|帮我|推荐|给我|找一?下|查一?下|看看|搜索|查询|当地|的|都|还有|以及|分别|我想|一些|几家|几个|找|查|搜|请/gu,'')
    .replace(separators,'');
  if(rest||!japan||cities.length>1||types.length>4||
    types.length>1&&(!/和|与|及|、|还有|分别|[+]/u.test(line)||types.includes('dining')))
    return {unsupported:true};
  return {city,types};
}

// The public index has activity tags, not a calendar of blossom dates.
// In the search box a season describes when to go. Keep a separately
// stated activity ("樱花季去京都赏樱") as a real filter.
const travelSeason=/(?:赏樱花?|樱花|櫻花|赏枫|红叶|紅葉|枫叶|楓葉|滑雪|玩雪|雪景)(?:时节|季节?|シーズン)|桜(?:の季節|シーズン)|\b(?:cherry blossoms?|autumn leaves|ski) season\b/giu;

// Only the explicit catalogue search accepts conversational filler around
// a known area. Do not relax the classifiers for chat or contribution.
export function catalogQuery(value,scope='',manual=false){
  const line=normalizeScope(value).replace(/^[^,。!?]{2,24}(?:往返|来回|进出)[,。]\s*/u,
    (leg,_,whole)=>publicAreas(whole.slice(leg.length)).length?'':leg);
  const cities=queryAreas(line);
  if(cities.length>4)return;
  const explicit=!!cities.length;

  // Resolve subjects separately so “京都还有没有更多小众寺院” keeps
  // both the explicit destination and the same filters as the map.
  const subject=line.replace(placePattern,' ').replace(travelSeason,' ').replace(/滑雪场?|雪场/gu,'玩雪')
    .replace(/不太热门|不那么热门|没那么热门|不太出名|人少一点|人比较少|更小众/gu,'小众')
    .replace(/好吃的餐厅|好吃的?|地道(?:的)?美食|餐厅|餐馆|当地美食/gu,'美食')
    .replace(/泡湯|溫泉|秘[汤湯]/gu,'温泉').replace(/庭院|庭园/gu,'园林');
  const secluded=quiet.test(subject)||quiet.test(line);
  const labels=[];
  let rest=subject;
  for(const [name,pattern] of themes){
    if(name==='lunar')continue;
    const next=stripInterest(rest,name,pattern);
    if(next!==rest)labels.push(name);
    rest=next;
  }
  if(labels.length>3)return;
  if(!explicit||manual){
    // A bare “当地还有什么？” can inherit a trip. Never substitute
    // the trip for an unknown destination such as “火星还有什么？”.
    // An explicit city must not swallow an unresolved subject in the search
    // box. Chat keeps its own intent and source checks.
    const remaining=manual?rest.replace(/(?:只|仅)(?:查询|搜索|使用|查|搜|用|在)?云库/gu,'')
      .replace(/知道|攻略|玩法|观光|都(?=有|还)|旁边|必(?=[去看玩逛])|只(?=想|看|找)|の|全域|多给我点|\battractions?\b/gu,'')
      .replace(/(^|\s)市(?=\s|的|附近|周边|有|还|[,.!?。]|$)/gu,'$1')
      .replace(/秘境/gu,word=>secluded?'':word)
      .replace(/日式(?=\s|的|$)/gu,word=>labels.includes('garden')?'':word):rest;
    const residual=remaining.replace(preference,'')
      .replace(/(?:我觉得|感觉)?(?:ai|你|之前|刚才)?推荐的?(?:地点|景点|地方)?(?:还?不够多?|太少了?|都看过了?)/giu,'')
      .replace(/(?:还)?(?:没有|没|已经|已)?(?:被)?推荐过的?|(?:你|之前|刚才|上次)?(?:推荐|提到)的|(?:这|那)(?:里|边|附近|一带)|当地|本地|附近|周边|周围|一带/gu,'')
      .replace(/还有没有|有没有|还有|其他|其它|别的|更多|再多|再来|再给|多一[点些]|能不能|有啥|啥|好玩的?|可玩|可去|能|还|再|多|搜搜|搜|查|逛|啊|有(?=什|哪|啥|的|好|更|吗|呢|[?。]|$)/gu,'')
      .replace(filler,'').replace(separators,'');
    if(manual&&residual)return {cities,labels,secluded,explicit,unsupported:true};
    if(explicit)return {cities,labels,secluded,explicit};
    if(residual||!labels.length&&!secluded&&!/当地|这里|这边|本地|附近|周边|周围|地方|玩|景点|去哪|去处|更多|别的|再多|推荐/.test(line))return;
    const city=areaOf(scope);
    if(!city)return;
    cities.push(city);
  }
  return {cities,labels,secluded,explicit};
}

// Remove only a trailing generic request. A neighbourhood, named theme,
// exclusion or any other user qualifier must continue to narrow the lookup.
export const requestedArea=value=>value.normalize('NFKC').trim()
  .replace(/[,。 ]+(?:请|帮我|给我)?推荐(?:一下|一些|几个)?(?:景点|地点|去处|好玩的地方)?[。!]?$/u,'');

// A destination and a duration establish context only. A submitted search
// box is a separate command. For dialogue, examine the author's words only,
// before the model can request a category page or attach generated picks.
// A promise to look later is not permission for a read now, even when
// the Agent appends a valid public place command or structured picks.
function recordOnly(q){
  if(/(?:只|仅)(?:想|要|需)?(?:帮我)?(?:记一?下|记录|记住|保存)|记下就好/u.test(q))return true;
  if(!/(?:记一?下|记住|做个记录|先收着|先记录)/u.test(q))return false;
  const now=q.replace(/(?:禁止|先不|暂不|不必|无需|不要|别|不用)(?:再|现在)?(?:推荐|找|查|搜|安排|规划|核实|看)/gu,'')
    .replace(/(?:下次|改天|以后|回头|晚点|等会儿?|过几天|稍后)(?:再|再来|再帮我|再去)?(?:找|查|搜|推荐|安排|规划|核实|看)/gu,'');
  return !/(?:顺便|现在|同时|也请|帮我|请|给我|直接|还要).{0,8}(?:找|查|搜|推荐|安排|规划|核实|看看)|推荐|有哪些|有什么|哪里有/u.test(now);
}
export function travelRecordOnly(value){
  return recordOnly(requestText(value));
}

export function travelDiscussionOnly(value,web=false){
  return discussionOnly(requestText(value),web);
}
function discussionOnly(q,web=false){
  if(recordOnly(q))return true;
  if(/(?:先不|暂不|不再|不必|无需|不用|不想|不需要|不要|别|禁止|不让你|不许|停止|取消|不)[^,。;!?\n]{0,10}(?:推荐|推[送荐]|另找|加景点|添景点|找地点|找景点|给.{0,4}(?:地点|景点))|只(?:想|要|需)?(?:记下|记录|讨论|聊聊|按原|用已有|排已选)|\b(?:without|no|don.t|do not)\s+(?:any\s+)?(?:suggest|recommend)/iu.test(q))return true;
  // Nearby, a district, a route, or a question mark alone are not requests
  // for places. Factual questions about a connection stay in the discussion.
  if(web)return false; // Preserve the separate, explicitly requested citation workflow.
  if(/(?:之前|刚才|上次|前面|已经|刚刚|曾经|你|他|她)推荐的|只(?:讲|问|查|说).{0,6}(?:交通|时间|接驳|换乘)/u.test(q)&&!/(?:请|帮我|再|继续|现在)推荐/u.test(q))return true;
  // A sightseeing walk can ask for stops. The Agent still has to choose
  // a route and return its public stops before any of them can be read.
  if(sightseeingRoute(q))return false;
  if(/(?:有啥|有什么|有哪些|哪里有|哪几家|能逛|可以逛)/u.test(q)&&additionalPlaceTopics(q).length)return false;
  if(/推荐|好去处|有哪些值得|哪里好玩|攻略|玩法|看点|游玩地|去哪[儿里]?玩|怎么[玩逛]|玩什么|玩啥|看什么|吃什么|住哪|哪里住|带我逛|想找|找(?:找|一|几|些|下|温泉|餐厅|酒店|景点)|换一批|再来[几一]|(?:去|逛|玩)哪[里儿]|(?:都|还)想看$|(?:帮我|给我|想|再|请|^)(?:看一?下|看看|介绍|找|搜|列出|查找)(?!.*(?:接驳|到站|时刻|时间|换乘|怎么走|怎么去))|(?:安排行程|行程建议|按天|逐日|游览顺序|如何安排|怎么排)|\b(?:suggest|recommend|find|show|things to do|places to)\b/iu.test(q))return false;
  if(/(?:有什么|有啥|有哪些|哪[儿里个些家]|哪里有|还有|有没有|有什么可|给我(?:几个|一些)|来几个|更多|哪些值得|哪.*适合|值得去|可以去).{0,15}(?:好玩|好吃|吃|去|玩|逛|看|地方|地点|值得|适合|景点|推荐|温泉|旅馆|小吃|酒店|餐厅|公园|庭园|徒步|商店|古街|路线|美食|风景)|(?:附近|周边|沿途).{0,6}(?:还有什么|有啥|去哪|值得一去)|(?:有什么|有哪些|有啥)[?。!]*$/u.test(q))return false;
  // A noun phrase such as “小众温泉” is a search. “想去…泡温泉”
  // is a preference, even when a catalogue happens to know the city.
  return !(/^(?!.*(?:我|喜欢|计划|打算|准备|想去|想看|想玩|想吃|想泡|出发|想要|过年|假期|往返|留[几一二两三四\d]|[天晚日]游))[^,。;!?\n]{1,32}(?:温泉|美食|餐厅|小吃|景点|旅馆|酒店|民宿|露营地|博物馆|咖啡店|神社|寺庙|庭园|徒步|夜市|雪景|赏花|赏樱|红叶|海滩|吃喝玩乐)[。!?]?$/u.test(q));
}

export function asksForPlaces(value){
  if(routeQuery(value))return true;
  const query=browseQuery(value);
  if(!query)return false;
  return query.secluded&&query.labels.includes('onsen')||
    query.explicit&&/想去|打算去|想看|想找|想泡|帮我找|推荐|请问|哪些|哪里有|有没有|^(?:请|帮我)?(?:找|搜|查|看看)/u.test(value);
}

export function freshPlace(row,now=Date.now()/1000){
  return Number.isSafeInteger(row.recorded)&&row.recorded>now-180*86400&&row.recorded<=now+300;
}
export {textKey};
