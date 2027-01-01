import type {SketchTools} from './sketchTools';

type VenueScene='bar'|'market'|'dining'|'ticket';

// Small still lifes, shared by the gallery and the offline guide. No signs,
// menus, claims about a branch, or text from the search are drawn.
export function venueSketch(t:SketchTools,scene:VenueScene,seed:number){
  const {paint,oval,sky,haze,mid,pine,ink,sun,paper,steam}=t;
  const n=(seed^seed>>>16)>>>0;
  const night=scene==='bar';
  const motif=night?n%6:scene==='dining'?n%5:n%4;
  const glow=night?'#ffc068':paper;
  const sparkle=(x:number,y:number,r:number)=>{
    const a=Math.round(r*.23);
    t.layers.push({ink:glow,motion:'glint',d:'M'+x+' '+(y-r)+'l'+a+' '+(r-a)+' '+(r-a)+' '+a+'-'+
      (r-a)+' '+a+'-'+a+' '+(r-a)+'-'+a+'-'+(r-a)+'-'+(r-a)+'-'+a+' '+(r-a)+'-'+a+'Z'});
  };
  paint(night?ink:sky,'M0 0H320V210H0Z');
  const lamp=(x:number,h:number)=>{
    paint(night?mid:ink,'M'+x+' 0v'+h,2);
    oval(glow,x,h+12,9);
    paint(night?sun:pine,'M'+(x-22)+' '+(h+13)+'l14-18h16l14 18Z');
    paint(glow,'M'+(x-22)+' '+(h+13)+'h44',2);
  };
  const counter=()=>{
    paint(night?pine:mid,'M0 145h320v65H0Z');
    paint(night?mid:haze,'M0 145h320v5H0Zm0 38h62v2H0Zm252-18h68v2h-68Z');
    oval(ink,164,175,99,10);
  };
  const bough=(x:number,y:number)=>{
    paint(pine,'M'+x+' '+y+'q-35-22-25-50 26 18 25 50-5-49 22-69 9 29-22 69 22-36 45-33-5 27-45 33Z');
    paint(haze,'M'+x+' '+y+'l-16-32m16 32 14-51m-14 51 31-24',2);
  };
  if(night){
    // City window with a drink or a vinyl record.
    const moonX=motif%2?88:233;
    oval(glow,moonX,53,23);
    oval(ink,moonX-9,46,21);
    for(const x of [0,32,64,96,128,160,192,224,256,288]){
      const h=28+((n>>>(x/16))%48);
      paint(pine,'M'+x+' 145v-'+h+'h30v'+h+'Z');
      for(let r=0;r<3;r++)if(h>=r*13+20){
        const y=138-h+13+r*13;
        paint((x+r+motif)%3?mid:glow,'M'+(x+6)+' '+y+'h5v6h-5Zm12 0h5v6h-5Z');
      }
    }
    paint(ink,'M0 133h320v15H0ZM34 0h7v137h-7Zm240 0h7v137h-7Z');
    counter();
    lamp(motif%2?241:79,24);
    sparkle(191,36,9);sparkle(55,86,7);sparkle(261,112,8);
    if(motif===4){
      oval(paper,154,168,67,9);
      paint(paper,'M102 96h103l-8 72h-87Z');
      paint(sun,'M111 118h85l-6 43h-72Z');
      paint(haze,'M124 119l29-9 8 27-31 8Zm42 6 21 7-7 21-20-8Z');
      paint(ink,'M141 112l44-46',3);
      oval('#b1413d',166,86,10);
      citrus(109,96,22);
      paint(paper,'M119 125l3 20m22-29 7 18m25-2 5 2',3);
    }else if(motif===5){
      paint(paper,'M89 88h100v73q0 13-13 13h-74q-13 0-13-13Z');
      paint(paper,'M190 100h12q21 0 21 18v15q0 19-23 19h-11',10);
      paint('#f1993b','M98 99h82v60q0 7-6 7h-70q-6 0-6-7Z');
      for(const x of [113,139,165])paint(glow,'M'+x+' 114v38',8);
      for(const [x,y,r] of [[100,84,15],[123,81,20],[147,84,19],[172,81,17],[189,90,12]])oval(paper,x,y,r);
      paint(paper,'M102 96v24m73-32v18',9);
    }else if(motif===2){
      paint(sun,'M77 60h121v111H77Z');
      paint(ink,'M77 70l92 101h-34L77 109Z');
      oval(paper,138,111,39);
      oval(ink,185,116,61);oval(pine,185,116,54);oval(ink,185,116,51);
      oval(pine,185,116,40);oval(ink,185,116,37);
      paint(mid,'M185 116l-54-12 7-17Zm0 0 54 12-7 17Z');
      oval(glow,185,116,21);oval(sun,185,116,14);oval(paper,185,116,4);
      paint(paper,'M254 47v24m-13-12h26',3);
    }else if(motif===0){
      paint(paper,'M112 66h92l-9 105h-74Z');
      paint(sun,'M119 88h78l-7 77h-65Z');
      paint(haze,'M128 94l34 8-6 25-29-8Zm28 43 25-10 5 24-20 6Z');
      paint(paper,'M126 78l6 70m24-35 17 1m-44 15 12 3',3);
      paint(glow,'M173 111l22-67 28-7',5);
      citrus(120,69,25);
    }else{
      oval(paper,161,171,36,4);
      paint(paper,'M158 121h6v48h-6Z');
      paint(paper,motif===1?'M99 70h124l-62 66Z':'M99 70h124q-3 58-62 58t-62-58Z');
      paint(sun,motif===1?'M117 82h88l-44 46Z':'M108 85h106q-5 37-53 37t-53-37Z');
      paint(glow,'M161 99l-41-55',3);
      oval('#a53a3c',134,62,9);
      if(motif===3)citrus(212,68,23);
      else paint(paper,'M153 98l10 10',3);
    }
    return;
  }
  function citrus(x:number,y:number,r:number){
    oval(paper,x,y,r);oval('#f69938',x,y,r-4);
    for(const s of [1,-1])paint(paper,'M'+(x-13)+' '+(y-13*s)+'l26 '+(26*s),2);
    paint(paper,'M'+(x-18)+' '+y+'h36m-18-18v36',2);
  }
  if(scene==='market'){
    // Striped shade over paper parcels or a market basket.
    paint(haze,'M0 21H320V118L0 181Z');
    paint(pine,'M46 0h8v154h-8Zm220 0h8v154h-8Z');
    for(let x=0;x<320;x+=32)
      paint(x%64===0?sun:paper,'M'+x+' 0h32v30a16 16 0 0 1-32 0Z');
    counter();
    sparkle(89,75,10);sparkle(240,87,13);
    if(motif===1){
      // Two folded parcels with a knotted ribbon.
      paint(ink,'M100 78h90l-4 82H84Z');
      paint(sun,'M93 78h85v93H93Z');
      paint(paper,'M101 78h5v93h-5ZM113 97h49v42h-49Z');
      bough(143,140);
      paint(pine,'M135 126h97v52h-97Zm-5-11h107v14H130Z');
      paint(sky,'M174 115h17v63h-17Z');
      paint(paper,'M183 115q-28-9-22-20t22 20q28-6 23-19t-23 19',5);
      paint(ink,'M134 131h98',2);
    }else if(motif===0||motif===2){
      paint(ink,'M131 104V82a25 25 0 1 1 50 0v22',5);
      paint(paper,'M107 90h97l8 82H99Z');
      paint(pine,'M107 90h19l-5 82H99Z');
      paint(sun,'M146 90h13v82h-13Z');
      const wrap=motif===0?sun:pine;
      paint(wrap,'M157 128h79v49h-79Zm-5-10h89v12h-89Z');
      paint(paper,'M188 118h15v59h-15Z');
      paint(paper,'M195 118q-33-3-24-16t24 16q30-4 23-16t-23 16',4);
      paint(ink,'M158 132h77',2);
    }else{
      bough(145,130);bough(177,138);
      for(const [x,y] of [[112,130],[194,118],[153,125],[224,133]])citrus(x,y,23);
      paint(sun,'M83 126h162l-21 49H105Z');
      paint(ink,'M82 126h164M113 139h104m-98 14h92',4);
      for(let i=125;i<=198;i+=18)paint(paper,'M'+i+' 131v35',3);
    }
    return;
  }
  if(scene==='dining'){
    paint(haze,'M0 0h190L7 150H0ZM166 147 309 0h11v147Z');
    lamp(75,27);lamp(250,47);
    counter();
    paint(paper,'M59 195l32-32 173 15 10 32Z');
    oval(pine,167,169,82,11);oval(paper,167,165,85,11);
    if(motif===4){
      oval(ink,163,137,96,32);
      oval(paper,163,133,96,32);oval(pine,163,133,86,25);
      oval(sun,163,128,69,24);oval('#9f4932',163,123,69,22);
      paint(paper,'M105 119q8 12 16 0t16 0t16 0t16 0t16 0t16 0t16 0M108 128q8 12 16 0t16 0t16 0t16 0t16 0t16 0',3);
      steam('M147 95q-8-11 0-21t0-18m25 38q-7-11 0-21t0-17m24 37q-8-8 0-17');
      paint(ink,'M185 165l64-43m-54 45 59-39',4);
    }else if(motif===0||motif===3){
      paint(ink,'M95 135a71 65 0 0 1 142 0Z');
      paint(mid,'M107 130a59 60 0 0 1 118 0Z');
      paint(paper,'M117 117q4-25 32-33',5);
      oval(sun,166,65,10);
      paint(ink,'M87 137h158v10H87Z');
      paint(sun,'M108 148h116l-7 18H115Z');
      sparkle(104,74,10);sparkle(226,94,7);
    }else{
      paint(ink,'M82 107q11 51 56 62h55q43-12 55-62Z');
      paint(sun,'M98 134q68 18 135 0l-9 12q-59 16-117 0Z');
      oval(paper,165,107,83,24);oval(sun,165,107,74,18);
      paint(paper,'M110 113q20-16 44-2t43-1m-72-10q18-9 29 0t27 0',3);
      paint(pine,'M148 107q-27-1-28-22 22 0 28 22-2-21 17-27 1 20-17 27Z');
      oval(paper,197,99,20,15);oval('#f6ac37',197,99,10);
      paint(ink,'M177 110l61-45m-58 51 66-40',4);
      steam('M170 79q7-9 0-17t0-16m16 30q7-9 0-17t0-16');
    }
    return;
  }
  // A paper admission ticket over a coloured burst.
  for(let i=0;i<12;i++){
    const [x,y]=[i*30-10,20+i%3*40];
    paint(i%2?mid:haze,'M158 117L'+x+' 0h14Zm0 0L'+x+' 210h12Z');
    if(i%3)oval(i%2?sun:paper,x,y,5);
  }
  paint(ink,'M65 76h190v24a19 19 0 0 0 0 38v25H65v-25a19 19 0 0 0 0-38Z');
  paint(pine,'M65 66h190v24a19 19 0 0 0 0 38v25H65v-25a19 19 0 0 0 0-38Z');
  paint(paper,'M91 75h110v69H91Z');
  paint(sun,'M145 80l9 19 21 3-15 15 3 20-18-10-19 10 4-20-15-15 21-3Z');
  for(let y=75;y<147;y+=12)paint(paper,'M213 '+y+'v5',3);
  sparkle(77,51,14);sparkle(223,162,12);
}
