import symbols from '../../../desktop/app/travel-symbols.json';
import type { AtlasMode } from './confirmedRoute';

// Both the live route controls and exported drawings use these 24-point transport glyphs.
export const airplanePath = symbols.airplane;
// AMap's motorcycle is a separate mode from a bicycle and a car.
export const motorcyclePath='M8.5 16.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm14 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5 16.5l4-6.8h2.3L13 8h3.4M19 16.5l-4-12H12m5 4h2.5M2 8.2h5l4.5 8.3H5m6.5 0 5.2-7';
type Shape = {tag:'path'|'circle'|'rect'; attrs:Record<string,string|number>};
const path=(d:string, extra:Record<string,string|number>={}):Shape=>({tag:'path',attrs:{d,...extra}});
const wheel=(cx:number,cy:number,r:number):Shape=>({tag:'circle',attrs:{cx,cy,r}});
const rectangle=(x:number,y:number,width:number,height:number,rx:number):Shape=>({tag:'rect',attrs:{x,y,width,height,rx}});
export const transportShapes:Record<AtlasMode, Shape[]>={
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
