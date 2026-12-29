# === Block 1: Load Corpus & 10 English/Uzbek CS Benchmark Query Pairs ===
import csv
import json
import re
from pathlib import Path
import torch
from rank_bm25 import BM25Okapi
from sentence_transformers import SentenceTransformer

DATA_PATH = "experiments/data/faculty_corpus_verified.jsonl"
OUT_CSV = Path("experiments/data/benchmark_results.csv")

with open(DATA_PATH, encoding="utf-8") as f:
    professors = [json.loads(line) for line in f]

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
        "uz": "ishonchli suniy intellekt, statistik tahlil va muvozanatsiz malumotlarni tasniflash",
        "topic_keywords": ["adversarial", "imbalanced", "robust", "domain adaptation"],
    },
    {
        "name": "Wireless Networks & IoT",
        "en": "wireless communication, Internet of Things, and edge computing networks",
        "uz": "simsiz aloqa, buyumlar interneti va tarmoq texnologiyalari",
        "topic_keywords": ["wireless", "iot", "network", "communication", "5g", "edge"],
    },
    {
        "name": "Computer Vision & Video",
        "en": "object detection, image enhancement, and video signal denoising",
        "uz": "obyektlarni aniqlash, tasvir sifatini yaxshilash va shovqinni tozalash",
        "topic_keywords": ["image", "vision", "video", "denoising", "enhancement", "segmentation"],
    },
    {
        "name": "Distributed Systems & Cloud",
        "en": "distributed systems, cloud computing, and blockchain architecture",
        "uz": "taqsimlangan tizimlar, bulutli hisoblash va blokcheyn arxitekturasi",
        "topic_keywords": ["blockchain", "cloud", "distributed", "computing", "system"],
    },
    {
        "name": "Software Engineering & Logic",
        "en": "formal verification, automated reasoning, and software engineering",
        "uz": "dasturiy taminot muhandisligi, mantiqiy fikrlash va formal tekshiruv",
        "topic_keywords": ["software", "logic", "reasoning", "verification", "algorithm"],
    },
    {
        "name": "Robotics & Control",
        "en": "autonomous robotics, reinforcement learning, and control systems",
        "uz": "avtonom robototexnika, mustahkamlovchi organish va boshqaruv tizimlari",
        "topic_keywords": ["robot", "control", "autonomous", "reinforcement", "planning"],
    },
    {
        "name": "Data Mining & Graphs",
        "en": "graph neural networks, recommendation systems, and knowledge graphs",
        "uz": "graf neyron tarmoqlari, tavsiya tizimlari va bilimlar graflari",
        "topic_keywords": ["graph", "recommendation", "mining", "knowledge", "clustering"],
    },
]


# === Block 2: Build BM25 & BGE-M3 Indexes ===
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
bm25 = BM25Okapi([tokenize(doc) for doc in documents])

device = "mps" if torch.backends.mps.is_available() else "cpu"
print(f"Loading BAAI/bge-m3 on {device}...")
model = SentenceTransformer("BAAI/bge-m3", device=device)
doc_embeddings = model.encode(
    documents, batch_size=8, normalize_embeddings=True, show_progress_bar=False
)


# === Block 3: Honest Relevance & Metrics (Zero-Score = Miss) ===
def is_relevant(prof: dict, keywords: list[str]) -> bool:
    topics_text = " ".join(prof.get("topics", [])).lower()
    return any(kw in topics_text for kw in keywords)

def compute_metrics(ranked_indices: list[int], scores: list[float], keywords: list[str], k: int = 5):
    if not scores or max(scores) <= 0.0:
        return 0.0, 0.0  # Honest zero: no keyword match at all!
    top_k = ranked_indices[:k]
    hits = [is_relevant(professors[i], keywords) for i in top_k]
    recall_at_k = 1.0 if any(hits) else 0.0
    mrr = 0.0
    for rank, hit in enumerate(hits, start=1):
        if hit:
            mrr = 1.0 / rank
            break
    return recall_at_k, mrr


# === Block 4: Run Benchmark, Print Table & Save CSV ===
def rank_bm25(query: str):
    scores = bm25.get_scores(tokenize(query)).tolist()
    ranked = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)
    return ranked, scores

def rank_bge(query: str):
    q_vec = model.encode(query, normalize_embeddings=True)
    scores = (doc_embeddings @ q_vec).tolist()
    ranked = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)
    return ranked, scores

rows = []
summary = {"BM25 (EN)": [], "BM25 (UZ)": [], "BGE-M3 (EN)": [], "BGE-M3 (UZ)": []}
overlap_bm25, overlap_bge = [], []

print("\n=== Per-Domain EN <-> UZ Top-5 Overlap ===")
for q in TEST_QUERIES:
    kws = q["topic_keywords"]
    b_en_idx, b_en_s = rank_bm25(q["en"])
    b_uz_idx, b_uz_s = rank_bm25(q["uz"])
    g_en_idx, g_en_s = rank_bge(q["en"])
    g_uz_idx, g_uz_s = rank_bge(q["uz"])

    bm25_en_m = compute_metrics(b_en_idx, b_en_s, kws)
    bm25_uz_m = compute_metrics(b_uz_idx, b_uz_s, kws)
    bge_en_m = compute_metrics(g_en_idx, g_en_s, kws)
    bge_uz_m = compute_metrics(g_uz_idx, g_uz_s, kws)

    summary["BM25 (EN)"].append(bm25_en_m)
    summary["BM25 (UZ)"].append(bm25_uz_m)
    summary["BGE-M3 (EN)"].append(bge_en_m)
    summary["BGE-M3 (UZ)"].append(bge_uz_m)

    # Zero-score BM25 gets 0% overlap (no fake tie-break overlap!)
    b_ov = 0.0 if max(b_uz_s) <= 0.0 else len(set(b_en_idx[:5]) & set(b_uz_idx[:5])) / 5.0
    g_ov = len(set(g_en_idx[:5]) & set(g_uz_idx[:5])) / 5.0
    overlap_bm25.append(b_ov)
    overlap_bge.append(g_ov)

    print(f"  {q['name']:28s} | BM25: {b_ov*100:4.0f}% | BGE-M3: {g_ov*100:4.0f}%")
    rows.append({
        "domain": q["name"],
        "bm25_en_r5": bm25_en_m[0], "bm25_en_mrr": round(bm25_en_m[1], 3),
        "bm25_uz_r5": bm25_uz_m[0], "bm25_uz_mrr": round(bm25_uz_m[1], 3),
        "bge_en_r5": bge_en_m[0], "bge_en_mrr": round(bge_en_m[1], 3),
        "bge_uz_r5": bge_uz_m[0], "bge_uz_mrr": round(bge_uz_m[1], 3),
        "bm25_overlap": b_ov, "bge_overlap": g_ov,
    })

OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)

print("\n=== Final Benchmark Summary (N=10 CS Domains, 87 Verified Faculty) ===")
print(f"{'Model / Language':<18} | {'Recall@5':>10} | {'MRR@5':>10}")
print("-" * 44)
for label, vals in summary.items():
    avg_r5 = sum(v[0] for v in vals) / len(vals)
    avg_mrr = sum(v[1] for v in vals) / len(vals)
    print(f"{label:<18} | {avg_r5:>9.2f}  | {avg_mrr:>9.2f}")
print("-" * 44)
print(f"Avg EN<->UZ Overlap | BM25: {sum(overlap_bm25)/len(overlap_bm25)*100:4.1f}% | BGE-M3: {sum(overlap_bge)/len(overlap_bge)*100:4.1f}%")
print(f"Saved detailed results to {OUT_CSV}")

