// Decider 모델 시험 (제안서 위험 1: 비교할 만한 사진을 구분하는지)
// 사용법: node scripts/decider-test.mjs <시험목록.json> <결과.json>
// 시험목록과 결과에는 사진 주소가 들어가므로 레포 밖에 둔다
import fs from "node:fs";

const MODEL = process.env.DECIDER_MODEL ?? "perplexity/pplx-decider-v1.3:free";
const ENDPOINT = "https://openrouter.ai/api/alpha/decisions";

// .env.local에서 키 읽기 (값은 출력하지 않음)
const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const KEY = env.OPENROUTER_API_KEY;
if (!KEY) throw new Error(".env.local에 OPENROUTER_API_KEY가 없음");

// 사진 주소 → data URL (Decider는 base64로만 사진을 받음)
async function toDataUrl(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`사진 못 받음 ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  return `data:image/jpeg;base64,${b.toString("base64")}`;
}

async function decide(state, questions) {
  const t = Date.now();
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, state, questions }),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, ms: Date.now() - t, answers: json?.answers ?? null, error: json?.error ?? (json ? null : text.slice(0, 300)) };
}

// 사진 두 장에 묻는 질문
const PAIR_QUESTIONS = {
  same_scene: {
    type: "noul",
    instructions: "사진 A와 사진 B는 같은 장면을 연달아 찍은 컷이라서, 모델이 둘 중 더 마음에 드는 한 장을 고르려고 나란히 비교할 만한가? 같은 장소, 같은 옷, 비슷한 포즈와 구도이고 표정이나 각도만 조금 다르면 '예'다.",
    criteria: {
      true: "같은 장면의 연속 컷이라 비교할 만하다",
      false: "장소, 포즈, 구도가 달라 서로 다른 사진이다",
    },
  },
  // 2차 시험: 1차에서 같은 옷·비슷한 배경이면 다른 장면도 '같음'으로 봐서, 장소와 자세를 따로 묻는다
  same_place: {
    type: "noul",
    instructions: "이 앨범은 처음부터 끝까지 같은 사람이 같은 옷을 입고 찍었다. 그래서 인물과 옷은 판단 근거가 아니다. 두 사진의 배경이 같은 장소인가? 같은 벽, 같은 건물, 같은 나무나 골목이 보이면 '예', 배경의 장소가 다르면 '아니오'.",
    criteria: { true: "배경이 같은 장소다", false: "배경이 다른 장소다" },
  },
  same_pose: {
    type: "noul",
    instructions: "두 사진에서 인물의 자세(서 있음, 앉아 있음, 쪼그려 앉음, 손 위치)가 거의 같은가? 표정이나 고개 각도만 조금 다르면 '예'.",
    criteria: { true: "자세가 거의 같다", false: "자세가 다르다" },
  },
  smile: {
    type: "choice",
    instructions: "두 사진 중 인물의 웃음이 더 자연스러운 쪽은?",
    criteria: { A: "사진 A", B: "사진 B" },
  },
  space: {
    type: "choice",
    instructions: "두 사진 중 인물 주변의 여백(배경 공간)이 더 넓은 구도는?",
    criteria: { A: "사진 A", B: "사진 B" },
  },
};

// 댓글 하나에 묻는 질문
const COMMENT_QUESTIONS = {
  kind: {
    type: "choice",
    instructions: "스냅 사진에 모델이 남긴 댓글이다. 이 댓글은 어떤 종류인가?",
    criteria: {
      taste: "사진 취향: 표정, 구도, 분위기 등 어떤 사진이 마음에 드는지에 대한 선호",
      retouch: "보정 요청: 사진의 특정 부분을 고쳐 달라는 요청",
      other: "그 외: 질문, 인사, 감탄 등",
    },
  },
  criterion: {
    type: "choice",
    instructions: "이 댓글이 사진을 고르는 기준을 말한다면, 무엇을 더 중요하게 보는가?",
    criteria: {
      expression: "표정 (웃음, 눈빛 등)",
      composition: "구도 (여백, 위치, 각도 등)",
      none: "고르는 기준이 드러나지 않음",
    },
  },
};

const [, , inFile, outFile] = process.argv;
const cases = JSON.parse(fs.readFileSync(inFile, "utf8"));
const results = { model: MODEL, ranAt: new Date().toISOString(), pairs: [], comments: [] };

for (const c of cases.pairs ?? []) {
  const [a, b] = await Promise.all([toDataUrl(c.a), toDataUrl(c.b)]);
  const state = [
    "사진 A:", { type: "image_url", image_url: { url: a } },
    "사진 B:", { type: "image_url", image_url: { url: b } },
  ];
  const r = await decide(state, PAIR_QUESTIONS);
  results.pairs.push({ id: c.id, label: c.label, note: c.note, ...r });
  const p = r.answers?.same_scene?.noul;
  const f = (q) => r.answers?.[q]?.noul?.toFixed?.(2) ?? "-";
  console.log(`[쌍 ${c.id}] 정답 ${c.label} | 같은 장면 ${p?.toFixed?.(2) ?? "-"} | 같은 장소 ${f("same_place")} | 같은 자세 ${f("same_pose")} | 웃음 ${r.answers?.smile?.choice ?? "-"} | 여백 ${r.answers?.space?.choice ?? "-"} | ${r.status} ${r.ms}ms ${r.error ? JSON.stringify(r.error).slice(0, 150) : ""}`);
}

for (const c of cases.comments ?? []) {
  const r = await decide(`댓글: "${c.text}"`, COMMENT_QUESTIONS);
  results.comments.push({ ...c, ...r });
  console.log(`[댓글] "${c.text}" | 정답 ${c.kind}/${c.criterion} | 결과 ${r.answers?.kind?.choice ?? "-"}/${r.answers?.criterion?.choice ?? "-"} | ${r.status} ${r.ms}ms ${r.error ? JSON.stringify(r.error).slice(0, 150) : ""}`);
}

fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(`결과 저장: ${outFile}`);
