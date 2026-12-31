import {useEffect,useRef,useState} from 'react';
import {motionColors} from './motionColors';
import {useReducedEffects} from './useReducedEffects';

// Sample the perimeter by arc length to keep the dust moving at the same
// speed on the short and long sides. The normal also drives the final drift.
function edge(p:number,w:number,h:number,r:number){
  const x=w-2*r,y=h-2*r,arc=Math.PI*r/2;
  let d=p*(2*x+2*y+4*arc);
  if(d<x)return [r+d,0,0,-1];
  d-=x;
  let a=-Math.PI/2,cx=w-r,cy=r;
  if(d>=arc){
    d-=arc;
    if(d<y)return [w,r+d,1,0];
    d-=y;a=0;cy=h-r;
    if(d>=arc){
      d-=arc;
      if(d<x)return [w-r-d,h,0,1];
      d-=x;a=Math.PI/2;cx=r;
      if(d>=arc){
        d-=arc;
        if(d<y)return [0,h-r-d,-1,0];
        d-=y;a=Math.PI;cy=r;
      }
    }
  }
  const nx=Math.cos(a+d/r),ny=Math.sin(a+d/r);
  return [cx+r*nx,cy+r*ny,nx,ny];
}

const fade=1050;
export function AgentHalo({active}:{active:boolean}){
  const reduced=useReducedEffects();
  const canvas=useRef<HTMLCanvasElement>(null);
  const [lingering,linger]=useState(false);
  const finish=useRef(0);
  const showing=!reduced&&(active||lingering);
  useEffect(()=>{
    if(active&&!reduced){finish.current=0;linger(true);return}
    if(!lingering)return;
    finish.current=performance.now();
    const timer=setTimeout(()=>linger(false),reduced?0:fade);
    return ()=>clearTimeout(timer);
  },[active,reduced,lingering]);
  useEffect(()=>{
    const node=canvas.current,ctx=node?.getContext('2d');
    if(!showing||!node||!ctx)return;
    const palette=motionColors(node);
    const clouds=palette.map(color=>{
      const image=document.createElement('canvas');
      image.width=image.height=64;
      const g=image.getContext('2d')!,gradient=g.createRadialGradient(32,32,0,32,32,32);
      g.fillStyle=color;g.fillRect(0,0,64,64);
      g.globalCompositeOperation='destination-in';
      gradient.addColorStop(0,'#fff');gradient.addColorStop(.5,'#ffffff4a');gradient.addColorStop(1,'#ffffff00');
      g.fillStyle=gradient;g.fillRect(0,0,64,64);
      return image;
    });
    const start=performance.now();
    let last=0,raf=0,width=0,height=0;
    const size=new ResizeObserver(()=>{
      const scale=Math.min(2,window.devicePixelRatio||1);
      width=node.clientWidth-32;height=node.clientHeight-32;
      node.width=node.clientWidth*scale;node.height=node.clientHeight*scale;
      ctx.setTransform(scale,0,0,scale,16*scale,16*scale);
    });
    size.observe(node);
    function paint(time:number){
      if(!ctx||width<32||height<32)return;
      const out=finish.current?Math.min(1,Math.max(0,time-finish.current)/fade):0;
      const strength=Math.min(1,(time-start)/280)*(1-out)**1.4;
      const t=(time-start)/1000,n=Math.min(490,Math.ceil((width+height)*.83));
      ctx.clearRect(-16,-16,width+32,height+32);
      // A pair of translucent flowing filaments, surrounded by diffuse
      // light. Use a mask rather than fading a colour to black on white.
      for(let j=0;j<2;j++){
        ctx.beginPath();
        for(let i=0;i<=160;i++){
          const p=i/160,[x,y,nx,ny]=edge(p,width,height,14);
          const u=p*2*Math.PI;
          const offset=Math.cos(6*u+2.5*t+j*2)*(2+Math.cos(u*3-t))+out*12;
          ctx.lineTo(x+nx*offset,y+ny*offset);
        }
        ctx.globalAlpha=strength*.27;ctx.lineWidth=.85;ctx.strokeStyle=palette[2*j];ctx.stroke();
      }
      for(let i=0;i<n;i++){
        const seed=i*2.39996,p=(i/n+t*.032+.006*Math.sin(seed+t*.6))%1;
        const [x,y,nx,ny]=edge(p,width,height,14);
        const wave=Math.sin(p*18.85-t*1.8),curl=seed+t*1.4+p*30;
        const glow=i%3===0,twinkle=.5+.5*Math.sin(t*3+seed);
        const offset=(2.2+3*wave)*Math.cos(curl)+2.5*Math.sin(seed*4)+out*out*(5+16*twinkle);
        const px=x+nx*offset,py=y+ny*offset;
        const c=(Math.sin(p*12.57+t)>0?0:2)+i%2;
        if(glow){
          const r=9+wave*2+twinkle*5;
          ctx.globalAlpha=strength*(.13+.12*twinkle);
          ctx.drawImage(clouds[c],px-r,py-r,r*2,r*2);
        }else{
          ctx.globalAlpha=strength*(.28+.7*twinkle);
          ctx.fillStyle=palette[c];
          ctx.beginPath();ctx.arc(px,py,.48+.66*twinkle,0,Math.PI*2);ctx.fill();
        }
      }
    }
    const draw=(time:number)=>{
      if(time-last>=32){paint(time);last=time}
      raf=requestAnimationFrame(draw);
    };
    const visible=new IntersectionObserver(([entry])=>{
      cancelAnimationFrame(raf);
      if(entry.isIntersecting)raf=requestAnimationFrame(draw);
    });
    visible.observe(node);
    return ()=>{size.disconnect();visible.disconnect();cancelAnimationFrame(raf)};
  },[showing]);
  return showing?<canvas ref={canvas} aria-hidden="true" className="qd-agent-halo" data-fading={!active||undefined}/>:null;
}
