# === Block 1: Load Corpus & Define 5 English/Uzbek Benchmark Query Pairs ===
import json
import re
import torch
from rank_bm25 import BM25Okapi
from sentence_transformers import SentenceTransformer

DATA_PATH = "experiments/data/faculty_corpus_verified.jsonl"

with open(DATA_PATH, encoding="utf-8") as f:
    professors = [json.loads(line) for line in f]

# Each entry has an English query, its Uzbek equivalent, and topic keywords for ground truth
TEST_QUERIES = [
    {
        "name": "Medical Imaging & Cancer AI",
        "en": "deep learning for medical image segmentation and cancer detection",
        "uz": "tibbiy tasvirlarni tahlil qilish va saratonni aniqlash uchun chuqur organish",
        "topic_keywords": ["cancer", "medical", "tumor", "healthcare", "imaging"],
    },
    {
        "name": "Cybersecurity & Malware",
        "en": "cybersecurity, network intrusion detection, and malware analysis",
        "uz": "kiberxavfsizlik, tarmoq hujumlarini aniqlash va zararli dasturlarni tahlil qilish",
        "topic_keywords": ["malware", "security", "cyber", "privacy", "cryptography", "blockchain"],
    },
    {
        "name": "Natural Language Processing",
        "en": "natural language processing, large language models, and machine translation",
        "uz": "tabiiy tilni qayta ishlash, katta til modellari va mashina tarjimasi",
        "topic_keywords": ["language", "nlp", "translation", "text", "multimodal"],
    },
    {
        "name": "Adversarial & Robust ML",
        "en": "adversarial robustness, trustworthy AI, and imbalanced data classification",
        "uz": "ishonchli suniy intellekt, hujumlarga chidamli modellar va malumotlarni tasniflash",
        "topic_keywords": ["adversarial", "imbalanced", "robust", "domain adaptation"],
    },
    {
        "name": "Wireless Networks & IoT",
        "en": "wireless communication, Internet of Things, and edge computing networks",
        "uz": "simsiz aloqa, buyumlar interneti va tarmoq texnologiyalari",
        "topic_keywords": ["wireless", "iot", "network", "communication", "5g", "edge"],
    },
]


# === Block 2: Build Both Indexes (BM25 + BAAI/bge-m3) ===
def tokenize(text: str) -> list[str]:
    return re.findall(r"[a-zA-Z0-9']+", text.lower())

def build_profile_text(prof: dict) -> str:
    topics = " ".join(prof.get("topics", []))
    papers = " ".join(
        f"{p.get('title', '')} {p.get('abstract', '')}"
        for p in prof.get("papers", [])
    )
    return f"{topics} {papers}"

documents = [build_profile_text(p) for p in professors]

# 1. BM25 Index
bm25 = BM25Okapi([tokenize(doc) for doc in documents])

# 2. BGE-M3 Index
device = "mps" if torch.backends.mps.is_available() else "cpu"
print(f"Loading BAAI/bge-m3 on {device} (cached locally — fast!)...")
model = SentenceTransformer("BAAI/bge-m3", device=device)
doc_embeddings = model.encode(
    documents, batch_size=8, normalize_embeddings=True, show_progress_bar=False
)


# === Block 3: Relevance Check & IR Metrics ===
def is_relevant(prof: dict, keywords: list[str]) -> bool:
    topics_text = " ".join(prof.get("topics", [])).lower()
    return any(kw in topics_text for kw in keywords)

def compute_metrics(ranked_indices: list[int], keywords: list[str], k: int = 5):
    top_k = ranked_indices[:k]
    hits = [is_relevant(professors[i], keywords) for i in top_k]
    recall_at_k = 1.0 if any(hits) else 0.0
    mrr = 0.0
    for rank, hit in enumerate(hits, start=1):
        if hit:
            mrr = 1.0 / rank
            break
    return recall_at_k, mrr


# === Block 4: Run Benchmark & Print Paper-Ready Summary Table ===
def rank_bm25(query: str) -> list[int]:
    scores = bm25.get_scores(tokenize(query))
    return sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)

def rank_bge(query: str) -> list[int]:
    q_vec = model.encode(query, normalize_embeddings=True)
    scores = doc_embeddings @ q_vec
    return scores.argsort()[::-1].tolist()

results = {
    "BM25 (EN)": [], "BM25 (UZ)": [],
    "BGE-M3 (EN)": [], "BGE-M3 (UZ)": [],
}
overlap_bm25, overlap_bge = [], []

print("\n=== Per-Topic Check (Top-5 Overlap: EN vs UZ) ===")
for q in TEST_QUERIES:
    kws = q["topic_keywords"]
    # BM25
    b_en = rank_bm25(q["en"])
    b_uz = rank_bm25(q["uz"])
    results["BM25 (EN)"].append(compute_metrics(b_en, kws))
    results["BM25 (UZ)"].append(compute_metrics(b_uz, kws))
    overlap_bm25.append(len(set(b_en[:5]) & set(b_uz[:5])) / 5.0)

    # BGE-M3
    g_en = rank_bge(q["en"])
    g_uz = rank_bge(q["uz"])
    results["BGE-M3 (EN)"].append(compute_metrics(g_en, kws))
    results["BGE-M3 (UZ)"].append(compute_metrics(g_uz, kws))
    overlap_bge.append(len(set(g_en[:5]) & set(g_uz[:5])) / 5.0)

    print(
        f"  {q['name']:28s} | BM25 EN/UZ overlap: {overlap_bm25[-1]*100:4.0f}% "
        f"| BGE-M3 EN/UZ overlap: {overlap_bge[-1]*100:4.0f}%"
    )

print("\n=== Final Benchmark Summary (N=5 CS Domains, 87 Verified Faculty) ===")
print(f"{'Model / Language':<18} | {'Recall@5':>10} | {'MRR@5':>10}")
print("-" * 44)
for label, scores in results.items():
    avg_r5 = sum(s[0] for s in scores) / len(scores)
    avg_mrr = sum(s[1] for s in scores) / len(scores)
    print(f"{label:<18} | {avg_r5:>9.2f}  | {avg_mrr:>9.2f}")

print("-" * 44)
print(f"Avg EN<->UZ Top-5 Overlap | BM25: {sum(overlap_bm25)/len(overlap_bm25)*100:4.1f}% | BGE-M3: {sum(overlap_bge)/len(overlap_bge)*100:4.1f}%")

