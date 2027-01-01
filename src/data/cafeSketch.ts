import type {SketchTools} from './sketchTools';

// Small, deliberately generic café prints. The gestures move only on interaction.
// No shop fronts, products or menu items are attributed to a specific business.
export function cafeSketch(t:SketchTools,seed:number){
  const {sky,haze,mid,pine,ink,sun,paper,paint,oval,steam}=t;
  const roast='#613427',milk='#efb475';
  const motif=((seed^seed>>>12)>>>0)%10;
  const table=()=>{
    paint(haze,'M0 0H320V210H0Z');
    paint(mid,'M40 152V93a120 92 0 1 1 240 0v59Z');
    oval(sky,222,57,34);
    paint(haze,'M40 105Q84 67 164 108T280 84V154H40Z');
    paint(pine,'M40 109Q127 133 196 112T280 114V155H40Z');
    paint(ink,'M0 143H320V210H0Z');
    paint(pine,'M30 157h48m-9 26h89m39-28h95m-125 41h70',2);
  };
  const bean=(x:number,y:number)=>{
    paint(roast,'M'+x+' '+y+'c-8-10 7-23 15-15s-5 23-15 15Z');
    paint(milk,'M'+(x+1)+' '+(y-1)+'q4-1 6-7t7-6',1.6);
  };
  const cup=(x:number,y:number)=>{
    paint(paper,'M'+(x+18)+' '+(y+2)+'q19-6 13 7-4 8-15 6',4);
    paint(paper,'M'+(x-20)+' '+y+'q0 17 11 22h18q11-6 11-22Z');
    oval(paper,x,y,20,5);oval(roast,x,y,17,3);
    paint(sun,'M'+(x-18)+' '+(y+9)+'q18 5 36 0',3);
  };
  const plant=(x:number,y:number)=>{
    paint(ink,'M'+x+' '+y+'q-1-33-29-45 0 29 29 45-7-37 9-61 15 26-7 61 11-30 33-29-8 25-35 29Z');
    paint(mid,'M'+x+' '+y+'l-16-28m16 28 7-42m-7 42 23-22',2);
    paint(sun,'M'+(x-18)+' '+(y-3)+'h36l-5 30h-26Z');
    paint(paper,'M'+(x-19)+' '+(y-1)+'h38',4);
  };

  if(motif===0){
    // Pocket notebook and rosette, seen from above.
    paint(mid,'M0 0H320V210H0Z');
    paint(pine,'M0 0H83L4 210H0Zm320 51L264 210h56Z');
    paint(ink,'m53 67 116-34 38 123-116 34Z');
    paint(sun,'m47 60 116-34 38 123-116 34Z');
    paint(paper,'m62 68 36-11 5 14-37 11Z');
    paint(ink,'m66 48 35 130m-33-80 19 62',2.5);
    oval(ink,175,117,81);oval(paper,180,103,81);oval(haze,180,103,70);
    paint(paper,'M215 124l28 22q10 12-4 17l-29-25Z');
    oval(paper,180,103,55);oval(roast,180,103,47);oval(milk,180,103,43);
    paint(paper,'M180 137c-44-13-48-48-39-35q13 19 35 23c-42-16-35-49-27-35q6 15 25 21c-29-19-15-40-9-26q3 9 13 13c-18-29 2-38 2-23 1-15 20-6 2 23q10-4 13-13c6-14 20 7-9 26q19-6 25-21c8-14 15 19-27 35q22-4 35-23c9-13 5 22-39 35Z');
    paint(milk,'M180 91l3 49h-6Z');
    bean(261,68);bean(273,89);bean(46,152);
  }else if(motif===1){
    // Hanging striped canopy and a little service window.
    paint(sky,'M0 0H320V210H0Z');
    paint(haze,'M15 28H305V200H15Z');
    paint(ink,'M47 65h226v98H47Z');
    paint(pine,'M54 72h130v80H54Zm141 0h70v80h-70Z');
    for(const x of [72,144,230]){
      paint(ink,'M'+x+' 69v26',2);
      oval(paper,x,99,6);
      paint(sun,'M'+(x-13)+' 100l8-12h10l8 12Z');
    }
    paint(ink,'M29 59H291V80H29Z');
    for(let i=0;i<10;i++){
      const x=62+i*19.6;
      paint(i%2?paper:sun,'M'+x+' 22h20L'+(56+26*i)+' 69q0 22-27 5v-5Z');
    }
    paint(ink,'M0 158H320V210H0Z');
    paint(paper,'M30 154h260v6H30Z');
    cup(147,132);plant(75,127);
    paint(sun,'M208 132h36l-3 22h-30Z');paint(paper,'M205 130h42v5h-42Z');
    steam('M137 120q5-6-1-11m16 10q-5-8 1-12',2.5);
  }else if(motif===2){
    table();
    // Iced coffee, exposed ice facets and citrus peel.
    oval(mid,155,172,88,11);
    paint(paper,'M97 61h117l-13 106q-42 15-91 0Z');
    paint(milk,'M104 80h103l-11 82q-42 12-81 0Z');
    paint(roast,'M104 80h103l-6 40c-9 31-31-42-40 8s-31 14-36 0q-4-16-17-11Z');
    paint(ink,'M168 110l27-81 35-9',6);
    oval(paper,156,61,58,11);oval(roast,156,61,51,8);
    paint(roast,'M103 61q47 16 105 0l-2 28H106Z');
    paint(milk,'m116 60 27 4-5 24-25-4Zm30 11 21-15 15 22-21 14Zm39-9 18 4-4 22-19-3Z');
    paint(paper,'M113 71l8 69m4 6 1 6m52-90 11-33',3);
    paint(sun,'M81 48a32 32 0 1 0 58 24Z');
    paint(paper,'m85 51 50 20m-26-10-9 26m9-26L87 74m22-13 11 24',2);
    bean(221,168);bean(238,181);
  }else if(motif===3){
    table();
    // Metal moka pot, facets drawn separately to keep it legible at icon size.
    oval(pine,161,172,84,9);
    paint(ink,'M199 74q55-24 51 12l-14 54-10-4 7-42q4-21-34-1Z');
    paint(ink,'M150 56l-5-16h27l-6 16Zm-51 8 61-15 56 15Z');
    paint(paper,'M77 64h139l-21 58 17 44q-48 14-107 0l18-44-16-36Z');
    paint(haze,'M105 64h27l8 58-7 48-28-4 18-44Zm82 0h29l-21 58 17 44-27 5-9-49Z');
    paint(mid,'M190 64h26l-21 58 17 44-14 3-15-47Z');
    paint(ink,'M118 116h82v9h-82Z');oval(sun,151,143,6);oval(ink,151,143,2.5);
    cup(75,149);steam('M82 133q9-8 1-14t0-13M66 132q-9-8-1-15');
  }else if(motif===4){
    // Home grinder and coffee beans.
    table();
    oval(pine,154,171,90,10);
    paint(ink,'M100 102h120v68H100Z');
    paint(sun,'M108 111h84v54h-84Z');
    paint(haze,'M196 110h19v55h-19Z');
    paint(ink,'M117 121h65v35h-65Z');
    paint(milk,'M120 124h59v29h-59Z');
    oval(ink,150,138,7);
    paint(ink,'M155 81V53l71-18',7);oval(sun,224,33,14,10);
    paint(paper,'M102 68h114q0 36-57 36t-57-36Z');
    oval(paper,159,68,57,10);oval(roast,159,68,49,7);
    bean(127,70);bean(171,68);bean(146,76);
    paint(ink,'M95 101h129',6);
    bean(76,167);bean(89,182);bean(226,170);bean(243,183);
  }else if(motif===5){
    // A hand filter, glass server and gooseneck.
    table();
    oval(mid,138,173,81,8);
    paint(paper,'M168 114q49-14 37 16-5 13-27 14',7);
    paint(paper,'M109 105h55l23 52q4 15-11 15H96q-14 0-10-15Z');
    paint(milk,'M111 111h50l19 47q2 7-7 7H99q-10 0-6-7Z');
    paint(roast,'M102 137h70l8 21q2 7-7 7H99q-10 0-6-7Z');
    paint(paper,'M152 130h10m-7 11h10m-7 11h10',2);
    paint(sun,'M79 53h116l-37 55h-42Z');
    paint(paper,'M90 58l34 45m-10-46 16 46m6-46v46m19-46-14 46m38-46-31 46',2);
    oval(sun,137,53,58,8);oval(roast,137,53,53,5);
    paint(ink,'M92 107h89',6);
    paint(ink,'M320 77q-38 47-63-17-12-35-40-34h-57l-3 8h60q20 0 28 30 21 71 75 33Z');
    paint(paper,'M156 29q-12-2-18 6l-4 19h4l4-17q5-7 14-4Z');
  }else if(motif===6){
    // Two café chairs, one table, a cup and a climbing plant.
    paint(mid,'M0 0H320V210H0Z');
    oval(sky,210,83,68);
    paint(haze,'M0 77Q72 51 146 78T320 76V174H0Z');
    paint(mid,'M0 134Q83 82 167 127T320 105V180H0Z');
    paint(pine,'M0 159h320v51H0Z');
    paint(ink,'M160 115v62m-31 0h62M78 133l36 47m-5-47-34 47m167-47-36 47m5-47 34 47',5);
    paint(sun,'M59 96q19-13 36-3l10 27-34 3Zm202 0q-19-13-36-3l-10 27 34 3Z');
    paint(ink,'M60 96l13 38h43m144-38-13 38h-43',5);
    oval(ink,160,115,58,8);oval(paper,160,110,59,8);cup(158,87);
    steam('M148 75q-8-8 0-16t0-18m18 34q9-7 0-17t-2-15');
    plant(15,149);plant(305,149);
  }else if(motif===7){
    // A slice of cake and a small drink.
    table();oval(haze,163,166,103,15);
    paint(pine,'M158 103h81l-5 52q-32 12-71 0Z');
    paint(paper,'M229 114q40-11 28 13-8 15-29 12',6);
    paint(paper,'M158 103h81l-5 52q-32 12-71 0Z');
    oval(paper,198,103,41,9);oval(roast,198,103,35,6);
    steam('M186 86q8-9 0-18t0-19m19 37q8-7 0-14t0-13m18 28q7-8 0-17');
    paint(milk,'M80 112l98 16v40l-98-9Z');
    paint(sun,'M80 128l98 15v9l-98-12Z');
    paint(paper,'M80 112q7-22 42-27l56 43v7l-98-14Z');
    oval(sun,114,99,14);oval(paper,110,94,3);
    paint(pine,'M114 89q-2-18 12-29',2.5);
    paint(pine,'M118 72q-19 2-24-13 16-1 24 13Z');
    paint(ink,'M186 166l44 5',3);oval(ink,239,172,10,4);
  }else if(motif===8){
    // Espresso machine with two demitasses on its tray.
    paint(haze,'M0 0H320V210H0Z');
    for(let x=10;x<320;x+=20)paint(sky,'M'+x+' 0v160',2);
    paint(pine,'M0 157h320v53H0Z');
    paint(ink,'M70 164V75h180v89Z');
    paint(sun,'M59 86V68q0-20 20-20h162q20 0 20 20v18Z');
    paint(paper,'M72 55h176m-166 15h5m10 0h5m116 0h5m9 0h5',4);
    oval(ink,160,68,16);oval(paper,160,68,13);
    paint(ink,'M160 68l-6-7',3);
    paint(haze,'M108 86h36v16h-36Zm67 0h36v16h-36Z');
    paint(paper,'M126 101v7m67-7v7m-73-16H66m134 0h54m-20 2v31l14 19',4);
    paint(milk,'M126 109v23m67-23v23',2);
    cup(125,129);cup(193,129);
    paint(paper,'M62 155h196v7H62Z');paint(ink,'M68 162h184v8H68Z');
    plant(30,140);
  }else{
    // A large porcelain cup in the window.
    table();oval(haze,154,169,90,13);
    paint(paper,'M203 111q43-20 34 9-8 21-36 18',9);
    paint(paper,'M94 98q3 55 34 64h46q31-7 36-64Z');
    oval(paper,152,98,58,12);oval(roast,152,99,51,8);
    paint(sun,'M103 133q48 15 98 0l-6 10q-42 13-86 0Z');
    steam('M132 79q9-11 0-20t1-21m18 37q9-13 0-22t1-23m19 49q8-10 0-18t0-17');
    bean(68,159);bean(84,174);
  }
}
