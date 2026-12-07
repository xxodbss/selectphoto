"use client";

import { useOptimistic, useState, useTransition } from "react";
import { ui } from "@/lib/ui";
import { setSimilarEnabled } from "./actions";

// 유사 컷 찾기 스위치 (앨범마다, 기본 꺼짐)
// 무료 AI는 보낸 사진을 기록·학습에 쓸 수 있어서, 모델 동의를 받은 앨범만 켜게 한다
export function SimilarToggle({ albumId, enabled }: { albumId: string; enabled: boolean }) {
  const [on, setOn] = useOptimistic(enabled);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    setError(null);
    startTransition(async () => {
      setOn(!on);
      const result = await setSimilarEnabled(albumId, !on);
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className={`flex items-start justify-between gap-4 border-y ${ui.divider} py-3`}>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-semibold">유사 컷 찾기</span>
        <span className={`text-xs leading-5 ${ui.muted}`}>
          모델이 5점을 주면 앞뒤 사진의 썸네일(480px)을 외부 AI에 보내 비슷한 컷을 찾아요. 모델에게 동의를 받은
          앨범만 켜 주세요.
        </span>
        {error && <span className={ui.error}>{error}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="유사 컷 찾기"
        disabled={pending}
        onClick={toggle}
        className={`relative mt-0.5 h-7 w-12 flex-none rounded-full transition-colors ${
          on ? "bg-zinc-100" : "border border-zinc-500 bg-black/20"
        }`}
      >
        <span
          className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full transition-all ${
            on ? "left-6 bg-zinc-900" : "left-1 bg-zinc-400"
          }`}
        />
      </button>
    </div>
  );
}
