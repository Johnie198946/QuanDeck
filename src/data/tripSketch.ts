// Small original prints. Input can choose a motif and palette, never a path,
// a colour or markup. The same layers render in the UI and on printed paper.
import {sketchTools} from './sketchTools';
import {cafeSketch} from './cafeSketch';
import {innSketch} from './innSketch';
import {venueSketch} from './venueSketch';
import {souvenirSketch} from './souvenirSketch';

export function sketchKind(kind:string,name:string){
  const label=kind+' '+name;
  if(/露营|营地|野营|campground|campsite/i.test(label))return 'camp';
  if(/^(?:酒吧|酒馆|啤酒花园|夜生活|居酒屋|bar|pub)$/i.test(kind))return 'bar';
  if(/^(?:礼品店|纪念品店|伴手礼|gift|souvenir)$/i.test(kind))return 'gift';
  if(/^(?:购物中心|商场|百货商店|购物|市场|市集|mall|market)$/i.test(kind))return 'market';
  if(/^(?:游乐园|主题乐园|游乐场|水上乐园|theme park)$/i.test(kind))return 'ticket';
  if(/温泉|足汤|足湯|浴场|風呂|onsen/i.test(label))return 'spring';
  if(/咖啡|喫茶|珈琲|カフェ|café|coffee|cafe/i.test(label))return 'cafe';
  if(/^(?:餐厅|餐馆|美食|餐饮|小吃|restaurant|food)$/i.test(kind))return 'dining';
  if(/^(?:旅馆|旅店|酒店|民宿|住宿|旅社|旅館|hotel|inn)$/i.test(kind))return 'inn';
  if(/犬舍|秋田犬|犬体验/.test(label))return 'dog';
  if(/古镇|老街|古城|旧城|街区|商店街|横丁/.test(label))return 'street';
  if(/步道|徒步|山地|湖畔|公园|自然|湿地|海滨|骑行|瀑布|峡谷|山峰|白滨|林场|展望台|trail/i.test(label))return 'trail';
}
type Scene=NonNullable<ReturnType<typeof sketchKind>>|'travel';

