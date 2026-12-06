// Decider 여러 장 한 번에 묻기 시험 (2026-12-07)
// 무료 등급은 하루 50번이라, 사진 쌍마다 한 번씩 부르면 5점 10장에 60번이 넘는다.
// 한 요청에 사진 여러 장을 넣고 쌍마다 장소·자세를 한꺼번에 물어도 한 쌍씩 물을 때(12/06, 12/12)만큼 맞는지 본다.
// 사용법: node scripts/decider-batch-test.mjs <시험목록.json> <결과.json>
// 시험목록(12/06과 같은 파일)과 결과에는 사진 주소가 들어가므로 레포 밖에 둔다
import fs from "node:fs";

const MODEL = process.env.DECIDER_MODEL ?? "perplexity/pplx-decider-v1.3:free";
const ENDPOINT = "https://openrouter.ai/api/alpha/decisions";
const THRESHOLD = 0.7; // 장소×자세가 이 이상이면 같은 장면 (12/06에 정함)

// 한 요청에 넣을 쌍: 같은 장면과 다른 장면, 어려운 쌍을 섞어서 6쌍(사진 12장)씩
const GROUPS = [
  ["P40", "P160", "M200", "H100", "H250", "N20"],
  ["P300", "P440", "M350", "H400", "N120", "N210"],
];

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

// 사진 a번과 b번에 묻는 질문 두 개 (12/06 질문과 같은 내용에 번호만 붙임)
function pairQuestions(k, a, b) {
  return {
    [`place_${k}`]: {
      type: "noul",
      instructions: `이 앨범은 처음부터 끝까지 같은 사람이 같은 옷을 입고 찍었다. 그래서 인물과 옷은 판단 근거가 아니다. 사진 ${a}와 사진 ${b}의 배경이 같은 장소인가? 같은 벽, 같은 건물, 같은 나무나 골목이 보이면 '예', 배경의 장소가 다르면 '아니오'. 다른 번호의 사진은 보지 않는다.`,
      criteria: { true: "배경이 같은 장소다", false: "배경이 다른 장소다" },
    },
    [`pose_${k}`]: {
      type: "noul",
      instructions: `사진 ${a}와 사진 ${b}에서 인물의 자세(서 있음, 앉아 있음, 쪼그려 앉음, 손 위치)가 거의 같은가? 표정이나 고개 각도만 조금 다르면 '예'. 다른 번호의 사진은 보지 않는다.`,
      criteria: { true: "자세가 거의 같다", false: "자세가 다르다" },
    },
  };
}

const [, , inFile, outFile] = process.argv;
const cases = JSON.parse(fs.readFileSync(inFile, "utf8"));
const byId = Object.fromEntries(cases.pairs.map((p) => [p.id, p]));
const results = { model: MODEL, ranAt: new Date().toISOString(), groups: [] };
let correct = 0;
let total = 0;

for (const ids of GROUPS) {
  const state = [];
  let questions = {};
  for (const [k, id] of ids.entries()) {
    const p = byId[id];
    const [a, b] = await Promise.all([toDataUrl(p.a), toDataUrl(p.b)]);
    const na = k * 2 + 1;
    const nb = k * 2 + 2;
    state.push(`사진 ${na}:`, { type: "image_url", image_url: { url: a } });
    state.push(`사진 ${nb}:`, { type: "image_url", image_url: { url: b } });
    questions = { ...questions, ...pairQuestions(k + 1, na, nb) };
  }

  const t = Date.now();
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, state, questions }),
  });
  const ms = Date.now() - t;
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  console.log(`\n[요청] 사진 ${state.length / 2}장, 질문 ${Object.keys(questions).length}개 | ${r.status} ${ms}ms`);
  if (!json?.answers) {
    console.log("  실패:", (json?.error ? JSON.stringify(json.error) : text).slice(0, 300));
    results.groups.push({ ids, status: r.status, ms, error: json?.error ?? text.slice(0, 300) });
    continue;
  }

  const rows = ids.map((id, k) => {
    const place = json.answers[`place_${k + 1}`]?.noul ?? null;
    const pose = json.answers[`pose_${k + 1}`]?.noul ?? null;
    const score = place !== null && pose !== null ? place * pose : null;
    const verdict = score === null ? null : score >= THRESHOLD ? "same" : "different";
    const ok = verdict === byId[id].label;
    total += 1;
    if (ok) correct += 1;
    console.log(
      `  ${id.padEnd(5)} 정답 ${byId[id].label === "same" ? "같음" : "다름"} | 장소 ${place?.toFixed(2)} 자세 ${pose?.toFixed(2)} 곱 ${score?.toFixed(2)} | ${ok ? "O" : "X"}`,
    );
    return { id, label: byId[id].label, place, pose, score, verdict, ok };
  });
  results.groups.push({ ids, status: r.status, ms, rows });
}

console.log(`\n맞힌 쌍: ${correct}/${total}`);
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(`결과 저장: ${outFile}`);
