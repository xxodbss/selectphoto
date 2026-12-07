// Decider(판단 모델) 부르기: 사진·글을 주고 질문마다 예/아니오 확률(noul)이나 보기 하나(choice)를 받는다
// 서버에서만 씀 (OpenRouter 키가 브라우저로 가지 않게)
import "server-only";

export const DECIDER_MODEL = process.env.DECIDER_MODEL ?? "perplexity/pplx-decider-v1.3:free";
const ENDPOINT = "https://openrouter.ai/api/alpha/decisions";

export type DeciderQuestion = {
  type: "noul" | "choice";
  instructions: string;
  criteria: Record<string, string>;
};
// noul: '예'일 확률 / choice: 고른 보기, probabilities: 보기마다 확률 (합이 1)
export type DeciderAnswers = Record<
  string,
  { noul?: number; choice?: string; probabilities?: Record<string, number> } | undefined
>;

// 한 번 묻고 답을 돌려준다. 키가 없거나 AI가 오류·한도·시간 초과면 오류를 던진다
export async function askDecider(
  state: unknown,
  questions: Record<string, DeciderQuestion>,
  timeoutMs = 20_000,
): Promise<DeciderAnswers> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY 없음");

  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: DECIDER_MODEL, state, questions }),
    signal: AbortSignal.timeout(timeoutMs), // 무료 모델이 멈추면 기다리지 않게
  });
  const json = await r.json().catch(() => null);
  if (!r.ok || !json?.answers) {
    throw new Error(`Decider ${r.status} ${JSON.stringify(json?.error ?? "").slice(0, 200)}`);
  }
  return json.answers;
}
