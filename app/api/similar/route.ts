// 유사 컷 찾기: 모델이 5점을 주거나 AI 비교 버튼을 누르면 모델 화면이 부른다
// 요청 { token, photoId } → 응답 { status, candidates: [{ id, score }], taste: [취향 댓글] }
// status: found(후보 있음) / none(후보 없음) / off(작가가 안 켬) / error(AI 오류 — 배너 없이 수동 비교만)
// 후보가 2장 이상이고 취향 댓글이 있으면 취향에 맞는 순서로 돌려준다 (taste = 순서에 쓴 댓글)
import { classifyComment } from "@/lib/comment-kind";
import { DECIDER_MODEL } from "@/lib/decider";
import {
  orderByScores,
  pickNeighbors,
  rankCandidates,
  sameSceneOnly,
  scoreNeighbors,
  tasteInstruction,
  type Candidate,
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

const reply = (status: string, candidates: Candidate[] = [], taste: string[] = [], code = 200) =>
  Response.json(
    { status, candidates: candidates.map(({ id, score }) => ({ id, score })), taste },
    { status: code },
  );

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const photoId = typeof body?.photoId === "string" ? body.photoId : "";
  if (!token || !photoId) return reply("bad_request", [], [], 400);

  const supabase = createPublicClient();
  const { data: album } = await supabase.rpc("get_album", { p_token: token });
  if (!album) return reply("not_found", [], [], 404);
  if (!album.similar_enabled || album.submitted_at) return reply("off");

  const photos = album.photos as AlbumPhoto[];
  const baseIndex = photos.findIndex((p) => p.id === photoId);
  if (baseIndex < 0) return reply("not_found", [], [], 404);
  const base = photos[baseIndex];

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

  const { ordered, taste } = await orderByTaste(supabase, token, photos, candidates);
  return reply("found", ordered, taste);
}

// 후보가 2장 이상이고 취향 댓글이 있으면 취향에 맞는 순서로. 근거가 약하거나 AI 오류면 비슷한 순서 그대로
async function orderByTaste(supabase: Supabase, token: string, photos: AlbumPhoto[], candidates: Candidate[]) {
  const unchanged = { ordered: candidates, taste: [] as string[] };
  if (candidates.length < 2) return unchanged;
  try {
    const taste = await recentTasteComments(supabase, token);
    if (taste.length === 0) return unchanged;
    const byId = new Map(photos.map((p) => [p.id, p]));
    const scores = await rankCandidates(
      candidates.map((c) => byId.get(c.id)!),
      tasteInstruction(taste),
    );
    if (!scores) return unchanged;
    return { ordered: orderByScores(candidates, scores), taste };
  } catch (e) {
    console.error("[similar] 순서 정하기 실패", e instanceof Error ? e.message : e);
    return unchanged;
  }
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
