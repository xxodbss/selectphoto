// 유사 컷 에이전트: 5점 사진과 같은 장면의 앞뒤 사진을 찾는다 (서버에서만 씀, 키가 브라우저로 가지 않게)
import "server-only";
import { photoUrl } from "@/lib/photos";
import { askDecider, type DeciderQuestion } from "./decider";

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
function pairQuestions(n: number): Record<string, DeciderQuestion> {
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
  const images = await Promise.all([base, ...neighbors].map((p) => toDataUrl(p.thumb_path)));
  const state: unknown[] = [];
  images.forEach((url, i) => state.push(`사진 ${i + 1}:`, { type: "image_url", image_url: { url } }));
  const questions = Object.assign({}, ...neighbors.map((_, i) => pairQuestions(i + 2)));

  const answers = await askDecider(state, questions);

  const scored: Candidate[] = [];
  neighbors.forEach((p, i) => {
    const place = answers[`place_${i + 2}`]?.noul;
    const pose = answers[`pose_${i + 2}`]?.noul;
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

// 후보 순서 정하기 -----------------------------------------------------------
// 거의 같은 연속 컷은 물을 때마다 답이 바뀌어서(docs/decider-test.md 2번), 확률 차이가 작으면 순서를 바꾸지 않는다
const MIN_SPREAD = 0.1; // 가장 높은 후보와 가장 낮은 후보의 확률 차이가 이보다 작으면 '차이 없음'
const SAME_BUCKET = 0.05; // 확률이 이만큼 안쪽이면 같은 등급으로 보고 비슷한 순서를 따른다

// 취향 댓글로 묻는 문장
export function tasteInstruction(comments: string[]) {
  const quoted = comments.map((c) => `"${c}"`).join(", ");
  return `위 사진들은 같은 장면을 연달아 찍은 컷이다. 모델이 사진을 고르며 남긴 취향 댓글: ${quoted}. 이 취향에 가장 잘 맞는 사진은?`;
}

// 취향 댓글이 없을 때 모델에게 묻는 선택 기준 (완료 기준 4)
export type PickBasis = "expression" | "composition";
export const isPickBasis = (v: unknown): v is PickBasis => v === "expression" || v === "composition";

// 모델이 고른 기준으로 묻는 문장
export function basisInstruction(basis: PickBasis) {
  return basis === "expression"
    ? "위 사진들은 같은 장면을 연달아 찍은 컷이다. 모델은 표정을 기준으로 사진을 고르고 싶어 한다. 인물의 표정이 가장 자연스럽고 좋은 사진은?"
    : "위 사진들은 같은 장면을 연달아 찍은 컷이다. 모델은 구도를 기준으로 사진을 고르고 싶어 한다. 인물의 위치와 여백, 배경과의 균형이 가장 좋은 사진은?";
}

// 후보 사진들을 한 요청에 넣고 '가장 잘 맞는 사진'을 고르게 해서 사진마다 확률을 받는다
// 확률 차이가 작으면 null (순서를 바꿀 근거가 없음). 실패하면 오류를 던진다
export async function rankCandidates(photos: NeighborPhoto[], instruction: string): Promise<Map<string, number> | null> {
  const images = await Promise.all(photos.map((p) => toDataUrl(p.thumb_path)));
  const state: unknown[] = [];
  images.forEach((url, i) => state.push(`사진 ${i + 1}:`, { type: "image_url", image_url: { url } }));
  const criteria = Object.fromEntries(photos.map((_, i) => [`p${i + 1}`, `사진 ${i + 1}`]));

  const answers = await askDecider(state, { best: { type: "choice", instructions: instruction, criteria } }, 15_000);
  const probs = answers.best?.probabilities;
  if (!probs) throw new Error("보기별 확률 없음");

  const scores = new Map(photos.map((p, i) => [p.id, probs[`p${i + 1}`] ?? 0]));
  const values = [...scores.values()];
  if (Math.max(...values) - Math.min(...values) < MIN_SPREAD) return null;
  return scores;
}

// 확률이 높은 순, 확률이 거의 같으면 더 비슷한 순
export function orderByScores(candidates: Candidate[], scores: Map<string, number>) {
  const grade = (id: string) => Math.round((scores.get(id) ?? 0) / SAME_BUCKET);
  return [...candidates].sort((a, b) => grade(b.id) - grade(a.id) || b.score - a.score);
}
