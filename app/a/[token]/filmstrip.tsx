"use client";

import { useEffect, useRef, useState } from "react";
import { photoUrl, photoUrlWithName } from "@/lib/photos";
import { PhotoStrip } from "./photo-strip";
import { StarBar } from "./star-bar";
import { SwipeViewer, type SwipeViewerHandle } from "./swipe-viewer";
import type { SharedPhoto } from "./types";
import type { CommentsApi } from "./use-comments";
import { SAVE_LABEL, type RatingsApi } from "./use-ratings";
import { ZoomableImage } from "./zoomable-image";

type Props = {
  photos: SharedPhoto[];
  index: number;
  onIndexChange: (index: number) => void;
  ratings: RatingsApi;
  comments: CommentsApi;
  keyboardEnabled: boolean; // 확인 창이 떠 있으면 끈다
  onCompare: () => void; // 위아래 고정 비교 시작
};

export function Filmstrip({ photos, index, onIndexChange, ratings, comments, keyboardEnabled, onCompare }: Props) {
  const viewerRef = useRef<SwipeViewerHandle>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const { notice, rate } = ratings;

  // 위치 댓글: 버튼 → 남길 곳 고르기 → 입력창
  const [commentMode, setCommentMode] = useState(false); // 남길 곳을 고르는 중
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null); // 지금 사진에서 누른 곳
  const [text, setText] = useState("");
  const [openId, setOpenId] = useState<string | null>(null); // 내용을 펼친 핀
  const [sending, setSending] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  const photo = photos[index];
  const photoComments = comments.byPhoto[photo.id] ?? [];
  const openIndex = photoComments.findIndex((c) => c.id === openId);
  const openComment = openIndex >= 0 ? photoComments[openIndex] : null;
  const canComment = !ratings.locked;
  const jumpTo = (i: number) => viewerRef.current?.jumpTo(i);

  function closeComment() {
    setCommentMode(false);
    setDraft(null);
    setText("");
    setOpenId(null);
    setCommentError(null);
  }

  // 다른 사진으로 넘어가면 댓글 남기기·보기를 닫는다
  function handleIndexChange(i: number) {
    closeComment();
    onIndexChange(i);
  }

  async function submitComment() {
    if (!draft || !text.trim() || sending) return;
    setSending(true);
    setCommentError(null);
    const error = await comments.add(photo.id, draft.x, draft.y, text.trim());
    setSending(false);
    if (error) setCommentError(error);
    else closeComment();
  }

  async function deleteComment(commentId: string) {
    setCommentError(null);
    const error = await comments.remove(photo.id, commentId);
    if (error) setCommentError(error);
    else setOpenId(null);
  }

  // PC 키보드: ← → 사진 이동, 1–5 별점(같은 숫자 다시 = 취소), 0 지우기, Esc 닫기
  useEffect(() => {
    if (!keyboardEnabled) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // 댓글을 쓰는 중에는 숫자·화살표가 별점·이동으로 가지 않게
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) {
        if (e.key === "Escape") {
          closeComment();
          e.preventDefault();
        }
        return;
      }
      if (e.key === "ArrowRight" && index < photos.length - 1) jumpTo(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) jumpTo(index - 1);
      else if (e.key >= "1" && e.key <= "5") rate(photo.id, Number(e.key), "toggle");
      else if (e.key === "0") rate(photo.id, 0, "set");
      else if (e.key === "Escape" && (commentMode || draft || openId)) closeComment();
      else if (e.key === "Escape" && fullscreen) setFullscreen(false);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 지금 사진 위의 핀 (사진과 함께 확대·이동)
  const pins = (
    <>
      {photoComments.map((c, k) => (
        <CommentPin
          key={c.id}
          x={c.x}
          y={c.y}
          label={String(k + 1)}
          active={c.id === openId}
          onClick={() => {
            setCommentError(null);
            setOpenId(openId === c.id ? null : c.id);
          }}
        />
      ))}
      {draft && <CommentPin x={draft.x} y={draft.y} label="+" active />}
    </>
  );

  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <SwipeViewer
          ref={viewerRef}
          photos={photos}
          index={index}
          onIndexChange={handleIndexChange}
          currentOverlay={pins}
          onCurrentTap={
            commentMode
              ? (x, y) => {
                  setCommentMode(false);
                  setOpenId(null);
                  setDraft({ x, y });
                }
              : undefined
          }
        />

        {/* 남길 곳을 고르는 중 */}
        {commentMode && (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
            <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-black/75 py-1.5 pl-4 pr-1.5 text-sm text-white">
              댓글 남길 곳을 눌러 주세요
              <button type="button" onClick={closeComment} className="rounded-full border border-zinc-500 px-3 py-0.5 text-xs">
                취소
              </button>
            </div>
          </div>
        )}

        {/* 입력창: 키보드에 가리지 않게 사진 위쪽에 */}
        {draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitComment();
            }}
            className="absolute inset-x-3 top-3 rounded-xl bg-zinc-900/95 p-3 shadow-lg"
          >
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              rows={2}
              aria-label="댓글"
              placeholder="예: 이 웃음이 좋아요 / 여기 머리카락 정리해 주세요"
              // 글자 크기 16px: 아이폰이 입력할 때 화면을 확대하지 않게
              className="w-full resize-none rounded-lg border border-zinc-600 bg-black/30 px-3 py-2 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-300 focus:outline-none"
            />
            {commentError && (
              <p role="alert" className="mt-1 text-xs text-amber-400">
                {commentError}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={closeComment} className="rounded-full border border-zinc-500 px-4 py-1.5 text-sm">
                취소
              </button>
              <button
                type="submit"
                disabled={!text.trim() || sending}
                className="rounded-full bg-zinc-100 px-4 py-1.5 text-sm font-semibold text-zinc-900 disabled:opacity-50"
              >
                {sending ? "저장 중…" : "남기기"}
              </button>
            </div>
          </form>
        )}

        {/* 핀을 누르면 아래에 내용 */}
        {openComment && !draft && (
          <div className="absolute inset-x-3 bottom-3 rounded-xl bg-zinc-900/95 p-3 text-sm shadow-lg">
            <div className="flex items-start gap-3">
              <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-900">
                {openIndex + 1}
              </span>
              <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{openComment.body}</p>
              {canComment && (
                <button
                  type="button"
                  onClick={() => deleteComment(openComment.id)}
                  className="flex-none text-xs text-zinc-400 underline"
                >
                  지우기
                </button>
              )}
              <button type="button" aria-label="닫기" onClick={() => setOpenId(null)} className="flex-none text-zinc-400">
                ✕
              </button>
            </div>
            {commentError && (
              <p role="alert" className="mt-1 text-xs text-amber-400">
                {commentError}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="relative flex-none pt-2">
        <StarBar
          value={ratings.ratings[photo.id] ?? 0}
          disabled={ratings.locked}
          onRate={(stars, mode) => rate(photo.id, stars, mode)}
        />
        {/* 가운데 글자가 양옆 동그라미 버튼과 겹치지 않게 양옆을 비운다 */}
        {notice ? (
          <p role="alert" className={`${canComment ? "px-24" : "px-14"} py-1 text-center text-xs text-amber-400`}>
            {notice}
          </p>
        ) : (
          <p className={`truncate ${canComment ? "px-24" : "px-14"} py-1 text-center text-xs text-zinc-400`}>
            {photo.filename}
            {photoComments.length > 0 && ` · 댓글 ${photoComments.length}`}
            {SAVE_LABEL[ratings.saveState] && ` · ${SAVE_LABEL[ratings.saveState]}`}
          </p>
        )}
        {photos.length > 1 && (
          <RoundButton position="left-4" label="다른 사진과 비교하기" onClick={onCompare}>
            <CompareIcon />
          </RoundButton>
        )}
        {canComment && (
          <RoundButton
            position="right-14"
            label="댓글 남기기"
            active={commentMode || draft !== null}
            onClick={() => {
              if (commentMode || draft) closeComment();
              else {
                closeComment();
                setCommentMode(true);
              }
            }}
          >
            <CommentIcon />
          </RoundButton>
        )}
        <RoundButton position="right-4" label="크게 보기" onClick={() => setFullscreen(true)}>
          <ExpandIcon />
        </RoundButton>
      </div>

      <PhotoStrip photos={photos} index={index} onScrub={jumpTo} onSelect={(i) => viewerRef.current?.goTo(i)} />

      {/* 크게 보기: 화면 전체에 띄우고, 두 손가락·두 번 탭으로 확대 */}
      {fullscreen && (
        <div className="fixed inset-0 z-50 bg-bridge">
          <ZoomableImage
            src={photoUrlWithName(photo.storage_path, photo.filename)}
            placeholder={photoUrl(photo.thumb_path)}
            alt={photo.filename}
          />
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            className="absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 text-sm text-white"
          >
            닫기 ✕
          </button>
        </div>
      )}
    </>
  );
}

// 사진 위 댓글 핀: 사진을 확대해도 크기는 그대로 (--inv-scale)
function CommentPin({
  x,
  y,
  label,
  active,
  onClick,
}: {
  x: number;
  y: number;
  label: string;
  active: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label === "+" ? "새 댓글 위치" : `댓글 ${label}`}
      onClick={(e) => {
        e.stopPropagation(); // 남길 곳을 고르는 중이어도 핀을 누른 건 새 위치가 아니게
        onClick?.();
      }}
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        transform: "translate(-50%, -50%) scale(var(--inv-scale, 1))",
      }}
      className={`pointer-events-auto absolute flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold shadow-[0_0_0_1px_rgba(0,0,0,0.4)] ${
        active ? "bg-zinc-100 text-zinc-900" : "bg-black/60 text-white"
      }`}
    >
      {label}
    </button>
  );
}

// 별점 줄 양옆의 작은 동그라미 버튼
function RoundButton({
  position,
  label,
  active = false,
  onClick,
  children,
}: {
  position: string; // 예: left-4, right-14
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active || undefined}
      className={`absolute top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border ${position} ${
        active ? "border-zinc-100 bg-zinc-100 text-zinc-900" : "border-zinc-500 text-zinc-300"
      }`}
    >
      {children}
    </button>
  );
}

// 말풍선 (댓글)
function CommentIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path
        d="M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5V11H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// 네 모서리 화살표 (크게 보기)
function ExpandIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 위아래 두 칸 (비교)
function CompareIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <rect x="2.5" y="2" width="11" height="5" rx="1" />
      <rect x="2.5" y="9" width="11" height="5" rx="1" />
    </svg>
  );
}
