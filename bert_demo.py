import os, random, math
import numpy as np
from dataclasses import dataclass
from typing import List, Tuple

import torch
from torch import nn
from transformers import (
    AutoTokenizer, AutoModel, AutoModelForTokenClassification,
    AutoModelForQuestionAnswering, AutoModelForSequenceClassification,
    pipeline, Trainer, TrainingArguments, DataCollatorWithPadding
)
from datasets import Dataset, DatasetDict
import evaluate
import faiss

# =========================
# Config
# =========================
SEED = 42
MODEL_NAME = os.environ.get("BERT_MODEL", "bert-base-multilingual-cased")
DEVICE = 0 if torch.cuda.is_available() else -1
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)

# =========================
# 0) Tiện ích: mean-pooling embedding
# =========================
def mean_pool(last_hidden_state, attention_mask):
    mask = attention_mask.unsqueeze(-1).expand(last_hidden_state.size()).float()
    masked = last_hidden_state * mask
    summed = torch.sum(masked, dim=1)
    counts = torch.clamp(mask.sum(dim=1), min=1e-9)
    return summed / counts

def get_sentence_embeddings(texts: List[str], model_name=MODEL_NAME) -> np.ndarray:
    tok = AutoTokenizer.from_pretrained(model_name)
    mdl = AutoModel.from_pretrained(model_name)
    mdl.eval()
    with torch.no_grad():
        batch = tok(texts, padding=True, truncation=True, return_tensors="pt")
        outputs = mdl(**batch)
        # Dùng mean-pooling (ổn cho search); có thể dùng [CLS] = outputs.last_hidden_state[:,0,:]
        emb = mean_pool(outputs.last_hidden_state, batch["attention_mask"])
        emb = nn.functional.normalize(emb, p=2, dim=1)  # chuẩn hoá cho cosine
        return emb.cpu().numpy()

# =========================
# 1) Semantic Search với FAISS
# =========================
def demo_semantic_search():
    print("== Semantic Search Demo ==")
    corpus = [
        "Cách tạo đơn hàng mua (PO) trong hệ thống ERP",
        "Hướng dẫn tải file đính kèm email lên Google Drive",
        "Thiết lập robot RPA xử lý hoá đơn tự động",
        "Cách phê duyệt đề nghị mua hàng trong Odoo",
        "Mẹo săn sale laptop đầu năm học"
    ]
    queries = [
        "Làm sao phê duyệt PO trong Odoo?",
        "Đưa file email lên Drive thế nào?"
    ]
    doc_emb = get_sentence_embeddings(corpus)
    dim = doc_emb.shape[1]
    index = faiss.IndexFlatIP(dim)  # dùng inner-product (vì đã normalize → ~cosine)
    index.add(doc_emb)

    q_emb = get_sentence_embeddings(queries)
    scores, idxs = index.search(q_emb, k=2)
    for qi, q in enumerate(queries):
        print(f"\nQuery: {q}")
        for rank, (sc, ix) in enumerate(zip(scores[qi], idxs[qi]), 1):
            print(f"  {rank}. {corpus[ix]}  (score={float(sc):.3f})")

# =========================
# 2) NER & 3) QA Pipelines (zero-shot/in-context)
# =========================
def demo_ner_and_qa():
    print("\n== NER & QA Demo ==")
    text = "PO #12345 được phê duyệt ngày 14/09/2025 bởi Công ty ABC tại Hà Nội."
    ner = pipeline("token-classification", model=AutoModelForTokenClassification.from_pretrained("dslim/bert-base-NER"), tokenizer="dslim/bert-base-NER", aggregation_strategy="simple", device=DEVICE)
    # Lưu ý: model NER tiếng Anh; cho tiếng Việt có thể thử 'Jean-Baptiste/camembert-ner' (Fr) hoặc fine-tune VN riêng.
    print("NER result:")
    for ent in ner(text):
        print(ent)

    context = (
        "Chính sách hoàn tiền: Khách hàng có thể yêu cầu hoàn tiền trong vòng 30 ngày kể "
        "từ lúc thanh toán. Quá thời hạn, yêu cầu sẽ bị từ chối."
    )
    question = "Thời hạn hoàn tiền tối đa là bao lâu?"
    qa = pipeline("question-answering",
                  model=AutoModelForQuestionAnswering.from_pretrained("deepset/bert-base-cased-squad2"),
                  tokenizer="deepset/bert-base-cased-squad2",
                  device=DEVICE)
    ans = qa({"question": question, "context": context})
    print("\nQA result:")
    print(ans)

