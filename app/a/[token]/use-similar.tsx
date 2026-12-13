"use client";

import { useRef, useState } from "react";

// 무엇으로 찾기 시작했는지: rating = 5점을 누름(찾으면 배너), button = AI 비교 버튼(찾으면 바로 비교 화면)
export type SimilarVia = "rating" | "button";

// 취향 댓글이 없을 때 모델에게 묻는 선택 기준 (서버 lib/similar.ts와 같음)
export type PickBasis = "expression" | "composition";
const BASIS_LABEL: Record<PickBasis, string> = { expression: "표정", composition: "구도" };
const BASIS_GOOD: Record<PickBasis, string> = { expression: "표정이 좋은", composition: "구도가 좋은" };

// 후보 순서를 무엇으로 정했는지: taste = 취향 댓글, basis = 모델이 고른 기준, ask = 기준을 물어야 함, similar = 비슷한 순서 그대로
export type SimilarOrder = "similar" | "taste" | "basis" | "ask";

// 에이전트가 찾은 후보: ids = 보여줄 순서대로, taste = 순서에 쓴 취향 댓글, basis = 순서에 쓴 기준
export type SimilarFound = { ids: string[]; order: SimilarOrder; taste: string[]; basis: PickBasis | null };

type SimilarReply = {
  status?: string;
  candidates?: { id: string }[];
  order?: SimilarOrder;
  taste?: string[];
  basis?: PickBasis | null;
};

// 서버에 묻기 (basis를 보내면 앨범에 저장하고 그 기준으로 순서를 정해 준다). 인터넷 오류면 null
async function askServer(token: string, photoId: string, basis?: PickBasis): Promise<SimilarReply | null> {
  try {
    const r = await fetch("/api/similar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, photoId, basis }),
    });
    return await r.json();
  } catch {
    return null;
  }
}

function toFound(json: SimilarReply | null): SimilarFound | null {
  const ids = (json?.candidates ?? []).map((c) => c.id);
  if (json?.status !== "found" || ids.length === 0) return null;
  return { ids, order: json.order ?? "similar", taste: json.taste ?? [], basis: json.basis ?? null };
}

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
    const json = await askServer(token, photoId); // 인터넷 오류면 null → 아래에서 '찾을 수 없어요'
    if (seq.current !== my) return null;
    const found = toFound(json);
    if (found) {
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

  // 비교 화면에서 모델이 기준(표정·구도)을 고르면: 저장하고 그 기준으로 정한 후보 순서를 받는다. 실패하면 null
  async function rankBy(photoId: string, basis: PickBasis): Promise<SimilarFound | null> {
    return toFound(await askServer(token, photoId, basis));
  }

  return { state, check, clear, rankBy };
}

// 유사 컷 비교 화면 위의 한 줄: 에이전트가 무엇으로 순서를 정했는지, 또는 기준 묻기
export function AgentOrderNote({
  order,
  taste,
  basis,
  asking,
  failed,
  onAnswer,
}: {
  order: SimilarOrder;
  taste: string[];
  basis: PickBasis | null;
  asking: PickBasis | null; // 모델이 고른 기준으로 정하는 중
  failed: boolean;
  onAnswer: (basis: PickBasis) => void;
}) {
  const line = "px-4 pb-1.5 text-xs text-zinc-400";
  if (asking) {
    return (
      <p className={`flex items-center gap-2 ${line}`}>
        <span
          aria-hidden
          className="h-3 w-3 animate-spin rounded-full border-2 border-zinc-500 border-t-zinc-100"
        />
        {BASIS_GOOD[asking]} 순서로 정하는 중…
      </p>
    );
  }
  if (failed) return <p className={line}>지금은 순서를 정할 수 없어요</p>;
  if (order === "ask") {
    // 취향 댓글이 없어서 무엇을 먼저 보여줄지 모를 때 (완료 기준 4)
    return (
      <div className="flex items-center gap-2 px-4 pb-2 text-xs">
        <span className="min-w-0 flex-1 truncate text-zinc-300">어떤 사진을 먼저 볼까요?</span>
        {(["expression", "composition"] as const).map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => onAnswer(b)}
            className="flex-none rounded-full bg-zinc-100 px-3 py-1.5 font-semibold text-zinc-900"
          >
            {BASIS_GOOD[b]} 순
          </button>
        ))}
      </div>
    );
  }
  // 에이전트가 어떤 취향 댓글을 보고 순서를 정했는지 (길면 잘려도 앞부분 설명은 보이게)
  if (order === "taste" && taste.length > 0) {
    return <p className={`truncate ${line}`}>취향에 맞춘 순서 · ‘{taste.join("’, ‘")}’</p>;
  }
  if (order === "basis" && basis) {
    return <p className={line}>{BASIS_GOOD[basis]} 순서</p>;
  }
  // 기준으로 물었지만 사진끼리 차이가 작아 순서를 안 바꿈
  if (basis) {
    return <p className={line}>{BASIS_LABEL[basis]} 차이가 거의 없어 비슷한 순서 그대로예요</p>;
  }
  return null;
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
