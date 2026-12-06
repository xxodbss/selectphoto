"use client";

import { useEffect, useRef, useState } from "react";
import { CommentPin } from "@/app/a/[token]/comment-pin";
import { SwipeViewer, type SwipeViewerHandle } from "@/app/a/[token]/swipe-viewer";

// 모델이 사진 위치에 남긴 댓글 (x, y는 사진 안 비율 0–1, kind는 AI가 나눈 종류 — 아직 안 나눴으면 null)
export type AdminComment = {
  id: string;
  x: number;
  y: number;
  body: string;
  kind: "taste" | "retouch" | "other" | null;
};
export type AdminPhoto = {
  id: string;
  filename: string;
  storage_path: string;
  thumb_path: string;
  rating: number;
  comments: AdminComment[];
};

const KIND_LABEL = { taste: "취향", retouch: "보정 요청", other: "기타" } as const;

// 작가 화면에서 사진 크게 보기: 모델 화면과 같은 큰 사진 보기를 그대로 쓴다
// (좌우로 밀어 넘기기, 두 손가락·두 번 탭 확대, 썸네일 먼저 + 진행 막대, 원래 파일명으로 저장)
// 닫기 버튼·Esc로 닫고, PC는 ← →로 옆 사진, 사진 두 번 클릭 확대, 옆 빈 곳 클릭으로 닫기
// 모델이 남긴 위치 댓글은 사진 위 번호 핀 + 아래 목록으로 보여주고, 핀이나 목록을 누르면 서로 짝이 밝아진다
export function PhotoPreview({
  photos,
  index,
  number,
  onChange,
  onClose,
}: {
  photos: AdminPhoto[];
  index: number;
  number: number | null; // 골라 보는 중이면 원래 사진 번호 (예: 37번 · 3 / 10)
  onChange: (index: number) => void;
  onClose: () => void;
}) {
  const viewerRef = useRef<SwipeViewerHandle>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const pointerType = useRef("");
  const [openId, setOpenId] = useState<string | null>(null); // 밝게 표시한 댓글
  const photo = photos[index];

  // 옆 사진으로 넘어가면 밝게 표시한 댓글을 끈다
  function change(i: number) {
    setOpenId(null);
    onChange(i);
  }

  // 핀을 누르면 목록에서 같은 번호를 찾아 보이게 (목록이 길어 스크롤될 때)
  function toggleComment(id: string, fromPin: boolean) {
    const next = openId === id ? null : id;
    setOpenId(next);
    if (next && fromPin) document.getElementById(`comment-${next}`)?.scrollIntoView({ block: "nearest" });
  }

  const pins = photo.comments.map((c, k) => (
    <CommentPin
      key={c.id}
      x={c.x}
      y={c.y}
      label={String(k + 1)}
      active={c.id === openId}
      onClick={() => toggleComment(c.id, true)}
    />
  ));

  // PC 마우스로 사진 옆 빈 곳을 클릭하면 닫기 (휴대폰은 두 번 탭 확대와 겹쳐서 닫기 버튼으로만)
  function closeOnEmptyClick(e: React.MouseEvent) {
    if (pointerType.current !== "mouse" || (e.target as HTMLElement).closest("button, [data-keep-open]")) return;
    if (!isOnPhoto(dialogRef.current!, e.clientX, e.clientY)) onClose();
  }

  // PC 키보드: 모델 화면과 같게
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" && index < photos.length - 1) viewerRef.current?.jumpTo(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) viewerRef.current?.jumpTo(index - 1);
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 열려 있는 동안 뒤 페이지가 스크롤되지 않게
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = before;
    };
  }, []);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={photo.filename}
      onPointerDown={(e) => (pointerType.current = e.pointerType)}
      onClick={closeOnEmptyClick}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 py-4"
    >
      <SwipeViewer ref={viewerRef} photos={photos} index={index} onIndexChange={change} currentOverlay={pins} />
      <p className="flex-none px-4 pt-3 text-center text-sm text-zinc-300 tabular-nums">
        {number !== null && `${number}번 · `}
        {index + 1} / {photos.length} · {photo.filename}
        {photo.rating > 0 && ` · ★${photo.rating}`}
      </p>
      {/* 위치 댓글 목록: 번호는 사진 위 핀과 같다 (길면 이 칸만 스크롤) */}
      {photo.comments.length > 0 && (
        <ol
          data-keep-open
          aria-label="위치 댓글"
          className="mx-auto flex max-h-[28dvh] w-full max-w-xl flex-none flex-col gap-0.5 overflow-y-auto px-4 pt-2"
        >
          {photo.comments.map((c, k) => (
            <li key={c.id} id={`comment-${c.id}`}>
              <button
                type="button"
                onClick={() => toggleComment(c.id, false)}
                aria-pressed={c.id === openId}
                className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                  c.id === openId ? "bg-white/15" : ""
                }`}
              >
                <span
                  className={`mt-px flex h-5 w-5 flex-none items-center justify-center rounded-full border border-white text-[11px] font-semibold ${
                    c.id === openId ? "bg-zinc-100 text-zinc-900" : "text-white"
                  }`}
                >
                  {k + 1}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-zinc-100">{c.body}</span>
                {c.kind && (
                  <span className={`flex-none text-xs ${c.kind === "retouch" ? "text-amber-400" : "text-zinc-400"}`}>
                    {KIND_LABEL[c.kind]}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
      )}
      {/* 모델 화면 크게 보기와 같은 닫기 버튼 */}
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 z-10 rounded-full bg-black/60 px-3 py-1 text-sm text-white"
      >
        닫기 ✕
      </button>
    </div>
  );
}

// 누른 자리가 화면에 보이는 사진(받는 중이면 썸네일) 위인지
// 썸네일은 칸 전체에 맞춰 그려지므로(object-contain) 실제 사진이 그려진 범위를 계산한다
function isOnPhoto(root: HTMLElement, x: number, y: number) {
  return [...root.querySelectorAll("img")].some((img) => {
    if (!img.complete || img.naturalWidth <= 1) return false; // 아직 빈 자리(투명 1×1)
    const r = img.getBoundingClientRect();
    const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const left = r.left + (r.width - w) / 2;
    const top = r.top + (r.height - h) / 2;
    return x >= left && x <= left + w && y >= top && y <= top + h;
  });
}
