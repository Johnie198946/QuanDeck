declare module '*/travel-glyphs.mjs' {
  type Shape={tag:'path'|'circle'|'rect';attrs:Record<string,string|number>};
  type Mode=import('../data/maps/confirmedRoute').AtlasMode|'motorcycle';
  type Style=import('*/trip-map-link.mjs').LineStyle;
  export function travelGlyphs<T extends Record<string,string>>(places:T):{
    placeShapes:Record<keyof T,Shape[]>;
    transportShapes:Record<Mode,Shape[]>;
    place(name:keyof T,size?:number):SVGSVGElement;
    transport(mode:Mode,size?:number):SVGSVGElement;
    modeFor(vehicle:Style['vehicle']):Mode;
    labels:Record<Style['vehicle'],string>;
    lineBadge(style:Style):HTMLDivElement;
  };
}
