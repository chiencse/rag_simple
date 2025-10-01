"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.embedBatch = embedBatch;
exports.retrieve = retrieve;
// retrieval.ts
const axios_1 = __importDefault(require("axios"));
const wink_bm25_text_search_1 = __importDefault(require("wink-bm25-text-search"));
// @ts-ignore
const nlp = __importStar(require("wink-nlp-utils"));
// -------------------- BM25 Engine --------------------
function buildEngine(docs) {
    const engine = (0, wink_bm25_text_search_1.default)();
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
async function embedBatch(texts) {
    const { data } = await axios_1.default.post("http://localhost:8009/embed", { texts });
    return data.vectors; // vectors đã normalize (unit norm)
}
// -------------------- Helpers: normalize & picking k --------------------
function minMaxTopN(xs, topN = 50) {
    if (xs.length === 0)
        return xs;
    const top = [...xs].sort((a, b) => b - a).slice(0, Math.min(topN, xs.length));
    const mn = Math.min(...top);
    const mx = Math.max(...top);
    if (mx === mn)
        return xs.map(() => 0.5);
    return xs.map((x) => (x - mn) / (mx - mn));
}
function pickKWithinTop(sortedScores, maxK = 10, minK = 2, delta = 0.2) {
    if (sortedScores.length === 0)
        return 0;
    const top = sortedScores[0];
    let k = sortedScores.findIndex((s) => s < top * (1 - delta));
    if (k === -1)
        k = sortedScores.length;
    k = Math.max(minK, Math.min(maxK, k));
    return k;
}
function pickKElbow(sortedScores, minK = 2, maxK = 6, minDrop = 0.02) {
    if (sortedScores.length === 0)
        return 0;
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
    if (bestDrop < minDrop)
        k = Math.max(minK, Math.min(maxK, k));
    return Math.max(minK, Math.min(maxK, k));
}
function pickKThreshold(sortedScores, tau = 0.35, minK = 2, maxK = 6) {
    let k = sortedScores.findIndex((s) => s < tau);
    if (k === -1)
        k = sortedScores.length;
    return Math.max(minK, Math.min(maxK, k));
}
async function retrieve(docs, query, k = 5, // nếu dynamic=false, dùng k này
opt = {}) {
    // ---- config mặc định
    const { alpha = 0.7, maxK = 20, minK = 2, dynamic = true, strategy = "within-top", // "within-top" | "elbow" | "threshold"
    deltaWithinTop = 0.3, elbowMinDrop = 0.02, tau = 0.35, } = opt;
    // 1) BM25 engine & Embeddings
    const engine = buildEngine(docs);
    const docEmb = await embedBatch(docs.map((d) => d.text));
    const [qv] = await embedBatch([query]);
    // 2) Cosine (ở đây = dot product vì vectors đã normalize)
    const dot = (a, b) => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);
    const cosScores = docEmb.map((v, i) => ({ i, s: dot(qv, v) }));
    // 3) BM25 scores (ép index về number để không bị key '8' vs 8)
    const bmRaw = engine
        .search(query)
        .map((r) => ({ i: Number(r[0]), s: r[1] }));
    // 4) Chuẩn hoá từng kênh về [0..1] theo top-N để cùng thang
    const cosArr = cosScores.map((x) => x.s);
    const bmArrFull = Array(docs.length).fill(0);
    bmRaw.forEach(({ i, s }) => (bmArrFull[i] = s));
    const cosNorm = minMaxTopN(cosArr, 50);
    const bmNorm = minMaxTopN(bmArrFull, 50);
    // 5) Trộn hybrid: final = alpha * cos + (1 - alpha) * bm25
    const finalScores = cosNorm.map((c, i) => alpha * c + (1 - alpha) * bmNorm[i]);
    // 6) Sắp xếp theo điểm giảm dần
    const indices = Array.from({ length: docs.length }, (_, i) => i);
    indices.sort((a, b) => finalScores[b] - finalScores[a]);
    console.log("All scores (sorted):", indices.map((i) => [i, finalScores[i]]));
    // 7) Chọn k hợp lý (động hay cố định)
    let chosenK = k;
    if (dynamic) {
        const sortedFinal = indices.map((i) => finalScores[i]);
        if (strategy === "within-top") {
            chosenK = pickKWithinTop(sortedFinal, maxK, minK, deltaWithinTop);
        }
        else if (strategy === "elbow") {
            chosenK = pickKElbow(sortedFinal, minK, maxK, elbowMinDrop);
        }
        else {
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
    console.table(top.map(({ doc, score, debug }) => ({
        id: doc.templateId ?? "na",
        score,
        cos: debug.cos,
        bm: debug.bm25,
    })));
    return { results: top, chosenK, config: { alpha, dynamic, strategy } };
}
