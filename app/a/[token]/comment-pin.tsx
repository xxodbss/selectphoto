// 사진 위치 댓글의 핀과 말풍선 아이콘 — 모델 화면(필름스트립)과 작가 화면(크게 보기)이 같이 쓴다

// 사진 위 댓글 핀: 평소엔 7px 흰 점(사진을 덜 가리게, 어두운 테두리로 밝은 곳에서도 보임), 누르면 번호가 보이는 20px 동그라미로 커진다
// 사진을 확대해도 크기는 그대로 (--inv-scale)
export function CommentPin({
  x,
  y,
  label,
  active,
  onClick,
}: {
  x: number;
  y: number;
  label: string; // 번호, 새로 남기는 자리는 "+"
  active: boolean; // 커진 상태
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label === "+" ? "새 댓글 위치" : `댓글 ${label}`}
      aria-pressed={label === "+" ? undefined : active}
      onClick={(e) => {
        e.stopPropagation(); // 남길 곳을 고르는 중이어도 핀을 누른 건 새 위치가 아니게 (작가 화면: 크게 보기가 닫히지 않게)
        onClick?.();
      }}
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        transform: "translate(-50%, -50%) scale(var(--inv-scale, 1))",
      }}
      // 보이는 점은 작아도 손가락으로 누르기 쉽게 누르는 칸은 28px
      className="pointer-events-auto absolute flex h-7 w-7 items-center justify-center"
    >
      <span
        className={`flex items-center justify-center rounded-full bg-zinc-100 font-semibold text-zinc-900 transition-all duration-150 ${
          active
            ? "h-5 w-5 border-2 border-white text-[10px] shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
            : "h-[7px] w-[7px] shadow-[0_0_0_1.5px_rgba(0,0,0,0.45),0_1px_3px_rgba(0,0,0,0.5)]"
        }`}
      >
        {active && label}
      </span>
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
