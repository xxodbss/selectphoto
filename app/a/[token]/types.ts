// get_album 함수가 돌려주는 모양
export type SharedPhoto = {
  id: string;
  filename: string;
  storage_path: string;
  thumb_path: string;
  rating: number;
  rated_at: number; // 별점을 누른 시각(밀리초), 기기에 보관한 별점과 비교용
  comments: PhotoComment[];
};

// 사진 위치 댓글: x, y는 사진 안의 비율(0~1)
export type PhotoComment = {
  id: string;
  x: number;
  y: number;
  body: string;
};

export type SharedAlbum = {
  title: string;
  five_star_limit: number;
  submitted_at: string | null;
  similar_enabled: boolean; // 작가가 '유사 컷 찾기'를 켰는지
  photos: SharedPhoto[];
};
