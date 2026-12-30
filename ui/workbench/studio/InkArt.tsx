import './ink-motion.css';

// The five small pen-and-ink illustrations belong to the QuanDeck composer.
const art=[
  <svg width="60" height="46" viewBox="0 0 66 52" fill="none" aria-hidden="true"><g stroke="var(--qd-blue-ink)" strokeLinecap="round" strokeLinejoin="round">
      <path className="qds-ink-line" pathLength="1" d="M6 35c17-11 34-14 24-6-5 4-21 12-21 15 0 4 20-7 29-8" stroke="var(--qds-ink)" strokeWidth="2.45"/><g className="qds-ink-pen"><g transform="translate(33 38) rotate(-53)">
      <path d="M-2 0l10-4.9h29c3 0 3 9.8 0 9.8H8Z" fill="var(--qd-marker)" strokeWidth="1.8"/>
      <path d="M9-4.9l-3 9.1-8-4Z" fill="white" strokeWidth="1.4"/>
      <path d="M3-2.5 2 2-2 0Z" fill="#181a19"/>
      <path d="M32-4.9h5q4 0 4 4.9t-4 4.9h-5Z" fill="var(--qd-blue-ink)" strokeWidth="1.7"/>
      <path d="M29-4v8M12 1h14" strokeWidth="1.1"/></g></g></g>
      <path className="qds-ink-rule" pathLength="1" d="M5 47c8-3 27-5 40-3" stroke="var(--qds-pencil-line)" strokeWidth="3.3" strokeLinecap="round"/></svg>,
  <svg width="41" height="41" viewBox="0 0 42 42" fill="none" stroke="#252723" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path fill="#fff" d="M10 6h20a3 3 0 0 1 3 3v25H10Z"/>
      <path d="M9 10h4m-4 5h4m-4 5h4m-4 5h4m4-12h10m-10 5h6"/>
      <g className="qds-pencil"><path fill="var(--qd-violet-line)" d="m20 28 2-6L34 10l4 4-12 12Z"/>
      <path d="m23 22 3 3"/></g></svg>,
  <svg width="41" height="41" viewBox="0 0 42 42" fill="none" stroke="#252723" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path fill="#fff" d="M8 34V5h20l6 6v23Z"/>
      <path d="M27 5v7h7M13 12h7m-7 4h4"/>
      <g fill="var(--qd-violet-line)" className="qds-ink-bars"><path d="M13 29v-5h4v5z"/><path d="M20 29V18h4v11z"/><path d="M27 29v-7h4v7z"/></g></svg>,
  <svg width="41" height="41" viewBox="0 0 42 42" fill="none" stroke="#252723" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path fill="white" d="M4 12 15 8l11 5 11-4v22l-11 4-11-5-11 4Z"/>
      <path d="M15 8v22m11-17v22" stroke="var(--qd-violet-mist)"/>
      <path className="qds-ink-route" d="M8 26q5-5 11-2t9-6" strokeDasharray="2 3"/>
      <g className="qds-ink-pin"><path fill="var(--qd-violet-line)" d="M26 21c-4-4-7-7-7-11a7 7 0 1 1 14 0c0 4-4 8-7 11Z"/><circle cx="26" cy="10" r="2.4" fill="white"/></g></svg>,
  <svg width="41" height="41" viewBox="0 0 42 42" fill="none" stroke="#252723" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M21 29v5m-8 2 8-4 8 4"/><rect x="6" y="7" width="30" height="21" rx="2" fill="#fff"/>
      <path d="M4 7h34M11 15h5m-5 5h4"/>
      <path fill="var(--qd-violet-line)" d="M25 12a6 6 0 1 0 6 6h-6Z"/>
      <path className="qds-ink-slice" d="M28 10v5h5a5 5 0 0 0-5-5Z"/></svg>
];
export function InkArt({index=0}:{index?:number}){return art[index]??null}
