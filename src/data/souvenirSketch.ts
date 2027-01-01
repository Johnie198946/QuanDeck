import type {SketchTools} from './sketchTools';

// Keepsakes in cut paper, not representations of a specific shop or its
// stock. The same public branch gets the same print in every view.
export function souvenirSketch(t:SketchTools,seed:number){
  const {paint,oval,tree,sky,haze,mid,pine,ink,sun,paper}=t;
  const motif=((seed^seed>>>16)>>>0)%10;
  const sparkle=(x:number,y:number)=>{
    t.layers.push({ink:paper,motion:'glint',d:'M'+x+' '+y+'q0 9 9 10-9 1-9 10-1-9-9-10 8-1 9-10Z'});
  };
  const flower=(x:number,y:number,colour:string)=>{
    for(const [u,v] of [[0,-6],[6,-2],[4,5],[-4,5],[-6,-2]])oval(colour,x+u,y+v,4);
    oval(sun,x,y,3);
  };
  paint(sky,'M0 0H320V210H0Z');
  if(motif%3===0){
    oval(haze,153,110,121,113);
    paint(mid,'M0 139Q51 91 108 116T237 101Q279 80 320 100V210H0Z');
  }else if(motif%3===1){
    paint(haze,'M0 0H320V45Q249 31 176 72T0 101Z');
    paint(mid,'M0 149Q72 102 159 131T320 98V210H0Z');
  }else{
    paint(haze,'M0 0H104L0 117ZM320 210V0H256L60 210Z');
    paint(mid,'M0 79L95 154H0ZM320 80L198 172H320Z');
  }
  paint(pine,'M0 151H320V210H0Z');
  paint(mid,'M0 157h46m216 14h58M43 186h52m126 7h46',2);
  oval(ink,160,164,93,11);
  if(motif===0){
    // Parcel with a two-tone ribbon.
    paint(sun,'M89 81H226V161H89Z');
    paint(paper,'M89 90H177V161H89Z');
    paint(ink,'M89 81H226V98H89Z');
    paint(sun,'M81 68H233V92H81Z');
    paint(paper,'M81 68H178V92H81Z');
    paint(pine,'M119 68H145V161H119ZM196 68H209V161H196Z');
    paint(ink,'M132 68C60 38 119 9 132 68C156 4 211 39 132 68Z',9);
    paint(pine,'M132 68C65 39 120 14 132 68C156 9 206 40 132 68Z',5);
    paint(ink,'M132 69L106 104L116 100L121 107ZM132 69L164 107V95L174 94Z');
    oval(sun,132,67,10);
    flower(166,131,mid);
  }else if(motif===1){
    // A glass wind bell with a paper strip.
    paint(ink,'M145 0V48M145 97V137',3);
    paint(paper,'M92 107Q86 38 145 36T198 107Q145 116 92 107Z');
    paint(mid,'M92 107Q98 42 147 36Q124 34 114 107ZM175 100Q192 79 173 52Q199 69 198 107Z');
    oval(pine,145,105,53,7);
    oval(sun,145,112,10);
    paint(sun,'M145 122L171 111L215 161L181 166Z');
    paint(paper,'M160 123L183 148M174 126L193 147',2);
    flower(152,72,haze);flower(133,87,haze);
    paint(ink,'M221 0Q227 54 188 69M216 34L250 27',2);
    paint(pine,'M212 48Q214 17 190 12Q192 35 212 48M214 46Q247 33 252 59Q238 63 214 46Z');
    flower(249,30,paper);
  }else if(motif===2){
    // A square of knotted cloth.
    paint(ink,'M100 82L154 66L218 84L246 139L225 162H94L75 139Z');
    paint(pine,'M100 82L154 66L218 84L232 136L219 154H96L75 139Z');
    paint(sun,'M78 129Q102 83 151 65Q189 87 232 136L220 154H96L75 139Z');
    paint(paper,'M99 82L151 62Q159 90 201 154H161Z');
    paint(haze,'M219 84L158 61Q165 87 121 154H155Z');
    paint(ink,'M157 68Q90 67 84 29Q138 21 157 68M159 65Q180 9 224 27Q212 64 159 65Z');
    paint(mid,'M89 31Q135 24 154 63ZM163 61Q181 17 221 28Z');
    oval(sun,157,62,17,13);
    flower(109,122,paper);flower(200,130,paper);
    oval(paper,99,141,3);oval(paper,187,110,4);oval(paper,125,135,3);
  }else if(motif===3){
    // Turned wood dolls.
    const doll=(x:number,y:number,r:number,coat:string,trim:string)=>{
      const a=Math.round(r*.67);
      paint(coat,'M'+(x-a)+' '+(y+r-12)+'H'+(x+a)+'L'+(x+r)+' 157Q'+x+' 172 '+(x-r)+' 157Z');
      oval(trim,x,155,r,5);
      oval(ink,x,y,r+4,r);
      oval(paper,x,y+6,r-4,r-7);
      paint(ink,'M'+(x-r+3)+' '+(y-8)+'q'+r+'-44 '+(2*r-6)+' 0l-8 6h-'+(2*r-22)+'Z');
      oval(ink,x-11,y+7,2,3);oval(ink,x+11,y+7,2,3);
      oval(sun,x-18,y+15,5,3);oval(sun,x+18,y+15,5,3);
      paint(ink,'M'+(x-3)+' '+(y+15)+'q3 4 6 0',1.5);
      flower(x+11,137,trim);
    };
    doll(127,68,42,sun,paper);doll(207,95,31,pine,paper);
    flower(103,44,haze);
  }else if(motif===4){
    // A decorated bottle with a small matching cup.
    paint(ink,'M116 41H154V71C154 84 187 86 187 118Q186 143 166 160H99Q77 141 80 114C82 84 116 84 116 71Z');
    paint(paper,'M116 41H148V74C148 87 178 89 177 116Q176 141 158 156H96Q74 133 81 108C87 82 116 84 116 71Z');
    paint(pine,'M111 40H157V53H111ZM88 97Q135 110 172 97L178 111Q127 125 80 111Z');
    oval(ink,134,40,23,4);
    paint(mid,'M96 144Q124 153 166 145L157 157H96Z');
    flower(123,132,mid);
    paint(sun,'M172 109H244L236 155Q208 172 181 155Z');
    paint(paper,'M172 109H229L220 158Q196 164 181 155Z');
    oval(ink,208,111,36,7);oval(mid,209,112,29,4);
    paint(pine,'M175 125Q201 136 241 125L240 131Q207 143 177 132Z');
    oval(sun,199,147,5);
  }else if(motif===5){
    // Postcards and a stamped envelope.
    paint(ink,'M83 30L220 60L200 148L62 117Z');
    paint(paper,'M83 30L220 60L199 142L63 113Z');
    paint(mid,'M90 41L209 67L193 130L75 105Z');
    oval(sun,119,67,17);
    paint(pine,'M77 96L123 80L131 92L157 78L201 100L193 130L75 105Z');
    paint(ink,'M94 82L233 53L256 142L116 169Z');
    paint(paper,'M94 82L233 53L254 136L115 164Z');
    paint(haze,'M94 82L179 119L233 53Z');
    paint(paper,'M94 82L178 112L233 53Z');
    paint(sun,'M212 104L235 100L241 125L218 130Z');
    flower(226,115,paper);
    paint(mid,'M128 133l38-8m-35 16 47-10M125 90l21-5',2);
    oval(pine,178,112,12);oval(sun,178,112,8);
  }else if(motif===6){
    // Mountain snow globe.
    oval(ink,161,92,70);
    oval(paper,161,90,68);
    oval(mid,161,90,62);
    oval(sun,179,67,20);
    paint(pine,'M101 106L142 53L170 95L187 81L222 103Q207 155 158 152Q117 150 101 106Z');
    paint(paper,'M122 79L142 53L160 80L146 74L140 83L134 74Z');
    paint(paper,'M102 108Q129 119 159 109T219 111Q196 156 157 151T102 108Z');
    tree(187,121,52,ink);tree(201,119,33,ink);tree(132,126,40,pine);
    paint(paper,'M110 80Q115 59 131 48',5);
    for(const [x,y] of [[151,50],[119,94],[171,91],[201,68],[148,98],[207,86]])oval(paper,x,y,2.5);
    paint(ink,'M112 137H210L220 164H102Z');
    paint(sun,'M116 137H205L210 156H110Z');
    paint(ink,'M116 137H205',4);
    paint(paper,'M129 147H180',3);
  }else if(motif===7){
    // Folded paper crane.
    paint(ink,'M42 63L81 47L135 104L161 29L185 103L273 60L187 145L141 160L76 67Z');
    paint(paper,'M42 63L81 47L133 100L160 28L183 101L273 60L180 135L141 156L76 66Z');
    paint(sun,'M42 63L81 47L77 59ZM81 47L116 128L139 113ZM161 28L182 102L210 99L153 123Z');
    paint(haze,'M77 59L82 48L116 128L141 156ZM160 28L134 103L157 120ZM272 61L151 126L196 119Z');
    paint(paper,'M98 89L229 106L140 156Z');
    paint(mid,'M98 89L170 119L140 156Z');
    paint(sun,'M169 119L229 106L140 156Z');
    paint(ink,'M77 59L115 123L140 156L171 120',2);
  }else if(motif===8){
    // Folding fan with lacquer ribs.
    paint(ink,'M49 96Q160-41 271 96L160 164Z');
    paint(paper,'M48 91Q160-42 272 91L160 164Z');
    paint(sun,'M48 91Q160-42 272 91L260 99Q160-14 60 99Z');
    paint(haze,'M160 164L73 83L84 70ZM160 164L114 51L129 45ZM160 164L160 40L177 42ZM160 164L207 52L223 59ZM160 164L247 82L259 98Z');
    paint(pine,'M102 126Q160 64 218 126L160 164Z');
    for(const [x,y] of [[51,94],[76,70],[102,53],[131,43],[160,40],[189,43],[218,53],[244,70],[269,94]])
      paint(ink,'M160 164L'+Math.round(80+x/2)+' '+Math.round(82+y/2),3);
    flower(127,73,sun);flower(151,58,sun);flower(197,83,sun);
    paint(ink,'M51 94L160 164L269 94',6);
    paint(ink,'M160 164Q187 181 213 159',2);
    oval(sun,160,163,5);oval(paper,160,163,2);
    paint(sun,'M212 156L236 141L242 155L214 162Z');
  }else{
    // Linen-bound pocket album with a miniature landscape.
    paint(ink,'M84 46L202 24L232 152L114 173Q93 173 91 156L66 72Q63 57 84 46Z');
    paint(paper,'M83 48L202 30L231 148L113 168Q96 171 95 160L69 68Z');
    paint(pine,'M80 41L200 21L226 134L106 156Q90 159 92 166L66 65Q64 46 80 41Z');
    paint(sun,'M90 39L101 37L129 152L117 155Z');
    paint(paper,'M114 59L185 46L199 110L130 123Z');
    paint(haze,'M121 64L180 53L190 100L132 111Z');
    oval(sun,139,78,9);
    paint(mid,'M130 103L153 81L163 87L174 74L188 90L190 100L132 111Z');
    paint(paper,'M146 88L153 81L160 86L154 86L151 90Z');
    paint(ink,'M139 158L217 144',2);
    paint(sun,'M185 150L203 147L213 176L201 172L195 181Z');
    paint(paper,'M151 131L186 125',3);
  }
  sparkle(53,38);sparkle(264,108);
}