# =========================
# 4) Fine-tune phân loại nhị phân (toy)
# =========================
@dataclass
class SimpleTextExample:
    text: str
    label: int  # 0=negative, 1=positive (ví dụ sentiment hoặc “liên quan ERP”)

def build_toy_dataset() -> DatasetDict:
    data_train = [
        SimpleTextExample("Dịch vụ giao hàng quá chậm", 0),
        SimpleTextExample("Nhân viên hỗ trợ rất nhiệt tình", 1),
        SimpleTextExample("PO bị từ chối do thiếu chữ ký", 0),
        SimpleTextExample("Hệ thống ERP mới giúp xử lý nhanh hơn", 1),
        SimpleTextExample("Email lỗi, không gửi được hoá đơn", 0),
        SimpleTextExample("Quy trình phê duyệt hoạt động trơn tru", 1),
    ]
    data_test = [
        SimpleTextExample("Thời gian phản hồi quá lâu", 0),
        SimpleTextExample("Tôi hài lòng với trải nghiệm mua hàng", 1),
    ]
    to_dict = lambda rows: {"text": [r.text for r in rows], "label": [r.label for r in rows]}
    return DatasetDict({
        "train": Dataset.from_dict(to_dict(data_train)),
        "test": Dataset.from_dict(to_dict(data_test)),
    })

def preprocess_for_clf(ds: DatasetDict, tokenizer):
    def tok(batch):
        return tokenizer(batch["text"], truncation=True)
    return ds.map(tok, batched=True)

def demo_finetune_classifier(output_dir="./bert_clf_demo"):
    print("\n== Fine-tune Classification Demo ==")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_NAME)
    ds = build_toy_dataset()
    ds_tok = preprocess_for_clf(ds, tokenizer)

    data_collator = DataCollatorWithPadding(tokenizer=tokenizer)
    metric_acc = evaluate.load("accuracy")
    def compute_metrics(eval_pred):
        logits, labels = eval_pred
        preds = np.argmax(logits, axis=-1)
        return metric_acc.compute(predictions=preds, references=labels)

    model = AutoModelForSequenceClassification.from_pretrained(MODEL_NAME, num_labels=2)

    args = TrainingArguments(
        output_dir=output_dir,
        learning_rate=2e-5,
        per_device_train_batch_size=8,
        per_device_eval_batch_size=8,
        num_train_epochs=3,
        weight_decay=0.01,
        evaluation_strategy="epoch",
        logging_steps=10,
        save_strategy="epoch",
        seed=SEED,
        load_best_model_at_end=True
    )

    trainer = Trainer(
        model=model,
        args=args,
        train_dataset=ds_tok["train"],
        eval_dataset=ds_tok["test"],
        tokenizer=tokenizer,
        data_collator=data_collator,
        compute_metrics=compute_metrics
    )

    trainer.train()
    eval_res = trainer.evaluate()
    print("Eval:", eval_res)

    # Thử dự đoán nhanh
    infer = pipeline("text-classification", model=trainer.model, tokenizer=tokenizer, device=DEVICE, top_k=None)
    samples = [
        "Hệ thống chạy rất mượt, tôi hài lòng",
        "Quá nhiều lỗi, không thể tạo đơn hàng"
    ]
    print("\nPredictions:")
    for s in samples:
        print(s, "->", infer(s))

# =========================
# 5) Main
# =========================
if __name__ == "__main__":
    print(f"Using model: {MODEL_NAME} | device: {'cuda' if DEVICE==0 else 'cpu'}")
    demo_semantic_search()
    demo_ner_and_qa()
    demo_finetune_classifier()
