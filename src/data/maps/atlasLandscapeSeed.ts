import type {Viewport} from './atlasProjection';
type Pair=[number,number];
export interface LandscapeRegistration {
  frame:{projection:string;viewport:Viewport;safeBox:number[];regions?:string[]};
  stops:{anchor:number[];name?:string}[];
  season:string;
  modes:string[];
}
export interface LandscapeSeed {id:string;style:string;parameters:LandscapeRegistration}
function worldAnchor(recipe:LandscapeRegistration,anchor:number[]):Pair {
  const {viewport:v,safeBox:b}=recipe.frame;
  const u=((anchor[0]-b[0])/b[2]-.5)*v.sizeX;
  const w=((anchor[1]-b[1])/b[3]-.5)*v.sizeY;
  const c=Math.cos(v.angle||0),s=Math.sin(v.angle||0);
  return [v.west+v.sizeX/2+u*c+w*s,v.north+v.sizeY/2-u*s+w*c];
}
function registration(value:unknown):value is LandscapeRegistration {
  const v=value as LandscapeRegistration|undefined;
  const frame=v?.frame,view=frame?.viewport;
  return !!frame&&!!view&&typeof frame.projection==='string'&&typeof v?.season==='string'&&Array.isArray(v.modes)
    &&[view.north,view.west,view.sizeX,view.sizeY,view.angle??0].every(Number.isFinite)&&view.sizeX>0&&view.sizeY>0
    &&Array.isArray(frame.safeBox)&&frame.safeBox.length===4&&frame.safeBox.every(Number.isFinite)&&frame.safeBox[2]>0&&frame.safeBox[3]>0
    &&Array.isArray(v.stops)&&v.stops.length>=2&&v.stops.every(s=>Array.isArray(s.anchor)&&s.anchor.length===2&&s.anchor.every(Number.isFinite));
}
// Geographic imagery can survive a change in local names or provider compression. Geometry, crop,
// bearing, ordered anchors, travel modes, season and style still identify exactly the same composition.
export function matchLandscapeSeed(parameters:unknown,style:string,seeds:readonly LandscapeSeed[]) {
  if(!registration(parameters))return;
  return seeds.find(seed=>{
    const prior=seed.parameters;
    if(seed.style!==style||!registration(prior)||prior.season!==parameters.season||prior.frame.projection!==parameters.frame.projection||
      prior.stops.length!==parameters.stops.length||JSON.stringify(prior.modes)!==JSON.stringify(parameters.modes))return false;
    const a=prior.frame.viewport,b=parameters.frame.viewport;
    if(prior.frame.safeBox.some((v,i)=>Math.abs(v-parameters.frame.safeBox[i])>1e-5)||
      Math.abs(a.west-b.west)>a.sizeX*.001||Math.abs(a.north-b.north)>a.sizeY*.001||
      Math.abs(a.sizeX-b.sizeX)>a.sizeX*.001||Math.abs(a.sizeY-b.sizeY)>a.sizeY*.001||
      Math.abs((a.angle||0)-(b.angle||0))>.001)return false;
    return prior.stops.every((s,i)=>{
      const t=parameters.stops[i];
      if(s.anchor.some((v,j)=>Math.abs(v-t.anchor[j])>.002))return false;
      const p=worldAnchor(prior,s.anchor),q=worldAnchor(parameters,t.anchor);
      return Math.hypot(p[0]-q[0],p[1]-q[1])*40075016<=100;
    });
  });
}

type Matrix=[number,number,number,number,number,number];
export interface RegisteredLandscape {seed:LandscapeSeed;matrix:Matrix;coverage:number}
const clean=(s:string)=>s.normalize('NFKC').trim().toLowerCase();

