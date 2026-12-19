/** 与 HTML 稿共用开口 Q 的轮廓。标志使用品牌色，字标沿用所在表面的文字色。 */
export function QuanDeckMark({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={(size * 112) / 98}
      height={size}
      viewBox="0 0 112 98"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="qd-mark"
    >
      <path fill="var(--qd-brand)" d="M0 40.4V34C0 15.2 15.2 0 34 0H66C84.8 0 100 15.2 100 34V55C100 62 98 69 93 75L109.6 92.6C111 94.1 110 96.4 108 96.4H86.2L76 87.6Q71 89 66 89H34C15.2 89 0 73.8 0 55V48.6H25.6V54.5C25.6 62.8 32.3 69.5 40.6 69.5H61.4C69.7 69.5 76.4 62.8 76.4 54.5V35C76.4 26.7 69.7 20 61.4 20H40.6C32.3 20 25.6 26.7 25.6 35V40.4Z" />
    </svg>
  );
}

export function QuanDeckLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="qd-logo" aria-label="QuanDeck">
      <QuanDeckMark size={24} />
      {!compact && <span className="qd-wordmark">QuanDeck</span>}
    </span>
  );
}
