import './research-explorer.css';

const binocularSheet = new URL('./art/field-researcher-binoculars.png',import.meta.url).href;
const sheet = new URL('./art/field-researcher.webp',import.meta.url).href;

type GroundPoint = {x: number; y: number};
const stepLength = 15;
const strideLength = stepLength * 2;

export function explorerFootfalls(marker: SVGGElement) {
  const feet = Array.from(marker.querySelectorAll<SVGGElement>('[data-explorer-foot]'));
  const torso = marker.querySelector<SVGGElement>('[data-explorer-torso]');
  const legs = Array.from(marker.querySelectorAll<SVGPathElement>('[data-explorer-leg]'));

  return (groundAt: (distance: number) => GroundPoint, traveled: number, total: number, facing: number) => {
    const body = groundAt(traveled);
    const weight = Math.min(1, traveled / 6, (total - traveled) / 8);
    const bounce = Math.abs(Math.sin(traveled * Math.PI / stepLength)) * 1.8 * weight;
    torso?.setAttribute('transform', `rotate(${Math.sin(traveled * 2 * Math.PI / strideLength) * 2.4 * weight} 0 -13)`);
    feet.forEach((boot, index) => {
      const offset = index * stepLength;
      const sinceContact = ((traveled - offset) % strideLength + strideLength) % strideLength;
      const landing = traveled - sinceContact + 9;
      const swing = Math.max(0, (sinceContact - stepLength) / stepLength);
      const swingProgress = swing * swing * (3 - 2 * swing);
      // Keep this road position fixed during stance, then arc to the next contact.
      const plantedAt = groundAt(landing);
      const nextAt = groundAt(landing + strideLength);
      const hip = index === 0 ? -3 : 3;
      const lift = Math.sin(Math.PI * swing) * 6;
      const x = hip * (1 - weight) + ((plantedAt.x - body.x) + (nextAt.x - plantedAt.x) * swingProgress) * facing * weight;
      const y = 1 + index * 1.4 + bounce + ((plantedAt.y - body.y) + (nextAt.y - plantedAt.y) * swingProgress - lift) * weight;
      const kneeX = (hip + x) / 2 + (lift + 1) * .4;
      const kneeY = (-16 + y) / 2;
      const bend = `M${hip} -16 Q${kneeX} ${kneeY} ${x} ${y - 3}`;
      legs[index].setAttribute('d', bend);
      boot.setAttribute('transform', `translate(${x} ${y}) rotate(${-18 * Math.sin(Math.PI * swing) * weight})`);
      boot.dataset.contact = swing === 0 ? 'planted' : 'swing';
    });
    return bounce;
  };
}

function WalkingLeg({near}: {near?: boolean}) {
  return <g>
    <path data-explorer-leg="" fill="none" stroke={near ? 'var(--qd-blue-deep)' : 'var(--qd-violet-ink)'} strokeWidth="8.5" strokeLinecap="round"/>
    <g data-explorer-foot="">
      <path d="M-3 -5.5 Q-.3 -6.7 2.8 -4.9 L5.6 -3.9 Q7 -3.2 6.1 -1.2 Q3.9 .5 -3 -.3 Q-4.6 -.6 -4.1 -2.1Z"
        fill={near ? 'var(--qd-violet-light)' : 'var(--qd-violet)'} stroke="var(--qd-violet-ink)" strokeWidth="1.2"/>
      <path d="M-3 -.9 Q1.5 .1 5.3 -1.1" fill="none" stroke="var(--qd-violet-ink)" strokeWidth=".85"/>
    </g>
  </g>;
}

export function ResearchExplorer() {
  return <g aria-hidden="true" pointerEvents="none">
    <ellipse cy="1" rx="11.5" ry="3.1" fill="var(--qd-violet-ink)" opacity=".24"/>
    <g className="qs-story-idle">
      <svg x="-20.5" y="-55.5" width="41" height="57" viewBox="0 0 164 228" overflow="hidden">
        <image className="qs-researcher-sheet" href={sheet} width="656" height="228"/>
      </svg>
    </g>
    <g className="qs-story-binocular-pose">
      <svg x="-20.5" y="-55.5" width="41" height="57" viewBox="0 0 164 228" overflow="hidden">
        <image className="qs-researcher-binocular-sheet" href={binocularSheet} width="984" height="228"/>
      </svg>
    </g>
    <g className="qs-story-gait">
      <WalkingLeg/>
      <WalkingLeg near/>
      <g data-explorer-torso="">
        <svg x="-20.5" y="-55.5" width="41" height="43" viewBox="0 0 164 172" overflow="hidden">
          <image className="qs-researcher-torso" href={sheet} x="-164" width="656" height="228"/>
        </svg>
      </g>
    </g>
  </g>;
}
