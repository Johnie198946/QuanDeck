/** Shared by project creation, plan review and choices. */
export function PlanIllustration(){
  return <svg viewBox="0 0 172 76" className="qo-landscape" aria-hidden="true" fill="none">
    <circle cx="113" cy="32" r="20" fill="var(--qd-violet-mist)"/>
    <path d="M1 67Q35 21 77 45Q98 56 117 41Q148 26 171 67Z" fill="var(--qd-blue-mist)"/>
    <path d="M2 67Q32 51 80 58Q108 60 138 52Q158 49 171 67Z" fill="var(--qd-blue-light)"/>
    <path className="qo-trail" pathLength="1" d="M62 68C77 60 110 67 92 59S105 54 112 48" stroke="white" strokeWidth="3.5"/>
    <g stroke="var(--qd-blue-deep)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 53Q35 31 57 37M5 67H169M55 48V12M144 58V43M28 65V53"/>
      <path className="qo-flag" d="m56 12 20 6-20 6Z" fill="var(--qd-violet-light)"/>
      <path d="m144 30-9 19h18ZM28 44l-7 13h14Z" fill="var(--qd-blue-light)"/>
      <path className="qo-bird is-near" d="M78 24q4-1 6 3q2-5 6-4"/>
      <path className="qo-bird is-far" d="M138 12q4-1 6 3q2-5 6-4"/>
    </g>
  </svg>;
}
