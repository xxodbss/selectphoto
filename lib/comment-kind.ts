// 댓글 분류: 모델이 남긴 댓글 글만 보내 취향 / 보정 요청 / 그 외로 나눈다 (사진은 안 보냄)
import "server-only";
import { askDecider, type DeciderQuestion } from "./decider";

export type CommentKind = "taste" | "retouch" | "other";
const KINDS: string[] = ["taste", "retouch", "other"];

// 12/06 시험(docs/decider-test.md 3번, 12/12)과 같은 질문
const KIND_QUESTION: Record<string, DeciderQuestion> = {
  kind: {
    type: "choice",
    instructions: "스냅 사진에 모델이 남긴 댓글이다. 이 댓글은 어떤 종류인가?",
    criteria: {
      taste: "사진 취향: 표정, 구도, 분위기 등 어떤 사진이 마음에 드는지에 대한 선호",
      retouch: "보정 요청: 사진의 특정 부분을 고쳐 달라는 요청",
      other: "그 외: 질문, 인사, 감탄 등",
    },
  },
};

export async function classifyComment(body: string): Promise<CommentKind> {
  const answers = await askDecider(`댓글: "${body}"`, KIND_QUESTION, 10_000);
  const kind = answers.kind?.choice;
  if (!kind || !KINDS.includes(kind)) throw new Error(`알 수 없는 종류 ${kind}`);
  return kind as CommentKind;
}
