from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import List
import torch

from sentence_transformers import SentenceTransformer
from transformers import AutoTokenizer, AutoModelForTokenClassification, pipeline

app = FastAPI()

embed_model = SentenceTransformer("sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")
ner_tok = AutoTokenizer.from_pretrained("Davlan/xlm-roberta-base-ner-hrl")
ner_mdl = AutoModelForTokenClassification.from_pretrained("Davlan/xlm-roberta-base-ner-hrl")
ner_pipe = pipeline("token-classification", model=ner_mdl, tokenizer=ner_tok,
                    aggregation_strategy="simple", device=0 if torch.cuda.is_available() else -1)

class EmbedIn(BaseModel):
    texts: List[str]

class NerIn(BaseModel):
    text: str

@app.post("/embed")
def embed(inp: EmbedIn):
    print(f"Embedding {len(inp.texts)} texts")
    vecs = embed_model.encode(inp.texts, normalize_embeddings=True).tolist()
    return {"vectors": vecs}

@app.post("/ner")
def ner(inp: NerIn):
    try:
        text = inp.text
        if len(text) > 512:  # cắt ngắn để tránh lỗi do chuỗi quá dài
            text = text[:512]

        ents = ner_pipe(text)  # trả list các dict có numpy types
        clean = []
        for e in ents:
            clean.append({
                "entity_group": str(e.get("entity_group")),
                "word": str(e.get("word")),
                "start": int(e.get("start", 0)),
                "end": int(e.get("end", 0)),
                "score": float(e.get("score", 0.0)),
            })

        return JSONResponse(content={"entities": clean})
    except Exception as ex:
        import traceback; traceback.print_exc()
        # Trả JSON lỗi thay vì để rơi 500 không rõ
        return JSONResponse(status_code=500, content={"error": str(ex)})
