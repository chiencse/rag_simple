from transformers import pipeline

# Dùng model fine-tuned cho intent classification (ở đây dùng mẫu tiếng Anh)
# Bạn có thể thay bằng model tiếng Việt như PhoBERT fine-tuned intent dataset
intent_clf = pipeline("text-classification", 
                      model="symanto/sn-xlm-roberta-base-snli-mnli-anli-xnli")

# Một số câu ví dụ
samples = [
    "Tôi muốn đặt vé máy bay đi Hà Nội ngày mai",
    "Mở nhạc Sơn Tùng trên Spotify",
    "Gửi email báo cáo cho sếp",
    "Thời tiết ở Sài Gòn hôm nay thế nào?",
    "Tải file báo cáo lên Google Drive"
]

for text in samples:
    result = intent_clf(text, truncation=True)[0]
    print(f"User: {text}")
    print(f"→ Intent predicted: {result['label']} (score={result['score']:.2f})\n")
