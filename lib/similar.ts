// 유사 컷 에이전트: 5점 사진과 같은 장면의 앞뒤 사진을 찾는다 (서버에서만 씀, 키가 브라우저로 가지 않게)
import "server-only";
import { photoUrl } from "@/lib/photos";

export const DECIDER_MODEL = process.env.DECIDER_MODEL ?? "perplexity/pplx-decider-v1.3:free";
const ENDPOINT = "https://openrouter.ai/api/alpha/decisions";

const NEIGHBORS_EACH_SIDE = 3; // 앞뒤 3장씩
const MAX_GAP_MS = 2 * 60 * 1000; // 2분 넘게 떨어진 사진은 같은 장면이 아니라고 봄
export const SAME_SCENE_THRESHOLD = 0.7; // 장소×자세가 이 이상이면 같은 장면 (docs/decider-test.md)

export type NeighborPhoto = { id: string; thumb_path: string; taken_at: string | null };
export type Candidate = { id: string; score: number; place: number; pose: number };

// 앞뒤 사진 고르기: photos는 촬영 시간순(sort_order). 촬영 시간이 없으면 시간 규칙 없이 넣는다
export function pickNeighbors<T extends NeighborPhoto>(photos: T[], baseIndex: number): T[] {
  const base = photos[baseIndex];
  const baseTime = base.taken_at ? Date.parse(base.taken_at) : null;
  const near: T[] = [];
  for (let d = -NEIGHBORS_EACH_SIDE; d <= NEIGHBORS_EACH_SIDE; d++) {
    const p = photos[baseIndex + d];
    if (d === 0 || !p) continue;
    const t = p.taken_at ? Date.parse(p.taken_at) : null;
    if (baseTime !== null && t !== null && Math.abs(t - baseTime) > MAX_GAP_MS) continue;
    near.push(p);
  }
  return near;
}

async function toDataUrl(path: string) {
  const r = await fetch(photoUrl(path));
  if (!r.ok) throw new Error(`썸네일 못 받음 ${r.status}`);
  return `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
}

// 기준 사진(1번)과 n번 사진에 묻는 질문 두 개 — 12/06·12/07 시험과 같은 문장
function pairQuestions(n: number) {
  return {
    [`place_${n}`]: {
      type: "noul",
      instructions: `이 앨범은 처음부터 끝까지 같은 사람이 같은 옷을 입고 찍었다. 그래서 인물과 옷은 판단 근거가 아니다. 사진 1와 사진 ${n}의 배경이 같은 장소인가? 같은 벽, 같은 건물, 같은 나무나 골목이 보이면 '예', 배경의 장소가 다르면 '아니오'. 다른 번호의 사진은 보지 않는다.`,
      criteria: { true: "배경이 같은 장소다", false: "배경이 다른 장소다" },
    },
    [`pose_${n}`]: {
      type: "noul",
      instructions: `사진 1와 사진 ${n}에서 인물의 자세(서 있음, 앉아 있음, 쪼그려 앉음, 손 위치)가 거의 같은가? 표정이나 고개 각도만 조금 다르면 '예'. 다른 번호의 사진은 보지 않는다.`,
      criteria: { true: "자세가 거의 같다", false: "자세가 다르다" },
    },
  };
}

// AI에 한 번만 묻고, 앞뒤 사진마다 점수(장소×자세)를 돌려준다. 실패하면 오류를 던진다
export async function scoreNeighbors(base: NeighborPhoto, neighbors: NeighborPhoto[]): Promise<Candidate[]> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY 없음");

  const images = await Promise.all([base, ...neighbors].map((p) => toDataUrl(p.thumb_path)));
  const state: unknown[] = [];
  images.forEach((url, i) => state.push(`사진 ${i + 1}:`, { type: "image_url", image_url: { url } }));
  const questions = Object.assign({}, ...neighbors.map((_, i) => pairQuestions(i + 2)));

  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: DECIDER_MODEL, state, questions }),
    signal: AbortSignal.timeout(20_000), // 무료 모델이 멈추면 배너 없이 끝내게
  });
  const json = await r.json().catch(() => null);
  if (!r.ok || !json?.answers) {
    throw new Error(`Decider ${r.status} ${JSON.stringify(json?.error ?? "").slice(0, 200)}`);
  }

  const scored: Candidate[] = [];
  neighbors.forEach((p, i) => {
    const place = json.answers[`place_${i + 2}`]?.noul;
    const pose = json.answers[`pose_${i + 2}`]?.noul;
    if (typeof place === "number" && typeof pose === "number") {
      scored.push({ id: p.id, score: place * pose, place, pose });
    }
  });
  return scored;
}

// 같은 장면인 후보만, 점수 높은 순으로 (덜 비슷한 사진은 억지로 추천하지 않는다)
export function sameSceneOnly(scored: Candidate[]) {
  return scored.filter((c) => c.score >= SAME_SCENE_THRESHOLD).sort((a, b) => b.score - a.score);
}
