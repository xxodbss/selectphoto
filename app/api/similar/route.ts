// 유사 컷 찾기: 모델이 5점을 주면 모델 화면이 부른다
// 요청 { token, photoId } → 응답 { status, candidates: [{ id, score }] }
// status: found(후보 있음) / none(후보 없음) / off(작가가 안 켬) / error(AI 오류 — 배너 없이 수동 비교만)
import { createPublicClient } from "@/lib/supabase/public";
import { DECIDER_MODEL } from "@/lib/decider";
import { pickNeighbors, sameSceneOnly, scoreNeighbors, type Candidate } from "@/lib/similar";

export const maxDuration = 30;

type AlbumPhoto = {
  id: string;
  thumb_path: string;
  taken_at: string | null;
  similar: { checked_ids: string[]; results: Candidate[] } | null;
};

const reply = (status: string, candidates: Candidate[] = [], code = 200) =>
  Response.json({ status, candidates: candidates.map(({ id, score }) => ({ id, score })) }, { status: code });

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const photoId = typeof body?.photoId === "string" ? body.photoId : "";
  if (!token || !photoId) return reply("bad_request", [], 400);

  const supabase = createPublicClient();
  const { data: album } = await supabase.rpc("get_album", { p_token: token });
  if (!album) return reply("not_found", [], 404);
  if (!album.similar_enabled || album.submitted_at) return reply("off");

  const photos = album.photos as AlbumPhoto[];
  const baseIndex = photos.findIndex((p) => p.id === photoId);
  if (baseIndex < 0) return reply("not_found", [], 404);
  const base = photos[baseIndex];

  const neighbors = pickNeighbors(photos, baseIndex);
  if (neighbors.length === 0) return reply("none");
  const neighborIds = neighbors.map((p) => p.id);
  const alive = new Set(photos.map((p) => p.id));

  // 같은 앞뒤 사진으로 이미 물어본 적이 있으면 저장된 결과를 쓴다 (무료 한도 아끼기)
  const saved = base.similar;
  if (saved && sameSet(saved.checked_ids, neighborIds)) {
    const kept = sameSceneOnly(saved.results).filter((c) => alive.has(c.id));
    return reply(kept.length ? "found" : "none", kept);
  }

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

  const candidates = sameSceneOnly(scored);
  return reply(candidates.length ? "found" : "none", candidates);
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}
