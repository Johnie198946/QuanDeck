export const airportNames: Record<string,string> = {
  SZX:'深圳', HKG:'香港', ICN:'首尔仁川', GMP:'首尔金浦', DXB:'迪拜', DWC:'迪拜阿勒马克图姆', AUH:'阿布扎比', DOH:'多哈', MCT:'马斯喀特', BKK:'曼谷', DMK:'曼谷廊曼',
  NRT:'东京成田', HND:'东京羽田', KIX:'大阪关西', ITM:'大阪伊丹', PEK:'北京首都', PKX:'北京大兴', PVG:'上海浦东', SHA:'上海虹桥', SIN:'新加坡', LHR:'伦敦希思罗', JFK:'纽约肯尼迪', CDG:'巴黎戴高乐', IST:'伊斯坦布尔', ZRH:'苏黎世', HKT:'普吉',
};

export type AirportGroup={city:string;region:string;aliases:string;airports:[string,string,string][]};
export function flightCity(airport:string){
  return airportGroups.find(group=>group.airports.some(([code])=>code===airport))?.city??airportNames[airport]??airport;
}
export const airportGroups:AirportGroup[]=[
  {city:'迪拜',region:'阿联酋',aliases:'Dubai UAE United Arab Emirates',airports:[['DXB','迪拜国际机场','Dubai International'],['DWC','阿勒马克图姆国际机场','Al Maktoum Dubai World Central'],['SHJ','沙迦国际机场','Sharjah International']]},
  {city:'香港',region:'中国',aliases:'China Hong Kong Hongkong',airports:[['HKG','香港国际机场','Hong Kong International Chek Lap Kok']]},
  {city:'东京',region:'日本',aliases:'Japan Tokyo',airports:[['HND','羽田机场','Haneda'],['NRT','成田国际机场','Narita']]},
  {city:'大阪',region:'日本',aliases:'Japan Osaka Kyoto 京都',airports:[['KIX','关西国际机场','Kansai'],['ITM','大阪伊丹机场','Itami']]},
  {city:'首尔',region:'韩国',aliases:'South Korea Seoul',airports:[['ICN','仁川国际机场','Incheon'],['GMP','金浦国际机场','Gimpo']]},
  {city:'上海',region:'中国',aliases:'China Shanghai',airports:[['PVG','浦东国际机场','Pudong'],['SHA','虹桥国际机场','Hongqiao']]},
  {city:'北京',region:'中国',aliases:'China Beijing Peking',airports:[['PEK','首都国际机场','Capital'],['PKX','大兴国际机场','Daxing']]},
  {city:'深圳',region:'中国',aliases:'China Shenzhen',airports:[['SZX','宝安国际机场','Bao An']]},
  {city:'广州',region:'中国',aliases:'China Guangzhou Canton',airports:[['CAN','白云国际机场','Baiyun']]},
  {city:'成都',region:'中国',aliases:'China Chengdu',airports:[['CTU','双流国际机场','Shuangliu'],['TFU','天府国际机场','Tianfu']]},
  {city:'重庆',region:'中国',aliases:'China Chongqing',airports:[['CKG','江北国际机场','Jiangbei']]},
  {city:'杭州',region:'中国',aliases:'China Hangzhou',airports:[['HGH','萧山国际机场','Xiaoshan']]},
  {city:'南京',region:'中国',aliases:'China Nanjing',airports:[['NKG','禄口国际机场','Lukou']]},
  {city:'武汉',region:'中国',aliases:'China Wuhan',airports:[['WUH','天河国际机场','Tianhe']]},
  {city:'厦门',region:'中国',aliases:'China Xiamen',airports:[['XMN','高崎国际机场','Gaoqi']]},
  {city:'昆明',region:'中国',aliases:'China Kunming',airports:[['KMG','长水国际机场','Changshui']]},
  {city:'西安',region:'中国',aliases:"China Xi'an Xian",airports:[['XIY','咸阳国际机场','Xianyang']]},
  {city:'天津',region:'中国',aliases:'China Tianjin',airports:[['TSN','滨海国际机场','Binhai']]},
  {city:'新加坡',region:'新加坡',aliases:'Singapore',airports:[['SIN','樟宜机场','Changi']]},
  {city:'阿布扎比',region:'阿联酋',aliases:'Abu Dhabi UAE United Arab Emirates',airports:[['AUH','扎耶德国际机场','Zayed International']]},
  {city:'多哈',region:'卡塔尔',aliases:'Qatar Doha',airports:[['DOH','哈马德国际机场','Hamad']]},
  {city:'马斯喀特',region:'阿曼',aliases:'Oman Muscat',airports:[['MCT','马斯喀特国际机场','Muscat International']]},
  {city:'曼谷',region:'泰国',aliases:'Thailand Bangkok',airports:[['BKK','素万那普国际机场','Suvarnabhumi'],['DMK','廊曼国际机场','Don Mueang']]},
  {city:'清迈',region:'泰国',aliases:'Thailand Chiang Mai',airports:[['CNX','清迈国际机场','Chiang Mai']]},
  {city:'普吉',region:'泰国',aliases:'Thailand Phuket',airports:[['HKT','普吉国际机场','Phuket International']]},
  {city:'伦敦',region:'英国',aliases:'London UK United Kingdom',airports:[['LHR','希思罗机场','Heathrow'],['LGW','盖特威克机场','Gatwick'],['STN','斯坦斯特德机场','Stansted'],['LTN','卢顿机场','Luton'],['LCY','伦敦城市机场','London City']]},
  {city:'巴黎',region:'法国',aliases:'Paris France',airports:[['CDG','戴高乐机场','Charles de Gaulle'],['ORY','奥利机场','Orly']]},
  {city:'纽约',region:'美国',aliases:'New York US USA United States',airports:[['JFK','肯尼迪国际机场','John F. Kennedy'],['LGA','拉瓜迪亚机场','LaGuardia'],['EWR','纽瓦克自由国际机场','Newark Liberty']]},
  {city:'伊斯坦布尔',region:'土耳其',aliases:'Istanbul Turkey Türkiye',airports:[['IST','伊斯坦布尔机场','Istanbul'],['SAW','萨比哈格克琴国际机场','Sabiha Gokcen']]},
  {city:'苏黎世',region:'瑞士',aliases:'Zurich Switzerland',airports:[['ZRH','苏黎世机场','Zurich']]},
];
