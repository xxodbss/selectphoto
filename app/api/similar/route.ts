// 유사 컷 찾기: 모델이 5점을 주거나 AI 비교 버튼을 누르면 모델 화면이 부른다
// 요청 { token, photoId, basis? } → 응답 { status, candidates: [{ id, score }], order, taste, basis }
// status: found(후보 있음) / none(후보 없음) / off(작가가 안 켬) / error(AI 오류 — 배너 없이 수동 비교만)
// 후보가 2장 이상일 때의 순서(order):
//   taste = 취향 댓글로 정함 (taste = 순서에 쓴 댓글)
//   basis = 모델이 고른 기준(표정·구도)으로 정함 — 취향 댓글이 없을 때
//   ask = 취향 댓글도 고른 기준도 없음 → 모델 화면이 기준을 묻는다 (완료 기준 4)
//   similar = 비슷한 순서 그대로 (차이가 작거나 AI 오류)
// basis를 함께 보내면(모델이 기준을 고름) 앨범에 저장하고 그 기준으로 순서를 정한다
import { classifyComment } from "@/lib/comment-kind";
import { DECIDER_MODEL } from "@/lib/decider";
import {
  basisInstruction,
  isPickBasis,
  orderByScores,
  pickNeighbors,
  rankCandidates,
  sameSceneOnly,
  scoreNeighbors,
  tasteInstruction,
  type Candidate,
  type PickBasis,
} from "@/lib/similar";
import { createPublicClient } from "@/lib/supabase/public";

export const maxDuration = 30;

const TASTE_LIMIT = 3; // 순서에 쓰는 취향 댓글: 앨범 전체에서 최근 3개
const CLASSIFY_LIMIT = 10; // 아직 종류를 모르는 댓글을 한 번에 나누는 최대 개수

type AlbumPhoto = {
  id: string;
  thumb_path: string;
  taken_at: string | null;
  similar: { checked_ids: string[]; results: Candidate[] } | null;
};
type Supabase = ReturnType<typeof createPublicClient>;
type Order = {
  ordered: Candidate[];
  order: "similar" | "taste" | "basis" | "ask";
  taste: string[];
  basis: PickBasis | null; // 순서를 정하려고 쓴 기준 (차이가 작아 순서를 안 바꿨어도 넣는다)
};

const reply = (status: string, o: Partial<Order> = {}, code = 200) =>
  Response.json(
    {
      status,
      candidates: (o.ordered ?? []).map(({ id, score }) => ({ id, score })),
      order: o.order ?? "similar",
      taste: o.taste ?? [],
      basis: o.basis ?? null,
    },
    { status: code },
  );

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const photoId = typeof body?.photoId === "string" ? body.photoId : "";
  const chosenBasis = isPickBasis(body?.basis) ? body.basis : null;
  if (!token || !photoId) return reply("bad_request", {}, 400);

  const supabase = createPublicClient();
  const { data: album } = await supabase.rpc("get_album", { p_token: token });
  if (!album) return reply("not_found", {}, 404);
  if (!album.similar_enabled || album.submitted_at) return reply("off");

  const photos = album.photos as AlbumPhoto[];
  const baseIndex = photos.findIndex((p) => p.id === photoId);
  if (baseIndex < 0) return reply("not_found", {}, 404);
  const base = photos[baseIndex];

  // 모델이 고른 기준은 후보와 상관없이 먼저 저장한다 (저장이 안 돼도 이번 순서는 이 기준으로)
  if (chosenBasis) {
    const { error } = await supabase.rpc("set_pick_basis", { p_token: token, p_basis: chosenBasis });
    if (error) console.error("[similar] 기준 저장 실패", error.message);
  }

  const neighbors = pickNeighbors(photos, baseIndex);
  if (neighbors.length === 0) return reply("none");
  const neighborIds = neighbors.map((p) => p.id);
  const alive = new Set(photos.map((p) => p.id));

  let candidates: Candidate[];
  const saved = base.similar;
  if (saved && sameSet(saved.checked_ids, neighborIds)) {
    // 같은 앞뒤 사진으로 이미 물어본 적이 있으면 저장된 결과를 쓴다 (무료 한도 아끼기)
    candidates = sameSceneOnly(saved.results).filter((c) => alive.has(c.id));
  } else {
    let scored: Candidate[];
    try {
      scored = await scoreNeighbors(base, neighbors);
    } catch (e) {
      console.error("[similar] AI 오류", e instanceof Error ? e.message : e);
      return reply("error");
    }
    const { error } = await supabase.rpc("save_similar", {
      p_token: token,
      p_photo_id: photoId,
      p_checked_ids: neighborIds,
      p_results: scored, // 0.7 미만도 남겨서 문턱값을 바꿔도 다시 묻지 않게
      p_model: DECIDER_MODEL,
    });
    if (error) console.error("[similar] 결과 저장 실패", error.message); // 저장이 안 돼도 이번 결과는 보여준다
    candidates = sameSceneOnly(scored);
  }
  if (candidates.length === 0) return reply("none");

  return reply("found", await orderCandidates(supabase, token, photos, candidates, chosenBasis));
}

