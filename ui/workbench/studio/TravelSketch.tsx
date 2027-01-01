import {sketchKind,travelSketch} from '../../../src/data/tripSketch';

export {sketchKind};

export function TravelSketch({scene,name,source}:{scene:NonNullable<ReturnType<typeof sketchKind>>;name:string;source?:string}){
  const {layers,mirror}=travelSketch(scene,name,source);
  return <g data-sketch={scene} transform={mirror?'translate(320 0) scale(-1 1)':undefined}>
    {layers.map(({d,ink,line,motion},i)=><path key={i} d={d} className={motion?'qds-sketch-'+motion:undefined}
      fill={line?'none':ink} stroke={line?ink:undefined} strokeWidth={line} strokeLinejoin={line?'round':undefined} strokeLinecap={line?'round':undefined}/>)}
  </g>;
}
