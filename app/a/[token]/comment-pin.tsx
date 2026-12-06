// 사진 위치 댓글의 핀과 말풍선 아이콘 — 모델 화면(필름스트립)과 작가 화면(크게 보기)이 같이 쓴다

// 사진 위 댓글 핀: 사진을 확대해도 크기는 그대로 (--inv-scale)
export function CommentPin({
  x,
  y,
  label,
  active,
  onClick,
}: {
  x: number;
  y: number;
  label: string;
  active: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label === "+" ? "새 댓글 위치" : `댓글 ${label}`}
      onClick={(e) => {
        e.stopPropagation(); // 남길 곳을 고르는 중이어도 핀을 누른 건 새 위치가 아니게 (작가 화면: 크게 보기가 닫히지 않게)
        onClick?.();
      }}
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        transform: "translate(-50%, -50%) scale(var(--inv-scale, 1))",
      }}
      className={`pointer-events-auto absolute flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold shadow-[0_0_0_1px_rgba(0,0,0,0.4)] ${
        active ? "bg-zinc-100 text-zinc-900" : "bg-black/60 text-white"
      }`}
    >
      {label}
    </button>
  );
}

// 말풍선 (댓글)
export function CommentIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path
        d="M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5V11H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}
