import type {SketchTools} from './sketchTools';

// Printed over the mountain silhouette in tripSketch. Every detail belongs to
// the illustration, outside the venue's photos, amenities and reservation data.
export function innSketch(t:SketchTools,hotSpring:boolean,seed:number){
  const {sky,haze,mid,pine,ink,sun,paper,paint,oval,steam}=t;
  const motif=((seed^seed>>>18)>>>0)%5;
  const porch=()=>{
    paint(ink,'M0 0h80v165h-80Zm240 0h80v165h-80ZM0 145H320V210H0Z');
    paint(haze,'M0 0h70v140H0Zm250 0h70v140h-70Z');
    for(const x of [0,250]){
      for(const y of [38,72,108])paint(ink,'M'+x+' '+y+'h70',4);
      paint(ink,'M'+(x+35)+' 0v144',4);
    }
    paint(pine,'M30 157h84m12 18h98m-97 15h65m59-33h39',2);
  };
  const teapot=()=>{
    paint(ink,'M163 128q32-30 46 0',5);
    paint(paper,'M132 135q15 4 29 22h44q12-18-5-32h-31l-11 13-23-10Z');
    paint(sun,'M166 126l13-11h11l14 11Z');
    paint(ink,'M184 112v6',6);
    paint(sun,'M105 134h34l-5 22h-24Z');
    oval(sun,122,134,17,4);oval(ink,122,134,13,2);
    steam('M114 124q7-8 1-15m12 15q-7-11 0-20',2.5);
  };
  if(!hotSpring){
    if(motif===0){
      porch();
      oval(pine,160,167,89,11);oval(haze,163,159,77,9);
      teapot();
    }else if(motif===1){
      // Travel trunk with a luggage tag.
      paint(ink,'M0 155h320v55H0ZM129 96V68q0-10 10-10h42q10 0 10 10v28Z');
      paint(haze,'M137 90V69q0-3 4-3h38q4 0 4 3v21Z');
      paint(sun,'M69 160V98q0-16 16-16h150q16 0 16 16v62q0 11-11 11H80q-11 0-11-11Z');
      paint(paper,'M69 102H251v7H69Zm30-20v89h15V82Zm107 0v89h15V82Z');
      paint(ink,'M99 99h15v13H99Zm107 0h15v13h-15ZM78 171h36v-9H78Zm128 0h36v-9h-36Z');
      paint(ink,'M173 59q20 36 2 50',2);
      paint(paper,'m172 98 18 17-13 36-36-13 13-37Z');
      oval(ink,172,108,3);
      paint(pine,'m157 125 4-7 2 6 17-4-3 6 3 7-17-7-2 5Z');
    }else if(motif===2){
      // A broad roof with two storeys of lit windows.
      paint(paper,'M64 99h192v68H64ZM82 66h156v35H82Z');
      paint(ink,'M63 67l23-21h148l24 21ZM44 106l20-18h192l20 18Zm16 43h200v20H60Z');
      for(const x of [95,123,151,179,207])paint(sun,'M'+x+' 71h18v17h-18Z');
      for(const x of [77,106,195,224]){
        paint(pine,'M'+x+' 111h20v29h-20Z');
        paint(haze,'M'+(x+10)+' 111v29',2);
      }
      paint(ink,'M138 110h44v53h-44Z');paint(sun,'M144 116h13v51h-13Zm19 0h13v51h-13Z');
      paint(sky,'M143 167h34l39 43H98Z');
    }else if(motif===3){
      porch();
      paint(paper,'M77 139l136 16 24 23-161-17Z');
      paint(mid,'M95 132q32-11 72 2 28-16 57-8l-8 41q-29-7-56 1-22-15-71-7Z');
      paint(paper,'M95 129q32-11 72 2 28-16 57-8l-8 41q-29-7-56 1-22-15-71-7Z');
      paint(sun,'M166 131l-7 39-9-13Z');
      paint(pine,'M111 134l35 2m-38 6 42 3m-43 5 30 2m47-17 25-3m-30 12 28-4m-29 11 20-2',2);
      paint(ink,'M159 0v60',4);oval(paper,159,64,14);
      paint(sun,'M118 63q7-31 41-31t41 31Z');
    }else{
      // Room key and bell at the counter.
      paint(ink,'M0 140h320v70H0Z');
      paint(pine,'M0 179h320v4H0Z');
      paint(ink,'M177 84v16',7);oval(sun,177,82,14,5);
      paint(haze,'M106 152q2-59 71-59t71 59Z');
      paint(paper,'M112 151q3-58 66-58-43 9-42 58Z');
      paint(sun,'M105 145h142v10H105Z');
      paint(paper,'M100 162h153',5);
      oval(sun,91,108,24);oval(ink,91,108,14);
      paint(sun,'M82 125h14v44H82Zm4 42v-11h-19v11Zm0-20v-7h-15v7Z');
    }
    return;
  }
  if(motif===0){
    // Timber bath with a hoop.
    paint(ink,'M63 124h194l-13 47q-84 21-168 0Z');
    paint(sun,'M68 130h184l-12 38q-80 20-160 0Z');
    for(const x of [90,120,146,174,200,230])paint(ink,'M'+x+' 137l'+Math.round((160-x)/10)+' 37',2);
    paint(ink,'M74 151q88 25 172 0',5);
    oval(paper,160,123,98,20);oval(mid,160,123,87,14);
    paint(paper,'M93 121h36m-13 6h53m19-6h32',2);
    steam('M130 109q-10-10 1-21t1-23m23 42q10-14 0-25t3-26m26 57q10-14 0-24t0-19',4);
  }else if(motif===1){
    // Split bathhouse curtain.
    porch();
    paint(ink,'M60 34H260',6);
    paint(sun,'M86 22h73v106q-28-6-73 7Zm76 0h72v113q-43 0-72-7Z');
    paint(paper,'M86 42h72m5 0h71M136 90c-59 28 104 28 48 0',4);
    steam('M141 95q7-7 0-17t2-17m16 37q9-9 1-21t2-20m14 38q9-9 1-17t2-17',3.5);
    for(const x of [132,164]){
      oval(mid,x,159,13,21);oval(paper,x,144,13,10);
      paint(sun,'M'+(x-13)+' 153q12-8 26 0v9q-13-5-26 0Z');
    }
  }else if(motif===2){
    paint(ink,'M53 124h17v54H53Zm-13-10h85v14H40Z');
    paint(haze,'M38 113h88v5H38Z');
    oval(haze,179,163,111,24);
    paint(paper,'M116 125q4 20-9 31h17q10-13 0-31Zm6 37h48m-25 6h51m-21-12h53',3);
    steam('M165 144q11-12 0-21t2-23m18 40q8-12-1-21t1-27m23 50q8-9-1-19t0-14');
    paint(ink,'M31 167l22-23 30 7 13 28H51Zm186 6 14-21 46-13 18 25-27 10Z');
  }else if(motif===3){
    porch();oval(pine,164,168,110,14);
    // Wash pail and folded towels.
    paint(sun,'M77 99h113l-8 60q-39 11-97 0Z');
    paint(ink,'M79 118q52 22 108 0m-105 26q47 16 101 0',4);
    oval(paper,133,99,56,13);oval(ink,133,99,49,9);
    paint(sun,'M110 102l-8-46 9-3 9 51Z');
    steam('M143 84q-8-8 0-16t-2-17m20 33q7-7 0-15');
    for(const y of [165,144,123]){
      paint(paper,'M165 '+y+'a10 10 0 1 1 0-20h67a10 10 0 1 1 0 20Z');
      paint(mid,'M165 '+(y-6)+'q-8-5 1-9h61',2);
      paint(sun,'M206 '+y+'v-20',6);
    }
  }else{
    paint(ink,'M36 118h85v37H36Zm-8 0 50-31 53 31Z');
    paint(paper,'M49 127v18m11-18v18m12-18v18m12-18v18m12-18v18m12-18v18',5);
    oval(haze,175,171,118,23);
    paint(paper,'M124 166h33m-4 8h46m-19 8h39',3);
    steam('M144 149q8-11 0-19t1-21m26 28q9-13 0-22t1-23m25 48q8-10 0-18t0-17');
    paint(ink,'m48 174 15-22 43-9 18 17-22 14Zm153-17 36-15 42 14 4 19-45-8Z');
  }
}
