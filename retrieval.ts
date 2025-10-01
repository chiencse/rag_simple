// retrieval.ts
import axios from "axios";
import bm25 from "wink-bm25-text-search";
// @ts-ignore
import * as nlp from "wink-nlp-utils";
import { TplDoc } from "./activities";

// -------------------- BM25 Engine --------------------
function buildEngine(docs: TplDoc[]) {
  const engine = bm25();
  engine.defineConfig({ fldWeights: { text: 1 } });
  engine.definePrepTasks([
    nlp.string.lowerCase,
    nlp.string.removeExtraSpaces,
    nlp.string.removeHTMLTags,
    nlp.string.tokenize0,
    // TIP: với tiếng Việt, có thể cân nhắc bỏ removeWords/stem nếu mất nghĩa.
    nlp.tokens.removeWords,
    nlp.tokens.stem,
  ]);
  docs.forEach((d, i) => engine.addDoc({ text: d.text }, i));
  engine.consolidate();
  return engine;
}

// -------------------- Embedding API --------------------
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const { data } = await axios.post("http://localhost:8000/embed", { texts });
  return data.vectors; // vectors đã normalize (unit norm)
}

// -------------------- Helpers: normalize & picking k --------------------
function minMaxTopN(xs: number[], topN = 50): number[] {
  if (xs.length === 0) return xs;
  const top = [...xs].sort((a, b) => b - a).slice(0, Math.min(topN, xs.length));
  const mn = Math.min(...top);
  const mx = Math.max(...top);
  if (mx === mn) return xs.map(() => 0.5);
  return xs.map((x) => (x - mn) / (mx - mn));
}

function pickKWithinTop(
  sortedScores: number[],
  maxK = 10,
  minK = 2,
  delta = 0.2
) {
  if (sortedScores.length === 0) return 0;
  const top = sortedScores[0];
  let k = sortedScores.findIndex((s) => s < top * (1 - delta));
  if (k === -1) k = sortedScores.length;
  k = Math.max(minK, Math.min(maxK, k));
  return k;
}

function pickKElbow(
  sortedScores: number[],
  minK = 2,
  maxK = 6,
  minDrop = 0.02
) {
  if (sortedScores.length === 0) return 0;
  let bestI = 0;
  let bestDrop = 0;
  for (let i = 0; i < sortedScores.length - 1; i++) {
    const drop = sortedScores[i] - sortedScores[i + 1];
    if (drop > bestDrop) {
      bestDrop = drop;
      bestI = i;
    }
  }
  let k = bestI + 1;
  if (bestDrop < minDrop) k = Math.max(minK, Math.min(maxK, k));
  return Math.max(minK, Math.min(maxK, k));
}

function pickKThreshold(
  sortedScores: number[],
  tau = 0.35,
  minK = 2,
  maxK = 6
) {
  let k = sortedScores.findIndex((s) => s < tau);
  if (k === -1) k = sortedScores.length;
  return Math.max(minK, Math.min(maxK, k));
}

// -------------------- Main retrieval (hybrid + dynamic k) --------------------
type RetrieveOptions = {
  alpha?: number; // trọng số semantic vs lexical
  maxK?: number; // trần k khi động
  minK?: number; // sàn k khi động
  dynamic?: boolean; // bật tắt k động
  strategy?: "within-top" | "elbow" | "threshold";
  deltaWithinTop?: number; // tham số cho within-top (tỉ lệ so với top)
  elbowMinDrop?: number; // tham số cho elbow (độ rơi tối thiểu)
  tau?: number; // ngưỡng cho threshold (trên thang đã chuẩn hoá)
};

export async function retrieve(
  docs: TplDoc[],
  query: string,
  k = 5, // nếu dynamic=false, dùng k này
  opt: RetrieveOptions = {}
) {
  // ---- config mặc định
  const {
    alpha = 0.7,
    maxK = 20,
    minK = 2,
    dynamic = true,
    strategy = "within-top", // "within-top" | "elbow" | "threshold"
    deltaWithinTop = 0.3,
    elbowMinDrop = 0.02,
    tau = 0.35,
  } = opt;

  // 1) BM25 engine & Embeddings
  const engine = buildEngine(docs);
  const docEmb = await embedBatch(docs.map((d) => d.text));
  const [qv] = await embedBatch([query]);

  // 2) Cosine (ở đây = dot product vì vectors đã normalize)
  const dot = (a: number[], b: number[]) =>
    a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);
  const cosScores = docEmb.map((v, i) => ({ i, s: dot(qv, v as any) }));

  // 3) BM25 scores (ép index về number để không bị key '8' vs 8)
  const bmRaw = engine
    .search(query)
    .map((r: any) => ({ i: Number(r[0]), s: r[1] }));

  // 4) Chuẩn hoá từng kênh về [0..1] theo top-N để cùng thang
  const cosArr = cosScores.map((x) => x.s);
  const bmArrFull: number[] = Array(docs.length).fill(0);
  bmRaw.forEach(({ i, s }: any) => (bmArrFull[i] = s));

  const cosNorm = minMaxTopN(cosArr, 50);
  const bmNorm = minMaxTopN(bmArrFull, 50);

  // 5) Trộn hybrid: final = alpha * cos + (1 - alpha) * bm25
  const finalScores: number[] = cosNorm.map(
    (c, i) => alpha * c + (1 - alpha) * bmNorm[i]
  );

  // 6) Sắp xếp theo điểm giảm dần
  const indices = Array.from({ length: docs.length }, (_, i) => i);
  indices.sort((a, b) => finalScores[b] - finalScores[a]);
  console.log(
    "All scores (sorted):",
    indices.map((i) => [i, finalScores[i]])
  );

  // 7) Chọn k hợp lý (động hay cố định)
  let chosenK = k;
  if (dynamic) {
    const sortedFinal = indices.map((i) => finalScores[i]);
    if (strategy === "within-top") {
      chosenK = pickKWithinTop(sortedFinal, maxK, minK, deltaWithinTop);
    } else if (strategy === "elbow") {
      chosenK = pickKElbow(sortedFinal, minK, maxK, elbowMinDrop);
    } else {
      chosenK = pickKThreshold(sortedFinal, tau, minK, maxK);
    }
  }

  // 8) Trả kết quả
  const top = indices.slice(0, chosenK).map((i) => ({
    doc: docs[i],
    score: finalScores[i],
    debug: { cos: cosNorm[i], bm25: bmNorm[i] },
  }));

  // (tuỳ chọn) log
  console.table(
    top.map(({ doc, score, debug }) => ({
      id: doc.templateId ?? "na",
      score,
      cos: debug.cos,
      bm: debug.bm25,
    }))
  );

  return { results: top, chosenK, config: { alpha, dynamic, strategy } };
}
