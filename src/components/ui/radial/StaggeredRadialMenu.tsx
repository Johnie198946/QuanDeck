import {useImperativeHandle,useLayoutEffect, useRef, type Ref} from 'react';
import {createMotionRuntime,type RadialProps} from './motion-runtime';
import type {RadialController} from './StaggeredRadialMenuEngine.js';

export function StaggeredRadialMenu({options={},control,...props}:RadialProps & {
  options?:RadialProps;control?:Ref<RadialController>
}){
 const el=useRef<HTMLDivElement>(null);
 const mounted=useRef<ReturnType<typeof createMotionRuntime>|null>(null);
 useLayoutEffect(()=>{
   const engine=createMotionRuntime(el.current!);mounted.current=engine;
   return ()=>{engine.destroy();mounted.current=null};
 },[]);
 // Callback ref identity can change on every parent render. Passing a new
 // ref should not re-create the menu or restart its active animation.
 useImperativeHandle(control,()=>mounted.current!,[]);
 useLayoutEffect(()=>{mounted.current?.update({...options,...props})});
 return <div ref={el} style={{width:'100%',minWidth:0}}/>;
}
