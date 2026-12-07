"use client";

import { useState } from "react";
import type { PhotoComment, SharedAlbum } from "./types";
import { callRpc } from "./use-ratings";

export type CommentsApi = ReturnType<typeof useComments>;

// 서버가 거절한 이유 → 모델에게 보여줄 안내
function errorMessage(message: string) {
  if (message.includes("ALREADY_SUBMITTED")) return "셀렉을 마친 앨범이라 댓글을 바꿀 수 없어요.";
  if (message.includes("TOO_MANY_COMMENTS")) return "사진 한 장에 댓글은 20개까지 남길 수 있어요.";
  if (message.includes("EMPTY_COMMENT")) return "남길 말을 적어 주세요.";
  return "댓글을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
}

// 사진 위치 댓글: 남기고 지울 때마다 바로 서버(add_comment, delete_comment)에 저장한다
export function useComments(token: string, album: SharedAlbum) {
  const [byPhoto, setByPhoto] = useState<Record<string, PhotoComment[]>>(() =>
    Object.fromEntries(album.photos.map((p) => [p.id, p.comments ?? []])),
  );

  // 성공하면 null, 실패하면 안내 문구
  async function add(photoId: string, x: number, y: number, body: string): Promise<string | null> {
    const res = await callRpc("add_comment", { p_token: token, p_photo_id: photoId, p_x: x, p_y: y, p_body: body });
    if (!res.ok || !res.data) return errorMessage(res.ok ? "" : res.message);
    const comment = res.data as PhotoComment;
    setByPhoto((prev) => ({ ...prev, [photoId]: [...(prev[photoId] ?? []), comment] }));
    classify(comment.id);
    return null;
  }

  // AI가 댓글을 취향 / 보정 요청으로 나눈다 (작가 화면 표시·추천 순서용, 유사 컷 찾기를 켠 앨범만)
  // 기다리지 않는다: 실패해도 모델 화면은 그대로고, 종류는 비워 둔다
  function classify(commentId: string) {
    if (!album.similar_enabled) return;
    fetch("/api/comments/classify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, commentId }),
      keepalive: true, // 남기자마자 카톡 브라우저를 닫아도 요청은 끝까지 가게
    }).catch(() => {});
  }

  async function remove(photoId: string, commentId: string): Promise<string | null> {
    const res = await callRpc("delete_comment", { p_token: token, p_comment_id: commentId });
    if (!res.ok) return errorMessage(res.message);
    setByPhoto((prev) => ({ ...prev, [photoId]: (prev[photoId] ?? []).filter((c) => c.id !== commentId) }));
    return null;
  }

  return { byPhoto, add, remove };
}