function projectWorld(v:Viewport,p:Pair):Pair {
  const dx=p[0]-v.west-v.sizeX/2,dy=p[1]-v.north-v.sizeY/2,c=Math.cos(v.angle||0),s=Math.sin(v.angle||0);
  return [.5+(dx*c-dy*s)/v.sizeX,.5+(dx*s+dy*c)/v.sizeY];
}
export function transformedPoint(m:Matrix,x:number,y:number):Pair{return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];}
function transform(source:LandscapeRegistration,target:LandscapeRegistration):Matrix {
  const [x,y,w,h]=source.frame.safeBox;
  const project=(u:number,v:number)=>projectWorld(target.frame.viewport,worldAnchor(source,[x+u*w,y+v*h]));
  const origin=project(0,0),right=project(1,0),bottom=project(0,1);
  return [right[0]-origin[0],right[1]-origin[1],bottom[0]-origin[0],bottom[1]-origin[1],origin[0],origin[1]];
}
function coverage(matrix:Matrix) {
  let polygon=[transformedPoint(matrix,0,0),transformedPoint(matrix,1,0),transformedPoint(matrix,1,1),transformedPoint(matrix,0,1)];
  // Clip the painted quadrilateral to the new viewport. Account for rotation when testing overlap.
  for(const axis of [0,1])for(const edge of [0,1]){
    const clipped:Pair[]=[];
    for(let i=0;i<polygon.length;i++){
      const p=polygon[i],q=polygon[(i+1)%polygon.length],vp=p[axis]-edge,vq=q[axis]-edge;
      if(edge===0?vp>=0:vp<=0)clipped.push(p);
      if(vp*vq<0){const t=vp/(vp-vq);clipped.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);}
    }
    polygon=clipped;
  }
  const area=Math.abs(polygon.reduce((sum,p,i)=>{const q=polygon[(i+1)%polygon.length];return sum+p[0]*q[1]-p[1]*q[0];},0))/2;
  const sourceArea=Math.abs(matrix[0]*matrix[3]-matrix[1]*matrix[2]);
  return sourceArea>0?Math.min(1,area,area/sourceArea):0;
}
export function registerLandscapeSeed(target:unknown,style:string,seeds:readonly LandscapeSeed[]):RegisteredLandscape|undefined {
  if(!registration(target))return;
  const exact=matchLandscapeSeed(target,style,seeds);
  if(exact){const matrix=transform(exact.parameters,target);return {seed:exact,matrix,coverage:coverage(matrix)};}
  let best:RegisteredLandscape|undefined;
  for(const seed of seeds){
    const prior=seed.parameters;
    if(!registration(prior)||style!==seed.style||target.season!==prior.season||target.frame.projection!==prior.frame.projection||
      prior.stops.length!==target.stops.length||JSON.stringify(prior.modes)!==JSON.stringify(target.modes))continue;
    const regionKey=(v:LandscapeRegistration)=>JSON.stringify(v.frame.regions?.map(clean).sort()??[]);
    if(!prior.frame.regions?.length||regionKey(prior)!==regionKey(target))continue;
    const a=prior.frame.viewport,b=target.frame.viewport;
    // A narrow change in scale and bearing is typical of an updated road approach. A materially different camera is a new scene.
    if(Math.abs(a.sizeX/b.sizeX-1)>.015||Math.abs(a.sizeY/b.sizeY-1)>.015||Math.abs((a.angle||0)-(b.angle||0))>.0175||
      prior.frame.safeBox.some((v,i)=>Math.abs(v-target.frame.safeBox[i])>1e-5))continue;
    if(!prior.stops.every((s,i)=>{
      const t=target.stops[i];
      if(!s.name||!t.name||clean(s.name)!==clean(t.name))return false;
      const p=worldAnchor(prior,s.anchor),q=worldAnchor(target,t.anchor);
      // Permit a district's boarding/alighting platform without confusing a different same-named station.
      const old=projectWorld(b,p),updated=projectWorld(b,q);
      const metres=Math.hypot(p[0]-q[0],p[1]-q[1])*40075016/Math.cosh((.5-(p[1]+q[1])/2)*Math.PI*2);
      return metres<=750&&Math.hypot(old[0]-updated[0],old[1]-updated[1])<=.025;
    }))continue;
    const matrix=transform(prior,target),overlap=coverage(matrix);
    if(overlap>=.88&&(!best||overlap>best.coverage))best={seed,matrix,coverage:overlap};
  }
  return best;
}
