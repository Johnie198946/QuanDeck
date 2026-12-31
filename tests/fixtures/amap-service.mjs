// Synthetic public POIs and example routing service. Never use a live key.
const points=[
  ['BEXAMPLE01','Bay Plaza购物中心','购物服务;商场;购物中心','116.34,39.85'],
  ['BEXAMPLE02','北岸自然保护区','风景名胜;公园广场;自然保护区','116.35,39.85'],
  ['BEXAMPLE03','滨海乐园','风景名胜;景点','116.36,39.85'],
  ['BEXAMPLE04','Sand Bakery(海湾店)','餐饮服务;糕饼店','116.37,39.85'],
  ['BV99900001','湾前(地铁站)','交通设施服务;地铁站','116.38,39.85'],
  ['BEXAMPLE06','海湾机场T2航站楼','交通设施服务;机场;航站楼','116.42,39.92']
];
export const pois=points.map(([id,name,type,location],i)=>({id,name,type,location,
  address:'海湾路'+(i+1)+'号',cityname:'海湾市',business:{opentime_today:'08:00-19:00',rating:'4.2',
    ...i===3&&{cost:'28',tag:'可颂、全麦面包'}},
  photos:[{url:'http://store.is.autonavi.com/showpic/'+id+'.jpg',title:name},
    {url:'https://store.is.autonavi.com/showpic/'+id+'b.jpg',title:'访客实拍'}]}));
const base='https://www.amap.com/ssr/';
export const shares=pois.map(({name,id},i)=>base+'place/'+(i===5?'BEXAMPLE00/poi_detail?source=sub_poi_navi&name='+encodeURIComponent('海湾机场')+'&id='+id:
  id+'?source='+(i?'map':'main')+'&'+new URLSearchParams({name})));
const route=base+'dir?'+new URLSearchParams({dname:pois[5].name,dlat:'39.920000',dlon:'116.420000',did:pois[5].id,
  fname:'我的位置',flat:'39.870000012345',flon:'116.390000012345'});
shares.push(route+'&type=0&policy=1',route+'&type=1&policy=0&dateTime=now');
export const pasteShares=links=>links.map(url=>'['+url+']('+url.replaceAll('&','\\&')+')').join('\u00a0和');

const roads=['海湾路','林荫大道'];
const paths=roads.map((road,i)=>({
  distance:String(9000+i*2000),strategy:i?'大路优先':'躲避拥堵',cost:{duration:String(950+i*60),tolls:String(8-i*8)},
  steps:[{instruction:'沿'+road+'直行',road_name:road,polyline:'116.39,39.87;116.4,'+(i?'39.87':'39.898')},
    {instruction:'右转进入机场路',road_name:'机场路',polyline:'116.4,'+(i?'39.87':'39.898')+';116.402,39.9;116.42,39.92'}]
}));
const start={location:'116.39,39.873',name:'湾前站'},end={location:'116.419,39.919',name:'机场站'};
const transits=[0,1].map(i=>({distance:'8100',cost:{duration:String(1800+i*180)},segments:[
  {walking:{distance:'300',duration:'240',steps:[{polyline:'116.39,39.87;116.39,39.873'}]}},
  {cost:{transit_fee:String(6+i)},bus:{buslines:[
    {name:i?'58路(滨海--机场)':'地铁2号线(海岸--机场)',type:i?'公交线路':'地铁线路',buslinecolor:i?'E06322':'00876E',
      departure_stop:start,arrival_stop:end,via_stops:[{name:'中央广场',location:'116.40,39.90'}],station_start_time:'0605',station_end_time:'2250',
      polyline:'116.39,39.873;116.39,39.886;116.4,39.90;116.419,39.919',distance:'7600',duration:'1200'}]}},
  {cost:{transit_fee:String(6+i)},walking:{distance:'200',duration:'180',polyline:'116.419,39.919;116.42,39.92'}}
]}));
export async function service(url){
  if(url.hostname!=='restapi.amap.com'||url.searchParams.get('key')!=='example-only')throw Error('Unexpected destination');
  const reply=body=>Response.json({status:'1',...body});
  switch(url.pathname){
    case '/v5/place/detail':return reply({pois:pois.filter(x=>x.id===url.searchParams.get('id'))});
    case '/v5/place/around':return reply({pois:[pois[5],pois[3],pois[3],pois[1]]});
    case '/v3/geocode/regeo':return reply({regeocode:{addressComponent:{citycode:'010',adcode:'110101'}}});
    case '/v5/direction/driving':return reply({route:{paths}});
    case '/v5/direction/transit/integrated':return reply({route:{transits,cost:{taxi_fee:'52'}}});
    default:throw Error('Unexpected operation');
  }
}
