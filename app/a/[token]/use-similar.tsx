"use client";

import { useRef, useState } from "react";

// 5점을 누른 사진(기준)에 대한 에이전트 진행 상황
// checking: 찾는 중 / found: 후보 있음(ids = 보여줄 순서대로) / none: 후보 없음(잠깐 보여주고 사라짐)
export type SimilarState =
  | { baseId: string; phase: "checking" }
  | { baseId: string; phase: "found"; ids: string[] }
  | { baseId: string; phase: "none" };

const NONE_MS = 2000; // '비슷한 컷이 없어요'를 보여주는 시간

// 유사 컷 에이전트: 모델이 5점을 누르면 서버(/api/similar)에 같은 장면의 앞뒤 사진을 묻는다
// 누르자마자 '찾는 중'을 보여주고, 결과가 오면 배너 또는 '없어요'로 바꾼다
// AI 오류·한도·인터넷 오류면 조용히 사라진다 (수동 비교는 그대로)
export function useSimilar(token: string, enabled: boolean) {
  const [state, setState] = useState<SimilarState | null>(null);
  const latest = useRef<string | null>(null); // 마지막으로 5점을 누른 사진 (늦게 온 옛 응답은 버림)
  const noneTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function clear() {
    latest.current = null;
    clearTimeout(noneTimer.current);
    setState(null);
  }

  async function check(photoId: string) {
    if (!enabled) return;
    clearTimeout(noneTimer.current);
    latest.current = photoId;
    setState({ baseId: photoId, phase: "checking" });
    let json: { status?: string; candidates?: { id: string }[] } | null = null;
    try {
      const r = await fetch("/api/similar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, photoId }),
      });
      json = await r.json();
    } catch {
      // 인터넷 오류: 아래에서 조용히 사라진다
    }
    if (latest.current !== photoId) return; // 그새 다른 사진으로 넘어갔거나 다시 눌렀다
    const ids = (json?.candidates ?? []).map((c) => c.id);
    if (json?.status === "found" && ids.length > 0) {
      setState({ baseId: photoId, phase: "found", ids });
    } else if (json?.status === "none") {
      setState({ baseId: photoId, phase: "none" });
      noneTimer.current = setTimeout(() => {
        if (latest.current === photoId) clear();
      }, NONE_MS);
    } else {
      clear();
    }
  }

  return { state, check, clear };
}

// 사진 아래쪽 알약: 찾는 중 → 유사 컷 N장 발견 · 비교하기 / 비슷한 컷이 없어요 (댓글 남길 곳 안내와 같은 모양)
export function SimilarPill({
  phase,
  count,
  onCompare,
  onDismiss,
}: {
  phase: SimilarState["phase"];
  count: number;
  onCompare: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
      <div
        role="status"
        className={`pointer-events-auto flex items-center gap-2 rounded-full bg-black/75 py-1.5 text-sm text-white ${
          phase === "found" ? "pl-4 pr-1.5" : "px-4"
        }`}
      >
        {phase === "checking" && (
          <>
            <span
              aria-hidden
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-500 border-t-zinc-100"
            />
            비슷한 컷 찾는 중…
          </>
        )}
        {phase === "none" && "비슷한 컷이 없어요"}
        {phase === "found" && (
          <>
            유사 컷 {count}장 발견
            <button
              type="button"
              onClick={onCompare}
              className="rounded-full bg-zinc-100 px-3 py-0.5 text-xs font-semibold text-zinc-900"
            >
              비교하기
            </button>
            <button type="button" aria-label="배너 닫기" onClick={onDismiss} className="px-1.5 text-zinc-400">
              ✕
            </button>
          </>
        )}
      </div>
    </div>
  );
}
