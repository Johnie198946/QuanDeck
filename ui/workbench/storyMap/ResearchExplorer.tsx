import './research-explorer.css';

const sheet = new URL('./art/field-researcher.webp',import.meta.url).href;

// The four frames share the same scale and boot baseline; motion only changes
// which frame is visible, so the traveler stays planted on the route.
export function ResearchExplorer() {
  return <g aria-hidden="true" pointerEvents="none">
    <ellipse cy="1" rx="11.5" ry="3.1" fill="#493f2f" opacity=".24"/>
    <g className="qs-story-idle">
      <svg x="-20.5" y="-55.5" width="41" height="57" viewBox="0 0 164 228" overflow="hidden">
        <image className="qs-researcher-sheet" href={sheet} width="656" height="228"/>
      </svg>
    </g>
  </g>;
}
