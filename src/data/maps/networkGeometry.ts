import type {LonLat} from './atlasProjection';

export const meters=(a:LonLat,b:LonLat)=>Math.hypot((a[0]-b[0])*Math.cos((a[1]+b[1])*Math.PI/360),a[1]-b[1])*111320;

export function routeShape(points:unknown,from?:LonLat,to?:LonLat,radius=650):points is LonLat[]{
  if(!Array.isArray(points)||points.length<3||points.length>40000||
     !points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85.052))return false;
  const start=points[0],end=points.at(-1)!;
  if(from&&meters(start,from)>radius||to&&meters(end,to)>radius)return false;
  if(from&&to&&meters(start,from)+meters(end,to)>meters(start,to)+meters(end,from))return false;
  return points.some(p=>(p[0]!==start[0]||p[1]!==start[1])&&(p[0]!==end[0]||p[1]!==end[1]));
}
