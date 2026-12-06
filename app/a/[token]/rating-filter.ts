// 골라 보기: 전체, 고른 사진(1–5점), 댓글 단 사진, 점수 하나(0 = 안 고름)
export type RatingFilter = "all" | "rated" | "commented" | 0 | 1 | 2 | 3 | 4 | 5;

// 별점 버튼들 뒤, 맨 끝에 댓글 (작가·모델 화면 같은 순서)
export const FILTERS: RatingFilter[] = ["all", "rated", 5, 4, 3, 2, 1, 0, "commented"];

// 사진 한 장이 골라 보기에 들어가는지 (commentCount: 그 사진의 위치 댓글 수)
export function matchesFilter(rating: number, commentCount: number, filter: RatingFilter) {
  if (filter === "all") return true;
  if (filter === "rated") return rating > 0;
  if (filter === "commented") return commentCount > 0;
  return rating === filter;
}

export function filterLabel(filter: RatingFilter) {
  if (filter === "all") return "전체";
  if (filter === "rated") return "고른 사진";
  if (filter === "commented") return "댓글";
  if (filter === 0) return "안 고름";
  return `★${filter}`;
}
