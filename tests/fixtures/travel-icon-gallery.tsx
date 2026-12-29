import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {CollectionGlyph,FormatGlyph} from '../../ui/workbench/collectionPresentation';
import {itineraryNode} from '../../ui/workbench/ReadingItineraryInline';
import {travelIcons,modeIcon,type TransportMode} from '../../src/data/maps/transportShapes';
import {type PlaceSymbol} from '../../src/data/maps/placeSymbol';
import {mapCardImage} from '../../ui/workbench/map/copyMapCard';
import {mapCardForRoute,travelCardClip} from '../../src/data/maps/travelCardClip';

const places:Record<PlaceSymbol,string>={
  'map-pin':'地点',flag:'国家',landmark:'地标',temple:'寺庙',shrine:'神社',park:'公园',onsen:'温泉',
  mountain:'山地',coast:'海岸',camera:'观景台',star:'体验','fork-knife':'餐厅',coffee:'咖啡',bar:'酒吧',
  bed:'住宿','shopping-bag':'购物',airplane:'机场',train:'车站',bus:'公交站',ferry:'码头',
};
const modes:Record<TransportMode,string>={
  rail:'铁路',bus:'公交',walking:'步行',cycling:'骑行',motorcycle:'摩托车',
  driving:'驾车',taxi:'出租车',ferry:'轮渡',flight:'航班',transit:'公共交通',
};

export async function compareArtwork(){
  const root=document.createElement('div');
  document.body.append(root);
  root.style.cssText='position:fixed;z-index:100000;inset:0;padding:36px;color:#1c1c1c;background:#f7f6f4;font:550 16px system-ui';
  const examples=[
    ...Object.entries(places).map(([name,label])=>({name:name as PlaceSymbol,label,
      inline:travelIcons.place(name as PlaceSymbol),jsx:<Icon name={name as PlaceSymbol} size={20}/>})),
    ...Object.entries(modes).map(([name,label])=>({name,label,
      inline:travelIcons.transport(name as TransportMode),jsx:<Icon name={modeIcon[name as TransportMode]} size={20}/> })),
  ];
  const tree=createRoot(root);
  flushSync(()=>tree.render(<>
    {[examples.slice(0,20),examples.slice(20)].map((group,i)=><section key={i}>
      <h2 style={{fontSize:20,margin:'4px 0 20px'}}>{i?'交通方式':'地点类别'}</h2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:16,marginBottom:24}}>
        {group.map(({name,label,jsx},j)=><span key={name} data-sample={name} style={{
          borderRadius:32,padding:'12px 16px',background:j===0?'#181818':'white',color:j===0?'white':'#181818',
          display:'flex',alignItems:'center',gap:10,boxShadow:'0 2px 6px #1c1c1c12'}}>{jsx}{label}</span>)}
      </div>
    </section>)}
  </>));
  const signature=(el:SVGSVGElement)=>Array.from(el.children,part=>[part.localName,...Array.from(part.attributes,
    attr=>attr.name+'='+attr.value).sort()]).flat().join('|');
  const nodes=root.querySelectorAll<SVGSVGElement>('[data-sample] svg');
  const mismatches=examples.flatMap(({name,inline},i)=>!nodes[i]||!nodes[i].getBoundingClientRect().width||
    signature(inline)!==signature(nodes[i])?[name]:[]);
  const sample=document.createElement('div'),collection=createRoot(sample);
  flushSync(()=>collection.render(<>
    {(['train','bed','utensils','camera','star','flag','pin'] as const).map(name=><CollectionGlyph key={name} name={name}/>)}
    <FormatGlyph format="地点"/><FormatGlyph format="航班"/>
  </>));
  const materials=Array.from(sample.querySelectorAll('svg'),s=>s.dataset.placeIcon);
  collection.unmount();
  const inline=itineraryNode('test',{id:'sample',roadTrip:false,stops:[
    {label:'车站',locationType:'公交站'},{label:'河畔咖啡'},{label:'神社'}]});
  const stops=[{label:'海滨公园',lat:35,lon:135},{label:'京都站',lat:35.1,lon:135.2},{label:'河畔咖啡',lat:35.15,lon:135.1}];
  const map={from:stops[0],to:stops[2],stops,mode:'walking' as const};
  const image=await mapCardImage(travelCardClip(mapCardForRoute(map,'海湾散步'),undefined,map));
  if(!image)throw Error('Map image unavailable');
  const picture=document.createElement('img');picture.src=URL.createObjectURL(image);
  picture.style.cssText='position:fixed;inset:0;width:640px;height:auto;z-index:100001;display:none';
  picture.id='sample-export';document.body.append(picture);await picture.decode();
  return {mismatches,materials,count:nodes.length,inline:[...inline.querySelectorAll('svg')].map(n=>n.dataset.placeIcon),
    exported:[image.type,picture.naturalWidth,picture.naturalHeight]};
}
