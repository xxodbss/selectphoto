// 댓글 분류: 모델이 댓글을 남기면 모델 화면이 부른다
// 요청 { token, commentId } → 댓글 글만 AI에 보내 취향 / 보정 요청 / 그 외로 나누고 comments.kind에 저장
// 응답 { status }: ok / off(유사 컷 찾기를 안 켬) / not_found / error(AI 오류 — 종류는 비워 둠)
// 종류는 작가 화면과 추천 순서에만 쓰고 모델 화면에는 보내지 않는다
import { classifyComment } from "@/lib/comment-kind";
import { createPublicClient } from "@/lib/supabase/public";

export const maxDuration = 15;

type AlbumPhoto = { comments: { id: string; body: string }[] };

const reply = (status: string, code = 200) => Response.json({ status }, { status: code });

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token : "";
  const commentId = typeof body?.commentId === "string" ? body.commentId : "";
  if (!token || !commentId) return reply("bad_request", 400);

  const supabase = createPublicClient();
  const { data: album } = await supabase.rpc("get_album", { p_token: token });
  if (!album) return reply("not_found", 404);
  // 댓글 글도 외부 AI로 가므로 모델 동의를 받은(유사 컷 찾기를 켠) 앨범만
  if (!album.similar_enabled) return reply("off");

  const comment = (album.photos as AlbumPhoto[]).flatMap((p) => p.comments ?? []).find((c) => c.id === commentId);
  if (!comment) return reply("not_found", 404);

  let kind;
  try {
    kind = await classifyComment(comment.body);
  } catch (e) {
    console.error("[classify] AI 오류", e instanceof Error ? e.message : e);
    return reply("error");
  }

  const { error } = await supabase.rpc("set_comment_kind", {
    p_token: token,
    p_comment_id: commentId,
    p_kind: kind,
  });
  if (error) {
    console.error("[classify] 저장 실패", error.message);
    return reply("error");
  }
  return reply("ok");
}
