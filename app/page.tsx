import Link from "next/link";
import { ui } from "@/lib/ui";

export default function Home() {
  return (
    // 로그인 화면·작가 화면과 같은 브릿지 회색
    <main className="author-page mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-16 text-zinc-100">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight">epilego</h1>
        <p className="text-base leading-7 text-zinc-300">
          에필레고는 링크로 사진을 보고, 마음에 드는 사진에 별점을 매겨 제출하는
          스냅 사진 셀렉 서비스예요.
        </p>
      </div>
      {/* 로그인했으면 작가 화면, 아니면 로그인 화면으로 넘어간다 (proxy.ts) */}
      <Link href="/admin" className={`${ui.primary} text-center`}>
        작가 화면으로 가기
      </Link>
    </main>
  );
}
