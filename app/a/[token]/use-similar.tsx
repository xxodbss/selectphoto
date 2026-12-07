"use client";

import { useRef, useState } from "react";

// 유사 컷 배너: 5점을 준 사진(기준)과 에이전트가 찾은 후보(보여줄 순서대로)
export type SimilarFound = { baseId: string; ids: string[] };

// 유사 컷 에이전트: 모델이 5점을 주면 서버(/api/similar)에 같은 장면의 앞뒤 사진을 묻는다
// 후보가 있을 때만 배너를 띄우고, AI 오류·한도·인터넷 오류면 아무것도 안 보여준다 (수동 비교는 그대로)
export function useSimilar(token: string, enabled: boolean) {
  const [found, setFound] = useState<SimilarFound | null>(null);
  const latest = useRef<string | null>(null); // 마지막으로 5점을 준 사진 (늦게 온 옛 응답은 버림)

  async function check(photoId: string) {
    if (!enabled) return;
    latest.current = photoId;
    setFound(null); // 배너는 한 번에 하나만
    try {
      const r = await fetch("/api/similar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, photoId }),
      });
      const json = await r.json();
      if (latest.current !== photoId) return;
      const ids: string[] = (json.candidates ?? []).map((c: { id: string }) => c.id);
      if (json.status === "found" && ids.length > 0) setFound({ baseId: photoId, ids });
    } catch {
      // 인터넷 오류: 배너 없이 넘어간다
    }
  }

  return { found, check, dismiss: () => setFound(null) };
}

// 사진 아래쪽에 뜨는 배너 (댓글 남길 곳 안내와 같은 모양)
export function SimilarBanner({ count, onCompare, onDismiss }: { count: number; onCompare: () => void; onDismiss: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
      <div
        role="status"
        className="pointer-events-auto flex items-center gap-2 rounded-full bg-black/75 py-1.5 pl-4 pr-1.5 text-sm text-white"
      >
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
      </div>
    </div>
  );
}
