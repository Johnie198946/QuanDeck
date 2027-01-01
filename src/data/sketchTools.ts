type Layer={d:string;ink:string;line?:number;motion?:'cloud'|'steam'|'glint'};
type Palette=readonly [string,string,string,string,string,string,string];
const colours:Palette[]=[
  ['#dcefeb','#a7cfc2','#60988b','#276360','#123a40','#eb9252','#fff5cf'],
  ['#ffe5c8','#ecb29b','#be8181','#79536e','#432f50','#dd6142','#fff5d9'],
  ['#dbeafa','#9abfdd','#689ab4','#336482','#19394f','#da7745','#fff4cd'],
  ['#ffefd0','#d7ca8e','#9baa71','#4b765b','#1b4841','#e67a37','#fffae6'],
  ['#ddedf2','#b0d4d6','#7db6af','#3a7461','#233f3c','#d47644','#fff9df'],
  ['#f7dacd','#c8bbcd','#839fb3','#416983','#253c5a','#d65c43','#fff2c9'],
];

export function sketchTools(seed:number){
  const layers:Layer[]=[];
  const [sky,haze,mid,pine,ink,sun,paper]=colours[(seed>>>5)%colours.length];
  const paint=(ink:string,d:string,line?:number)=>layers.push({ink,d,line});
  const oval=(ink:string,x:number,y:number,r:number,h=r)=>
    paint(ink,'M'+(x-r)+' '+y+'a'+r+' '+h+' 0 1 0 '+(r*2)+' 0a'+r+' '+h+' 0 1 0 '+(-r*2)+' 0Z');
  const tree=(x:number,y:number,h:number,colour:string)=>{
    const w=Math.round(h*.22);
    const points=[[-.09,0],[-.09,-.14],[-1,-.1],[-.4,-.36],[-.82,-.32],[-.32,-.6],[-.63,-.55],[0,-1],
      [.63,-.55],[.32,-.6],[.82,-.32],[.4,-.36],[1,-.1],[.09,-.14],[.09,0]];
    paint(colour,'M'+points.map(([u,v])=>Math.round(x+w*u)+' '+Math.round(y+h*v)).join(' ')+'Z');
  };
  const steam=(d:string,width=3)=>layers.push({ink:paper,d,line:width,motion:'steam'});
  return {layers,sky,haze,mid,pine,ink,sun,paper,paint,oval,tree,steam};
}
export type SketchTools=ReturnType<typeof sketchTools>;
