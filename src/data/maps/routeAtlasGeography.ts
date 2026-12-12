import shoreline from './illustratedRoutes/world-land.json';

/** Layout of a regional flight diagram. Inputs/shorelines are WGS84, output is normalized art space. */
export function flightAtlasProjection(stops: readonly {lat?:number;lon?:number}[]) {
  if (stops.length < 2 || stops.some(s=>!Number.isFinite(s.lat) || !Number.isFinite(s.lon))) return;
  const lng = stops.map(s=>s.lon!);
  const lat = stops.map(s=>s.lat!);
  const west = Math.min(...lng), east = Math.max(...lng), north = Math.max(...lat), south = Math.min(...lat);
  // Intercontinental/antimeridian itineraries keep their ordered route diagram.
  if (east-west > 135 || north-south > 85) return;
  const centreLon = (east+west)/2, centreLat = (north+south)/2;
  const dx = Math.max(2, east-west), dy = Math.max(2, north-south);
  function point(lon:number,lat:number) {
    return {x:0.5+0.72*(lon-centreLon)/dx, y:0.63-0.46*(lat-centreLat)/dy};
  }
  function drawLand(ctx:CanvasRenderingContext2D,width:number,height:number) {
    ctx.save();
    ctx.fillStyle='#e6edcf'; ctx.strokeStyle='#a4c7aa'; ctx.lineWidth=Math.max(1,width/670);
    ctx.lineJoin='round';
    for(const polygon of shoreline) {
      ctx.beginPath();
      for(const ring of polygon) {
        for(const [i,coordinate] of ring.entries()) {
          const p=point(coordinate[0],coordinate[1]);
          if(i===0) ctx.moveTo(p.x*width,p.y*height);
          else ctx.lineTo(p.x*width,p.y*height);
        }
        ctx.closePath();
      }
      ctx.fill('evenodd'); ctx.stroke();
    }
    ctx.restore();
  }
  return {point,drawLand};
}