export function travelSketch(scene:Scene,name:string,source?:string){
  const seed=Array.from(name).reduce((n,c)=>(n*31+c.codePointAt(0)!)>>>0,0);
  // Only an exact public map ID may vary artwork between same-name branches.
  const id=source?.match(/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/([1-9]\d{0,14})$/)?.[1];
  const branch=id?(seed^Number(id))>>>0:seed;
  // Spread nearby map IDs across ink palettes, including same-name shops.
  const variant=scene==='gift'?Math.imul(branch,0x9e3779b1)>>>0:branch;
  const tools=sketchTools(variant);
  const {layers,sky,haze,mid,pine,ink,sun,paper,paint,oval,tree}=tools;
  const drawing={layers,mirror:!!(variant&8)};
  if(scene==='gift'){
    souvenirSketch(tools,variant);
    return drawing;
  }
  if(scene==='bar'||scene==='market'||scene==='dining'||scene==='ticket'){
    venueSketch(tools,scene,variant);
    return drawing;
  }
  if(scene==='cafe'){
    cafeSketch(tools,variant);
    return drawing;
  }
  const camp=scene==='camp';
  const orchard=camp&&/果|柚|橘|茶园|农场/.test(name);
  const vineyard=camp&&/酒庄|葡萄/.test(name);
  const grove=camp&&/林|森|树/.test(name);
  const lake=camp&&/渔|海|港|湖|江|河|湾/.test(name);
  const van=camp&&/房车|caravan|camper/i.test(name);
  const flat=camp||scene==='street'||/湿地|森林公园|海湾|咖啡/.test(name);
  const evening=seed%2===1;
  paint(sky,'M0 0H320V210H0Z');
  oval(evening?'#ffb677':paper,evening?213:100,66,evening?36:28);
  layers.push({ink:paper,motion:'cloud',d:'M-12 59h118q-6-9-20-7-10-15-26-6-15-16-28 3-23-3-44 10Zm192-6h119q-11-8-24-6-11-16-26-8-21-14-34 5-15-3-35 9Z'});
  if(flat){
    paint(haze,'M0 100Q38 71 78 89T172 91Q216 64 271 82T320 78V137H0Z');
    paint(mid,'M0 80q38-8 57 15 40-4 64 14 38 12 94-10 45-20 105-3v35H0Z');
  }else{
    paint(haze,'M0 108 48 78l23 9 55-45 29 18 14 15 32-15 56 38 35-22 28 18v67H0Z');
    paint(paper,'m92 70 34-28 29 18 14 15-31-17 5 11-18-13-17 16 5-13Z');
    paint(mid,'m0 77 43 17 16-3 50 17 20-4 31 7 72-30 23 8 65-28v68H0Z');
  }
  if(scene!=='inn'&&scene!=='spring')paint(ink,'M158 47q7-1 11 5 2-8 10-9m3 17q5-1 8 4 2-6 8-6m-64-1q4 0 6 3 1-5 6-6',1.8);
  paint(pine,'M0 102q44-16 94 8t105 0q32-12 63-7t58-15v46H0Z');
  paint(sky,'M0 122H320V210H0Z');
  paint(haze,'M0 122H320l-70 9-39 2-21 4-67-5-24 4-47-7-52 2Z');
  paint(paper,'M17 134h40m-27 4h65m-25 6h30m81-16h67m-50 6h55m-41 6h30m-64 6h49M131 151h28',2);
  paint(mid,'M0 128q52 29 138 25t182-20v79H0Z');
  paint(pine,'M0 135q48 35 141 32t179-24v69H0Z');
  if(scene!=='street'&&!orchard&&!vineyard){
    [16,43,61,273,296].forEach((x,i)=>tree(x,148+i%2*5,(grove?70:34)+[52,32,6,18,65][i],pine));
  }
  function tent(){
    paint(sun,'m72 170 69-87 58 12 51 76-99 8Z');
    paint(paper,'m72 170 69-87 36 93-26 3Z');
    paint(ink,'m97 172 44-82 12 89Z');
    paint(haze,'m141 90-10 88-26-4Z');
    paint(ink,'m53 177 90-98m-6 0 41 100m21-84 68 81M75 168l76 10 98-8',2);
  }
  if(camp){
    oval(ink,158,175,108,9);
    if(orchard||vineyard){
      tent();
      paint(ink,'M0 0h43l6 84 42-49 7 5-48 67-5 103H0ZM320 0h-37l-8 119-45-69-8 7 52 91-4 62h50Z');
      for(const x of [17,48,87,254,289,313]){
        const y=18+(x%5)*7;
        oval(pine,x,y,47,40);
        oval(ink,x-15,y-23,38,37);
        if(vineyard){
          paint(ink,'M'+x+' '+y+'v18',2);
          for(const [dx,dy] of [[-7,20],[7,20],[0,29],[0,15],[0,38]])oval(dy===29||dy===38?'#b682aa':'#e7aeb2',x+dx,y+dy,6);
          oval(paper,x-3,y+13,2);
        }else{
          oval('#ffb13a',x,y+20,11);
          oval(paper,x+4,y+16,3);
          paint(mid,'M'+x+' '+(y+11)+'q-2-14-18-13 1 11 18 13Z');
        }
      }
      if(vineyard){
        paint(ink,'M0 5q100 78 164 32T320 4V0H0Z');
        paint(mid,'m82 26 9 18 22-1-17 13-21-13Z');
      }
    }else if(grove){
      tree(67,180,166,ink);tree(248,176,137,ink);
      paint(ink,'M66 81q74 99 183 10',2);
      paint(paper,'M71 87q93 71 175 7-92 146-175-7Z');
      paint(sun,'M71 87q93 89 175 7-97 119-175-7Z');
      paint(ink,'M82 94q82-70 159 3',1.5);
      for(let i=-3;i<=3;i++)oval(paper,160+i*18,66+i*i*2,3);
    }else if(lake){
      paint(paper,'M99 141h131l-28 21h-81Z');
      paint(sun,'M97 141h137l-10 8H108Z');
      paint(ink,'M167 146V61',3);
      paint(paper,'m160 68-51 66h51Z');
      paint(sun,'m173 80 34 53h-34Z');
      paint(sky,'M0 160H320v8H0Z');
      paint(haze,'M91 165h110m-68 5h56m17-4h17',3);
      paint(ink,'M0 174h145l42 36H0ZM84 140h8v53h-8Zm-44-8h9v61h-9Zm89 28h8v38h-8Z');
      paint(mid,'M12 179h129m-128 9h141m-124 9h135',2);
    }else if(van||seed%7===5){
      paint(paper,'M98 171v-46q1-32 30-32h59q36 0 36 36v42Z');
      paint(sun,'M98 142h125v29H98Z');
      paint(ink,'M154 171v-50a8 8 0 0 1 8-8h9a8 8 0 0 1 8 8v50Zm-42-58h33v21h-33Zm75 0h25v21h-25Z');
      paint(haze,'M116 117h11v13h-11Zm16 0h9v13h-9Zm59 0h17v13h-17Z');
      paint(paper,'M98 149h56m26 0h43m-62-3h5',3);
      for(const x of [129,201]){oval(ink,x,171,12);oval(haze,x,171,5)}
    }else if(seed%7===6){
      paint(ink,'M86 115h140v57H86Z');
      paint(sun,'M90 113h136v19H90Z');
      paint(paper,'M74 117q68-11 84-54 14 43 86 54Z');
      paint(haze,'M110 117q44-13 48-54 0 41 46 54Z');
      paint(sun,'M158 65V49l26 7-26 3Z');
      paint(haze,'M100 148h24v16h-24Zm89 0h25v16h-25Z');
      paint(paper,'M143 172v-22a14 14 0 1 1 28 0v22Z');
      paint(ink,'M76 117H244M77 117l-20 58m186-58 15 58',2);
    }else{
      tent();
      paint(ink,'m48 62 13 110M274 49l-9 119',3);
      paint(paper,'M46 61q106 69 230-12',1.5);
      for(let i=0;i<11;i++)oval(paper,57+i*20,Math.round(96-((i-5)**2)*1.2-i*.7),2.6);
    }
  }else if(scene==='spring'||scene==='inn'){
    innSketch(tools,scene==='spring',variant);
  }else if(scene==='dog'){
    paint(sun,'M75 210q9-56 85-70 73 11 87 70Z');
    paint(paper,'M108 210q18-54 51-60 38 7 53 60Z');
    paint(ink,'M100 157q62 15 120-3l-15 19-46 27-45-27Z');
    paint(haze,'M131 176l28 15 29-15',2);
    paint(sun,'M106 100q-4-37 5-52 22 9 35 25 13-4 29 1 14-21 35-25 7 20 4 54 25 52-12 65-47 17-90-4-30-20-6-64Z');
    paint(ink,'M115 93q-2-18 0-31l20 15Zm70-15q12-13 19-15l1 32Z');
    paint(paper,'M97 122q9-10 34 10 8-18 28-15 21-1 30 14 24-20 34-11 8 32-24 47-39 17-84-2-27-15-18-43Z');
    oval(ink,132,110,5,6);oval(ink,188,110,5,6);oval(ink,160,127,10,6);
    paint(ink,'M160 131v9q-11 11-22 0m22 0q14 10 22 0',2.5);
    paint(sun,'M147 147q11 23 25 0Z');
    paint(paper,'M124 95l6-3m58 0 7 3',4);
  }else if(scene==='street'){
    paint(paper,'M0 130h320l-35 80H35Z');
    paint(haze,'M47 210l116-80 98 80Z');
    for(const x of [-22,46,114,182,250]){
      const y=x===114?98:67;
      paint(paper,'M'+x+' '+y+'h72v67h-72Z');
      paint(pine,'M'+(x-10)+' '+y+'q21 1 38-22h12q21 24 42 22l-7 8H'+x+'Z');
      paint(ink,'M'+x+' '+(y+20)+'h70v7h-70Zm5 8h9v39h-9Z');
      for(const j of [23,34,45])paint(ink,'M'+(x+j)+' '+(y+37)+'v23',7);
      oval(sun,x+63,y+38,7,11);
    }
    paint(ink,'M-10 92Q137 263 336 77V210H0Z');
    paint(paper,'M102 210l54-22h18l55 22Z');
  }else if(scene==='travel'){
    oval(ink,160,120,60);oval(paper,160,120,54);
    for(let i=0;i<16;i++){
      const a=Math.PI*i/8;oval(i%4?mid:ink,160+Math.round(Math.cos(a)*45),120+Math.round(Math.sin(a)*45),i%4?1.5:2.5);
    }
    paint(sun,'M150 111 192 83l-22 46Z');paint(ink,'M150 111l20 18-42 28Z');
    oval(ink,160,120,7);oval(paper,160,120,3);
  }else{
    paint(paper,'M62 210q165-22 92-41t39-32q-69 15-16 25t-10 48Z');
    if(flat){
      paint(ink,'M80 128v48m-18-45h41l11 8-11 8H62Z');
      paint(paper,'M77 139h23m-4-4 4 4-4 4',2);
    }
  }
  paint(ink,'M0 151q32 3 74 37t70 22H0Zm320 6q-41 34-139 53h139Z');
  if(!orchard&&!vineyard&&scene!=='street'){
    tree(9,199,grove?210:124,ink);tree(315,199,grove?174:101,ink);
  }
  paint(mid,'m44 199-10-21m14 19 3-12m29 17 4-10m172 11-4-8m19 6 8-16m4 8 8-9',2);
  return drawing;
}

export function printSketch(kind:string,name:string,source?:string){
  const {layers,mirror}=travelSketch(sketchKind(kind,name)??'travel',name,source);
  const shapes=layers.map(({d,ink,line})=>'<path d="'+d+'" '+
    (line?'fill="none" stroke="'+ink+'" stroke-width="'+line+'" stroke-linecap="round" stroke-linejoin="round"':'fill="'+ink+'"')+'/>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 210" role="img" aria-label="旅行示意图"><g'+
    (mirror?' transform="translate(320 0) scale(-1 1)"':'')+'>'+shapes+'</g></svg>';
}
