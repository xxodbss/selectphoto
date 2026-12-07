"use client";

import { useRef, useState } from "react";

// 무엇으로 찾기 시작했는지: rating = 5점을 누름(찾으면 배너), button = AI 비교 버튼(찾으면 바로 비교 화면)
export type SimilarVia = "rating" | "button";

// 에이전트가 찾은 후보: ids = 보여줄 순서대로, taste = 순서를 정할 때 쓴 취향 댓글 (안 썼으면 빈 배열)
export type SimilarFound = { ids: string[]; taste: string[] };

// 기준 사진에 대한 에이전트 진행 상황
// checking: 찾는 중 / found: 후보 있음 / none: 후보 없음 / error: AI·인터넷 오류 (none·error는 잠깐 보여주고 사라짐)
export type SimilarState =
  | { baseId: string; via: SimilarVia; phase: "checking" }
  | ({ baseId: string; via: SimilarVia; phase: "found" } & SimilarFound)
  | { baseId: string; via: SimilarVia; phase: "none" | "error" };

const NOTICE_MS = 2000; // '없어요'·'찾을 수 없어요'를 보여주는 시간

// 유사 컷 에이전트: 서버(/api/similar)에 기준 사진과 같은 장면의 앞뒤 사진을 묻는다
// 누르자마자 '찾는 중'을 보여주고, 결과가 오면 배너(5점) 또는 후보 목록(버튼), '없어요', '찾을 수 없어요'로 바꾼다
export function useSimilar(token: string, enabled: boolean) {
  const [state, setState] = useState<SimilarState | null>(null);
  const seq = useRef(0); // 요청 번호: 그새 다른 사진으로 넘어갔거나 다시 물었으면 늦게 온 옛 응답은 버린다
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function clear() {
    seq.current++;
    clearTimeout(noticeTimer.current);
    setState(null);
  }

  // 버튼으로 물었고 후보가 있으면 후보를 돌려준다 (부른 쪽이 바로 비교 화면을 연다)
  async function check(photoId: string, via: SimilarVia): Promise<SimilarFound | null> {
    if (!enabled) return null;
    clearTimeout(noticeTimer.current);
    const my = ++seq.current;
    setState({ baseId: photoId, via, phase: "checking" });
    let json: { status?: string; candidates?: { id: string }[]; taste?: string[] } | null = null;
    try {
      const r = await fetch("/api/similar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, photoId }),
      });
      json = await r.json();
    } catch {
      // 인터넷 오류: 아래에서 '찾을 수 없어요'
    }
    if (seq.current !== my) return null;
    const ids = (json?.candidates ?? []).map((c) => c.id);
    if (json?.status === "found" && ids.length > 0) {
      const found = { ids, taste: json.taste ?? [] };
      if (via === "button") {
        setState(null);
        return found;
      }
      setState({ baseId: photoId, via, phase: "found", ...found });
      return null;
    }
    setState({ baseId: photoId, via, phase: json?.status === "none" ? "none" : "error" });
    noticeTimer.current = setTimeout(() => {
      if (seq.current === my) clear();
    }, NOTICE_MS);
    return null;
  }

  return { state, check, clear };
}

// 사진 아래쪽 알약: 찾는 중 → 유사 컷 N장 발견 · 비교하기 / 비슷한 컷이 없어요 / 지금은 찾을 수 없어요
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
        {phase === "error" && "지금은 찾을 수 없어요"}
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
