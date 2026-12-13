// Decider 후보 순서 시험 (2026-12-07 완료 기준 3, 2026-12-13 완료 기준 4)
// 같은 장면의 후보 사진들을 두고 취향 댓글이나 선택 기준(표정·구도)만 바꿔서, '가장 잘 맞는 사진'의 확률 순서가 바뀌는지 본다.
// 질문은 서버(lib/similar.ts의 tasteInstruction, basisInstruction, rankCandidates)와 같다. 같은 질문을 두 번씩 물어 흔들리는지도 본다.
// 사용법: node scripts/decider-taste-test.mjs <시험목록.json>
// 시험목록: { "photos": [{ "name": "0321", "url": "..." }], "tastes": [["자연스러운 웃음이 좋아요"], ...], "bases": ["expression", "composition"] }
// tastes와 bases는 둘 중 하나만 있어도 된다. 사진 주소가 들어가므로 시험목록은 레포 밖에 둔다
import fs from "node:fs";

const MODEL = process.env.DECIDER_MODEL ?? "perplexity/pplx-decider-v1.3:free";
const ENDPOINT = "https://openrouter.ai/api/alpha/decisions";
const REPEAT = Number(process.env.REPEAT ?? 2); // 같은 질문을 몇 번 물을지

// .env.local에서 키 읽기 (값은 출력하지 않음)
const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const KEY = env.OPENROUTER_API_KEY;
if (!KEY) throw new Error(".env.local에 OPENROUTER_API_KEY가 없음");

async function toDataUrl(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`사진 못 받음 ${r.status}`);
  return `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
}

// 서버와 같은 문장
function tasteInstruction(comments) {
  const quoted = comments.map((c) => `"${c}"`).join(", ");
  return `위 사진들은 같은 장면을 연달아 찍은 컷이다. 모델이 사진을 고르며 남긴 취향 댓글: ${quoted}. 이 취향에 가장 잘 맞는 사진은?`;
}
function basisInstruction(basis) {
  return basis === "expression"
    ? "위 사진들은 같은 장면을 연달아 찍은 컷이다. 모델은 표정을 기준으로 사진을 고르고 싶어 한다. 인물의 표정이 가장 자연스럽고 좋은 사진은?"
    : "위 사진들은 같은 장면을 연달아 찍은 컷이다. 모델은 구도를 기준으로 사진을 고르고 싶어 한다. 인물의 위치와 여백, 배경과의 균형이 가장 좋은 사진은?";
}

const { photos, tastes = [], bases = [] } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const images = await Promise.all(photos.map((p) => toDataUrl(p.url)));
const state = [];
images.forEach((url, i) => state.push(`사진 ${i + 1}:`, { type: "image_url", image_url: { url } }));
const criteria = Object.fromEntries(photos.map((_, i) => [`p${i + 1}`, `사진 ${i + 1}`]));

const runs = [
  ...tastes.map((t) => ({ label: t.join(" / "), instructions: tasteInstruction(t) })),
  ...bases.map((b) => ({ label: b === "expression" ? "기준: 표정" : "기준: 구도", instructions: basisInstruction(b) })),
];

for (const run of runs) {
  for (let k = 0; k < REPEAT; k++) {
    const t = Date.now();
    const r = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, state, questions: { best: { type: "choice", instructions: run.instructions, criteria } } }),
    });
    const json = await r.json().catch(() => null);
    const probs = json?.answers?.best?.probabilities ?? {};
    const ranked = photos
      .map((p, i) => ({ name: p.name, p: probs[`p${i + 1}`] ?? 0 }))
      .sort((a, b) => b.p - a.p)
      .map((x) => `${x.name} ${x.p.toFixed(2)}`)
      .join(" > ");
    console.log(`[${run.label}] ${k + 1}회: ${ranked} | ${r.status} ${Date.now() - t}ms`);
  }
}
