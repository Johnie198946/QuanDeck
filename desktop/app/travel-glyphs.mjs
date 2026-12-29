// The Google map frame runs in a separate JS realm. It receives this factory
// and the bundled place paths, never markup or SVG supplied by a URL.
export function travelGlyphs(symbols){
  const airplanePath = symbols.airplane;
  // AMap's motorcycle is a separate mode from a bicycle and a car.
  const motorcyclePath='M8.5 16.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm14 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5 16.5l4-6.8h2.3L13 8h3.4M19 16.5l-4-12H12m5 4h2.5M2 8.2h5l4.5 8.3H5m6.5 0 5.2-7';
  const path=(d, extra={})=>({tag:'path',attrs:{d,...extra}});
  const wheel=(cx,cy,r)=>({tag:'circle',attrs:{cx,cy,r}});
  const rectangle=(x,y,width,height,rx)=>({tag:'rect',attrs:{x,y,width,height,rx}});
  const transportShapes={
    motorcycle:[path(motorcyclePath)],
    flight:[path(airplanePath,{transform:'rotate(38 12 12)',strokeWidth:1.65})],
    rail:[
      rectangle(5.25,2.25,13.5,15.5,3.5),
      path('M8.25 4.95h7.5M5.7 7.1h12.6M5.7 12.25h12.6M12 7.1v5.15M8.7 18.1l-3 3.5m9.6-3.5 3 3.5M7.4 20h9.2'),
      path('M8.6 15h.6m5.6 0h.6',{strokeWidth:2.2}),
    ],
    bus:[
      path('M2.1 15.55V6.85c0-1.35.9-2.2 2.3-2.2h13.7c1.4 0 2.2.75 2.55 2.15l1.2 4.9v5.35h-2.5M5 17.05H2.9c-.5 0-.8-.4-.8-1.5m7.65 1.5h4.8'),
      path('M2.45 11.5h18.8M7.5 5v6.5m5.2-6.5v6.5M17.5 5v6.5m2.8 2.35h1.2'),
      wheel(7.35,17.4,2.2),
      wheel(16.95,17.4,2.2),
    ],
    taxi:[
      path('M2 13.95c0-1.05.55-1.75 1.65-2.05l2.65-.7 2.7-3.85c.42-.65.98-.9 1.85-.9h3.8c.95 0 1.62.38 2.24 1.12l2.81 3.5 1.25.55c.72.32 1.05.9 1.05 1.64v3.85h-2.5m-14.2 0H2v-3.16m7.5 3.16h5.5'),
      path('M10.1 6.15 10.85 3.6h3.4l.75 2.55M6.45 11.2h12.6M12.5 7v4'),
      wheel(7.45,17.35,2.05),
      wheel(17.15,17.35,2.05),
    ],
    driving:[
      path('m4.15 10.4 1.9-4.65A2.25 2.25 0 0 1 8.15 4.4h7.7a2.25 2.25 0 0 1 2.1 1.35l1.9 4.65 1 1.65v5.55H3.15v-5.55z'),
      path('M4.45 10.4h15.1M5.15 17.8v2.1m13.7-2.1v2.1M6.25 13.9l2 .25m7.5 0 2-.25M10.15 16h3.7'),
    ],
    cycling:[
      wheel(5.6,16,3.65),
      wheel(18.45,16,3.65),
      path('m5.6 16 4.65-7.4L14 16H5.6m8.4 0 2.75-8.45m1.7 8.45-2.3-11.45h3.05M8 8.55h4'),
    ],
    walking:[
      {tag:'circle',attrs:{cx:14.1,cy:4.1,r:1.7,fill:'currentColor',stroke:'none'}},
      path('m7.2 12.2 3-4.15 2.95-.85 2.2 4.55 3.85 1.05M13.15 7.2l-2.55 7 4.15 3.2 1.45 4.2m-5.6-7.4-2.4 4.2-3.5 2.4'),
    ],
    ferry:[
      path('M3 13.15 12 10l9 3.15-3.1 4.7H6.1zM6.3 11.8V6.4h11.4v5.4M10.1 6.25V3.1h3.8v3.15M12 10.3v5.2M2.25 20.5c2-1.7 3.6 1.7 6.4 0s4.15 1.7 6.85 0 4.15 1.7 6.25 0'),
    ],
    transit:[
      rectangle(4.2,3.35,15.6,15.6,3),
      path('M4.6 11.4h14.8M7.7 18.95v1.75m8.6-1.75v1.75M8.5 6.3h7m-8.6 8.8h1.5m7.2 0h1.5'),
    ],
  };
  const placeShapes=Object.fromEntries(Object.keys(symbols).map(name=>
    [name,name==='airplane'?transportShapes.flight:[path(symbols[name])]]));
  const modes={train:'rail',tram:'rail',subway:'rail',walking:'walking',bus:'bus',driving:'driving',
    ferry:'ferry',cycling:'cycling',motorcycle:'motorcycle',transit:'transit'};
  const labels={train:'列车',subway:'地铁',tram:'有轨电车',bus:'公交',walking:'步行',
    ferry:'轮渡',cycling:'骑行',motorcycle:'摩托车',driving:'驾车',transit:'公共交通'};
  const modeFor=vehicle=>Object.hasOwn(modes,vehicle)?modes[vehicle]:'transit';
  function svg(shapes,size){
    const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:size,height:size,stroke:'currentColor',
      'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':'1.7',fill:'none',focusable:'false','aria-hidden':'true'}))
      el.setAttribute(key,String(value));
    for(const {tag,attrs} of shapes){
      const child=document.createElementNS(el.namespaceURI,tag);
      for(const [key,value] of Object.entries(attrs))child.setAttribute(key==='strokeWidth'?'stroke-width':key,String(value));
      el.append(child);
    }
    return el;
  }
  function place(name,size=17){
    const glyph=Object.hasOwn(placeShapes,name)?name:'map-pin';
    const el=svg(placeShapes[glyph],size);
    el.setAttribute('data-place-icon',glyph);
    return el;
  }
  function transport(mode,size=16){
    const glyph=Object.hasOwn(transportShapes,mode)?mode:'transit';
    const el=svg(transportShapes[glyph],size);
    el.setAttribute('data-transport-icon',glyph);
    return el;
  }
  // Provider branding is retained on the route data. Source images must
  // never replace a local symbol asynchronously after the map is painted.
  function lineBadge({vehicle,color}){
    const node=document.createElement('div');
    node.setAttribute('role','img');
    node.setAttribute('aria-label',labels[vehicle]);
    node.dataset.vehicle=vehicle;
    Object.assign(node.style,{display:'grid',placeItems:'center',width:'26px',height:'26px',boxSizing:'border-box',
      overflow:'hidden',border:'2px solid '+color,background:'#fff',color:'#1c1c1c',borderRadius:'50%',
      boxShadow:'0 1px 6px #1e304a42',pointerEvents:'none'});
    node.append(transport(modeFor(vehicle)));
    return node;
  }
  return {placeShapes,transportShapes,place,transport,modeFor,labels,lineBadge};
}