// 후보가 2장 이상이면 ① 취향 댓글 ② 모델이 고른 기준 순으로 순서를 정하고, 둘 다 없으면 기준을 묻게 한다
// 근거가 약하거나 AI 오류면 비슷한 순서 그대로
async function orderCandidates(
  supabase: Supabase,
  token: string,
  photos: AlbumPhoto[],
  candidates: Candidate[],
  chosenBasis: PickBasis | null,
): Promise<Order> {
  const unchanged: Order = { ordered: candidates, order: "similar", taste: [], basis: null };
  if (candidates.length < 2) return unchanged;
  const byId = new Map(photos.map((p) => [p.id, p]));
  const rank = (instruction: string) => rankCandidates(candidates.map((c) => byId.get(c.id)!), instruction);

  try {
    const taste = await recentTasteComments(supabase, token);
    if (taste.length > 0) {
      const scores = await rank(tasteInstruction(taste));
      return scores ? { ordered: orderByScores(candidates, scores), order: "taste", taste, basis: null } : unchanged;
    }

    const basis = chosenBasis ?? (await savedBasis(supabase, token));
    if (!basis) return { ...unchanged, order: "ask" };
    const scores = await rank(basisInstruction(basis));
    return scores
      ? { ordered: orderByScores(candidates, scores), order: "basis", taste: [], basis }
      : { ...unchanged, basis };
  } catch (e) {
    console.error("[similar] 순서 정하기 실패", e instanceof Error ? e.message : e);
    return unchanged;
  }
}

// 모델이 전에 고른 기준 (한 번 답하면 다시 묻지 않는다)
async function savedBasis(supabase: Supabase, token: string) {
  const { data, error } = await supabase.rpc("get_pick_basis", { p_token: token });
  if (error) throw new Error(error.message);
  return isPickBasis(data) ? data : null;
}

// 앨범 전체의 최근 취향 댓글 (보정 요청·그 외는 데이터베이스가 아예 넘기지 않는다)
// 아직 종류를 모르는 댓글(분류 기능 전에 남겼거나, 남길 때 AI 오류)은 지금 나눠서 저장한다
async function recentTasteComments(supabase: Supabase, token: string) {
  const { data, error } = await supabase.rpc("get_agent_comments", { p_token: token });
  if (error) throw new Error(error.message);
  const comments = (data ?? []) as { id: string; body: string; kind: string | null }[]; // 최근 것 먼저
  await Promise.all(
    comments
      .filter((c) => c.kind === null)
      .slice(0, CLASSIFY_LIMIT)
      .map(async (c) => {
        try {
          c.kind = await classifyComment(c.body);
          await supabase.rpc("set_comment_kind", { p_token: token, p_comment_id: c.id, p_kind: c.kind });
        } catch {
          // 이번엔 못 나눠도 다음에 다시 묻는다
        }
      }),
  );
  return comments
    .filter((c) => c.kind === "taste")
    .slice(0, TASTE_LIMIT)
    .map((c) => c.body);
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}
