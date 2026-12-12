export type LonLat=[number,number];
export type Viewport={west:number;north:number;sizeX:number;sizeY:number;angle?:number};
export function mercator(lon:number,lat:number):LonLat {
  const phi=Math.max(-85.05,Math.min(85.05,lat))*Math.PI/180;
  return [(lon+180)/360,.5-Math.asinh(Math.tan(phi))/(2*Math.PI)];
}
export function atlasViewport(coordinates:LonLat[],width:number,height:number,orient=false):Viewport {
  if(!coordinates.length)return {west:0,north:0,sizeX:1,sizeY:1};
  const initial=coordinates[0][0],points=coordinates.map(([lon,lat])=>mercator(initial+((lon-initial+540)%360-180),lat));
  const [ox,oy]=points[0];
  let far=points[0],distance=0;
  for(const p of points){const d=Math.hypot(p[0]-ox,p[1]-oy);if(d>distance){distance=d;far=p;}}
  const dx=far[0]-ox,dy=far[1]-oy;
  // Turn a north–south corridor sideways on a landscape card; preserve north-up for regional flights and wide routes.
  const angle=orient&&Math.abs(dy)>Math.abs(dx)*1.25?-Math.atan2(dy,dx):0;
  const c=Math.cos(angle),s=Math.sin(angle);
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const [x,y] of points){
    const u=(x-ox)*c-(y-oy)*s,v=(x-ox)*s+(y-oy)*c;
    minX=Math.min(minX,u);maxX=Math.max(maxX,u);minY=Math.min(minY,v);maxY=Math.max(maxY,v);
  }
  const scale=Math.max((maxX-minX)/(.72*width),(maxY-minY)/(.59*height),.000035/height);
  const sizeX=scale*width,sizeY=scale*height;
  const u=(minX+maxX)/2,v=(minY+maxY)/2-sizeY*.04;
  const centerX=ox+u*c+v*s,centerY=oy-u*s+v*c;
  return {west:centerX-sizeX/2,north:centerY-sizeY/2,sizeX,sizeY,angle};
}
export function artPoint(view:Viewport,coordinate:LonLat):LonLat {
  const [x,y]=mercator(...coordinate),cx=view.west+view.sizeX/2,cy=view.north+view.sizeY/2;
  const c=Math.cos(view.angle||0),s=Math.sin(view.angle||0),dx=x+Math.round(cx-x)-cx,dy=y-cy;
  return [.5+(dx*c-dy*s)/view.sizeX,.5+(dx*s+dy*c)/view.sizeY];
}
