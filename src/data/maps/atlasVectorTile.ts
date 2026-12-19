// Read only the Mapbox Vector Tile geometry and cartographic attributes used by this atlas.
class Reader {
  index=0;
  constructor(public bytes:Uint8Array){}
  get left(){return this.index<this.bytes.length;}
  number(){
    let n=0;
    for(let shift=0;shift<70;shift+=7){
      if(!this.left)throw Error('无效的地形数据');
      const b=this.bytes[this.index++]; n+=(b&127)*2**shift;
      if(!(b&128))return n;
    }
    throw Error('无效的地形数据');
  }
  block(){const size=this.number(),start=this.index;this.index+=size;if(this.index>this.bytes.length)throw Error('地形数据不完整');return this.bytes.subarray(start,this.index);}
  skip(wire:number){if(wire===0)this.number();else if(wire===1)this.index+=8;else if(wire===2)this.block();else if(wire===5)this.index+=4;else throw Error('未知图块格式');}
}
const decoder=new TextDecoder();
export interface TerrainFeature {layer:string;kind:string;name:string;type:number;extent:number;shape:Path2D;anchor?:[number,number];properties:Record<string,string>}
const used=new Set(['water','waterway','landcover','landuse','park','transportation','building','mountain_peak','place','boundary']);
function attribute(bytes:Uint8Array){
  const reader=new Reader(bytes);
  while(reader.left){const tag=reader.number();if(tag===10)return decoder.decode(reader.block()); if(tag===32||tag===40)return String(reader.number());reader.skip(tag&7);}
  return '';
}
function geometry(bytes:Uint8Array){
  const reader=new Reader(bytes),shape=new Path2D();
  let x=0,y=0;
  while(reader.left){
    const entry=reader.number(),cmd=entry&7,count=Math.floor(entry/8);
    if(cmd===7){shape.closePath();continue;}
    if(cmd!==1&&cmd!==2)throw Error('地形路径有误');
    for(let i=0;i<count;i++){const dx=reader.number(),dy=reader.number();x+=(dx>>>1)^-(dx&1);y+=(dy>>>1)^-(dy&1);if(cmd===1)shape.moveTo(x,y);else shape.lineTo(x,y);}
  }
  return {shape,anchor:[x,y] as [number,number]};
}
function layer(bytes:Uint8Array){
  const reader=new Reader(bytes),keys:string[]=[],values:string[]=[],raw:Uint8Array[]=[];
  let name='',extent=4096;
  while(reader.left){
    const tag=reader.number();
    if(tag===10)name=decoder.decode(reader.block());
    else if(tag===18)raw.push(reader.block());
    else if(tag===26)keys.push(decoder.decode(reader.block()));
    else if(tag===34)values.push(attribute(reader.block()));
    else if(tag===40)extent=reader.number();
    else reader.skip(tag&7);
  }
  if(!used.has(name)||extent<=0)return [];
  const features:TerrainFeature[]=[];
  for(const bytes of raw){
    const feature=new Reader(bytes),properties:Record<string,string>={};
    let path:ReturnType<typeof geometry>|undefined,type=0;
    while(feature.left){
      const tag=feature.number();
      if(tag===18){const tags=new Reader(feature.block());while(tags.left){const key=keys[tags.number()],value=values[tags.number()];if(['class','subclass','name','name:en','name:zh','name:ja','rank','admin_level','brunnel'].includes(key))properties[key]=value;}}
      else if(tag===24)type=feature.number();
      else if(tag===34)path=geometry(feature.block());
      else feature.skip(tag&7);
    }
    if(path)features.push({layer:name,kind:properties.class||properties.subclass||'',name:properties['name:en']||properties.name||'',extent,shape:path.shape,anchor:type===1?path.anchor:undefined,type,properties});
  }
  return features;
}
export function readTerrainTile(bytes:Uint8Array){
  const reader=new Reader(bytes),result:TerrainFeature[]=[];
  while(reader.left){const tag=reader.number();if(tag===26)result.push(...layer(reader.block()));else reader.skip(tag&7);}
  return result;
}
