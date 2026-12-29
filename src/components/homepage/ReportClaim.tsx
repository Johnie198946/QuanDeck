import {placeIcon} from '../../data/maps/placeSymbol';
import type {Claim, PlaceKind} from '../../data/reportBrief';
import {isPlace} from '../../data/reportBrief';
import type {ReportFact} from '../../data/workReport';
import {MediaRowButton} from '../ui/MediaRowButton';
import {Icon} from '../ui/Icon';
import inn from '../../assets/route-landmarks/machiya-inn.webp';
import station from '../../assets/route-landmarks/kyoto-station.webp';
import dining from '../../assets/route-landmarks/gion-shijo.webp';
import walk from '../../assets/route-landmarks/gion.webp';

export type OpenEvidence = (rows: ReportFact[], trigger: HTMLButtonElement, claim?: Claim) => void;
export const reportPlaceIcon=(kind:PlaceKind,title:string)=>placeIcon(kind==='play'?'游玩':kind,title);
const places = {
  hotel: {name: '酒店', art: inn},
  place: {name: '地点', art: station},
  food: {name: '餐厅', art: dining},
  play: {name: '玩乐', art: walk},
} as const satisfies Record<PlaceKind, {name: string; art: string}>;

export function InsightText({claim}: {claim: Claim}) {
  const {text, highlight, tone} = claim;
  const start = highlight ? text.indexOf(highlight) : -1;
  if (start < 0) return <>{text}</>;
  return <>{text.slice(0, start)}<strong data-answer-highlight={tone}>{highlight}</strong>{text.slice(start + highlight.length)}</>;
}

export function japanTravel(text: string) {
  return /日本|京都|大阪|嵐山|岚山|东京|北海道|奈良|神户|祇園|祇园|四条河原町/.test(text);
}

function placeStatus({text, tone, kind}: Claim) {
  if (/尚未预订|未预订|还没订|待预订/.test(text)) return '尚未预订';
  if (/待选店|未选店|店名待|未定店|待选餐厅/.test(text)) return '待选店';
  if (/预订成功|已预订|已订好/.test(text)) return '已预订';
  if (/未选择|未选定|尚待选择/.test(text)) return '待选择';
  if (/已选|选定|选择了/.test(text)) return '已选择';
  if (tone === 'amber') return '待核对';
  return kind === 'play' ? '可选' : '建议';
}

export function PlaceCard({claim, open}: {claim: Claim; open?: OpenEvidence}) {
  if (!isPlace(claim)) return null;
  const place = places[claim.kind];
  const icon=reportPlaceIcon(claim.kind,claim.title);
  const japanese = japanTravel(claim.rows.map(row => row.projectName + ' ' + row.title + ' ' + row.detail).join('\n'));
  const image = japanese ? <img alt="" src={place.art}/> : <span className="q-review-symbol"><Icon name={icon} size={20}/></span>;
  const body = <span><small><Icon name={icon} size={13}/>{place.name} · {placeStatus(claim)}</small><strong>{claim.title}</strong></span>;
  return open ? <MediaRowButton className="q-review-place" data-tone={claim.tone} thumbnail={image} trailing={<Icon name="chevron-right" size={13}/>}
    onClick={event => open(claim.rows, event.currentTarget, claim)}>{body}</MediaRowButton>
    : <div className="q-review-place" data-tone={claim.tone}>{image}{body}</div>;
}

export function ClaimDetail({claim, related}: {claim: Claim; related?: Claim[]}) {
  if (claim.quote) {
    const highlight = claim.quote.length <= 24 ? claim.quote : claim.quote.includes(claim.text) ? claim.text : '';
    return <div className="q-review-detail" data-tone={claim.tone}>
      <p><InsightText claim={{...claim, text:claim.quote, highlight}}/></p>
    </div>;
  }
  return <div className="q-review-detail" data-tone={claim.tone}>
    <small><Icon name={claim.kind === 'step' ? 'arrow-right' : 'ask-ai'} size={15}/>
      {claim.kind === 'step' ? '建议下一步' : 'Agent 概述'}</small>
    {isPlace(claim) && <PlaceCard claim={claim}/>}
    <p><InsightText claim={claim}/></p>
    {!isPlace(claim) && related?.filter(isPlace).slice(0, 4).map((place, i) => <PlaceCard claim={place} key={i}/>)}
  </div>;
}
