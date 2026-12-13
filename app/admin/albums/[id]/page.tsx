import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireAuthor } from "@/lib/auth";
import { StatusBadge } from "../../status-badge";
import { reopenAlbum } from "./actions";
import { CopyLinkButton } from "./copy-link-button";
import { DeleteAlbumButton } from "./delete-album-button";
import { PhotoManager } from "./photo-manager";
import { ResultPanel } from "./result-panel";
import { SimilarToggle } from "./similar-toggle";
import { UploadPhotos } from "./upload-photos";
import { ui } from "@/lib/ui";

export default function AlbumPage({ params }: PageProps<"/admin/albums/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-8 lg:max-w-5xl lg:px-8">
      {/* PC에서는 왼쪽 칸에 목록이 있어서 뒤로 가기가 필요 없다 */}
      <Link href="/admin" className="text-sm text-zinc-300 underline lg:hidden">
        ← 내 앨범
      </Link>
      {/* 주소 속 ID와 로그인 정보는 요청 때마다 읽으므로 Suspense 안에 둔다 */}
      <Suspense fallback={<p className="text-sm text-zinc-400">불러오는 중…</p>}>
        {params.then(({ id }) => (
          <AlbumDetail id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function AlbumDetail({ id }: { id: string }) {
  const { supabase } = await requireAuthor();
  const { data: album } = await supabase
    .from("albums")
    .select(
      "title, share_token, five_star_limit, submitted_at, similar_enabled, pick_basis, photos(id, filename, storage_path, thumb_path, sort_order, rating, comments(id, x, y, body, kind, created_at))",
    )
    .eq("id", id)
    .order("sort_order", { referencedTable: "photos" })
    .maybeSingle();

  // 없는 앨범이거나 내 앨범이 아니면 (ID 형식이 틀려도 여기로 옴)
  if (!album) {
    notFound();
  }

  // 위치 댓글은 남긴 순서대로 번호를 붙인다 (모델 화면의 핀 번호와 같게)
  const photos = album.photos.map((photo) => ({
    ...photo,
    comments: [...photo.comments].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  }));

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-bold">{album.title}</h1>
        <StatusBadge submitted={Boolean(album.submitted_at)} />
      </div>
      <p className="text-sm text-zinc-400">
        사진 {album.photos.length}장 · 5점 최대 {album.five_star_limit}장
      </p>
      <SimilarToggle albumId={id} enabled={album.similar_enabled} basis={album.pick_basis} />
      {/* PC에서는 공유 링크와 업로드를 나란히, 두 칸 높이를 같게 (lg:h-28) */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-4">
        <div className="flex flex-col lg:w-56 lg:flex-none">
          <CopyLinkButton token={album.share_token} />
        </div>
        <div className="lg:flex-1">
          {album.submitted_at ? (
            // 모델이 실수로 마쳤거나 다시 고르고 싶을 때 (별점은 그대로 남음)
            <form action={reopenAlbum.bind(null, id)}>
              <button type="submit" className={`w-full ${ui.secondary} lg:h-28`}>
                셀렉 다시 열기
              </button>
            </form>
          ) : (
            <UploadPhotos albumId={id} />
          )}
        </div>
      </div>

      {album.photos.length > 0 && (
        <>
          <ResultPanel title={album.title} photos={photos} />
          {!album.submitted_at && (
            <p className="-mt-3 text-xs text-zinc-400">
              모델이 고르는 중이에요. 새로고침하면 최신 별점과 댓글을 볼 수 있어요.
            </p>
          )}
        </>
      )}

      {photos.length > 0 && <PhotoManager albumId={id} photos={photos} />}

      <DeleteAlbumButton albumId={id} title={album.title} photoCount={album.photos.length} />
    </>
  );
}
