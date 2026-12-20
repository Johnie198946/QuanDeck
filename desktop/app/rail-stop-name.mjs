// Station names used by MLIT, not terminal coordinates or flight numbers.
// https://www.narita-airport.jp/ja/access/train/
// The two rail stations serve different terminals. Accept complete station
// labels only. T3 is walked to from the T2 station, not a third rail stop.
const narita=/成田(?:国际|国際|國際)?(?:空港|机场|機場)/;
export const terminalDescription=label=>narita.test(label)&&/(?:航站[楼樓]|ターミナル)/.test(label);
export function terminalStation(label){
  if(typeof label!=='string'||label.length>44||/[\r\n\t]/.test(label))return;
  const raw=label.normalize('NFKC').trim().replace(/ +/g,'');
  const building=raw.match(/^(JR|京成)?(?:成田)?空港第2ビル駅(?:\(第2(?:・第3)?ターミナル\))?$/i);
  if(building)return {name:'空港第2ビル',operator:building[1]?.toUpperCase()||''};
  const match=raw.match(/^(JR|京成)?成田(?:国际|国際|國際)?(?:机场|機場|空港)(.*)$/i);
  if(!match)return;
  const tail=match[2],operator=match[1]?.toUpperCase()||'';
  const terminal=tail.match(/^[駅站]\(([^()]+)\)$/)?.[1]??tail.match(/^([^()]+)[駅站]$/)?.[1];
  const code=terminal?.replace(/一/g,'1').replace(/二/g,'2').replace(/三/g,'3');
  const first=/^[站駅]$/.test(tail)||/^(?:T1|第?1(?:航站[楼樓]|ターミナル))$/i.test(code||'');
  const second=/^(?:T2|第?2(?:[・、]第?3)?(?:航站[楼樓]|ターミナル|ビル))$/i.test(code||'');
  if(!first&&(!second||/^[駅站]/.test(tail)))return;
  return {name:first?'成田空港':'空港第2ビル',operator};
}

export function validTrainStop(label){
  if(typeof label!=='string')return false;
  if(terminalStation(label))return true;
  if(narita.test(label))return false;
  return /^[一-鿿々ヶぁ-んァ-ヶー0-9０-９]{1,22}[駅站]$/u.test(label);
}

const token=/^(?:JR\s*)?[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーヶ・]{1,32}[站駅]$/iu;
const names={'东':'東','见':'見','宫':'宮','桥':'橋','县':'県','汤':'湯','庄':'荘','泷':'滝','驿':'駅','泽':'沢','岛':'島','滨':'浜','广':'広','线':'線','户':'戸','后':'後','关':'関','冈':'岡','长':'長','银':'銀','铁':'鉄','难':'難'};
export function railStationQuery(label){
  if(typeof label!=='string'||label.length>44||/[\r\n\t]/.test(label))return;
  const raw=label.normalize('NFKC').trim();
  const airport=terminalStation(raw);
  if(airport){
    const {name,operator}=airport;
    const company=operator==='京成'?/^京成電鉄$/:operator==='JR'?/^東日本旅客鉄道$/:undefined;
    return {key:name,plain:name,company};
  }
  if(!token.test(raw)||narita.test(raw))return;
  const key=raw.replace(/\s/g,'').replace(/^jr/i,'JR').slice(0,-1)
    .replace(/[东见宫桥县汤庄泷驿泽岛滨广线户后关冈长银铁难]/g,c=>names[c]);
  if(/^JR/.test(key))return {key,plain:key.slice(2),company:/^(?:北海道|東日本|東海|西日本|四国|九州)旅客鉄道$/};
  if(/^東京(?:地下鉄|地鉄|メトロ)/.test(key))
    return {key,plain:key.replace(/^東京(?:地下鉄|地鉄|メトロ)/,''),company:/^東京地下鉄$/};
  return {key,plain:key};
}
