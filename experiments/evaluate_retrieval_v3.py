# === Block 1: Load Corpus & Same 10 CS Benchmark Query Pairs ===
import csv
import gc
import json
import re
import time
from pathlib import Path
import torch
from rank_bm25 import BM25Okapi
from sentence_transformers import SentenceTransformer

DATA_PATH = "experiments/data/faculty_corpus_verified.jsonl"
OUT_CSV = Path("experiments/data/benchmark_results_v3.csv")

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


# === Block 2: Shared Text & IR Metric Helpers ===
def tokenize(text: str) -> list[str]:
    return re.findall(r"[a-zA-Z0-9']+", text.lower())

def build_profile_text(prof: dict) -> str:
    topics = " ".join(prof.get("topics", []))
    papers = " ".join(
        f"{p.get('title', '')} {p.get('abstract', '')}"
        for p in prof.get("papers", [])
    )
    return f"{topics} {papers}"

def is_relevant(prof: dict, keywords: list[str]) -> bool:
    topics_text = " ".join(prof.get("topics", [])).lower()
    return any(kw in topics_text for kw in keywords)

def compute_metrics(ranked_indices: list[int], scores: list[float], keywords: list[str], k: int = 5):
    if not scores or max(scores) <= 0.0:
        return 0.0, 0.0  # Honest zero when there is no match at all
    hits = [is_relevant(professors[i], keywords) for i in ranked_indices[:k]]
    recall_at_k = 1.0 if any(hits) else 0.0
    mrr = next((1.0 / rank for rank, hit in enumerate(hits, start=1) if hit), 0.0)
    return recall_at_k, mrr

documents = [build_profile_text(p) for p in professors]
device = "mps" if torch.backends.mps.is_available() else "cpu"


# === Block 3: Evaluators (BM25 + Reusable Dense Runner With Cleanup) ===
def evaluate_bm25():
    bm25 = BM25Okapi([tokenize(doc) for doc in documents])
    en_metrics, uz_metrics, overlaps = [], [], []
    total_ms = 0.0

    for q in TEST_QUERIES:
        t0 = time.perf_counter()
        en_scores = bm25.get_scores(tokenize(q["en"])).tolist()
        uz_scores = bm25.get_scores(tokenize(q["uz"])).tolist()
        total_ms += (time.perf_counter() - t0) * 1000

        en_idx = sorted(range(len(en_scores)), key=lambda i: en_scores[i], reverse=True)
        uz_idx = sorted(range(len(uz_scores)), key=lambda i: uz_scores[i], reverse=True)

        en_metrics.append(compute_metrics(en_idx, en_scores, q["topic_keywords"]))
        uz_metrics.append(compute_metrics(uz_idx, uz_scores, q["topic_keywords"]))
        ov = 0.0 if max(uz_scores) <= 0.0 else len(set(en_idx[:5]) & set(uz_idx[:5])) / 5.0
        overlaps.append(ov)

    return en_metrics, uz_metrics, overlaps, total_ms / (len(TEST_QUERIES) * 2)


def evaluate_dense(
    model_name: str,
    batch_size: int = 8,
    use_query_prompt: bool = False,
    use_left_pad: bool = False,
    max_seq_len: int | None = None,
):
    print(f"\nLoading {model_name} on {device}...")
    kwargs = {"device": device}
    if use_left_pad:
        kwargs["tokenizer_kwargs"] = {"padding_side": "left"}
    model = SentenceTransformer(model_name, **kwargs)

    if max_seq_len is not None:
        model.max_seq_length = max_seq_len

    q_kwargs = {}
    if use_query_prompt and "query" in getattr(model, "prompts", {}):
        print("  -> Using built-in instruction prompt: prompt_name='query'")
        q_kwargs["prompt_name"] = "query"
    elif use_query_prompt:
        print("  -> Note: 'query' prompt not found; encoding raw query.")

    t_doc = time.perf_counter()
    doc_embs = model.encode(
        documents, batch_size=batch_size, normalize_embeddings=True, show_progress_bar=False
    )
    print(f"  -> Encoded {len(documents)} profiles in {time.perf_counter() - t_doc:.1f}s")

    # Single warmup encode so first-query GPU shader compile doesn't skew latency
    _ = model.encode("warmup query", normalize_embeddings=True, **q_kwargs)

    en_metrics, uz_metrics, overlaps = [], [], []
    total_ms = 0.0

    for q in TEST_QUERIES:
        t0 = time.perf_counter()
        en_vec = model.encode(q["en"], normalize_embeddings=True, **q_kwargs)
        uz_vec = model.encode(q["uz"], normalize_embeddings=True, **q_kwargs)
        en_scores = (doc_embs @ en_vec).tolist()
        uz_scores = (doc_embs @ uz_vec).tolist()
        total_ms += (time.perf_counter() - t0) * 1000

        en_idx = sorted(range(len(en_scores)), key=lambda i: en_scores[i], reverse=True)
        uz_idx = sorted(range(len(uz_scores)), key=lambda i: uz_scores[i], reverse=True)

        en_metrics.append(compute_metrics(en_idx, en_scores, q["topic_keywords"]))
        uz_metrics.append(compute_metrics(uz_idx, uz_scores, q["topic_keywords"]))
        overlaps.append(len(set(en_idx[:5]) & set(uz_idx[:5])) / 5.0)

    # Free GPU memory before loading the next model
    del model, doc_embs
    gc.collect()
    if device == "mps":
        torch.mps.empty_cache()

    return en_metrics, uz_metrics, overlaps, total_ms / (len(TEST_QUERIES) * 2)


# === Block 4: Run 3-Way Comparison, Print Table & Save CSV ===
bm25_res = evaluate_bm25()
bge_res = evaluate_dense("BAAI/bge-m3", batch_size=8)
qwen_res = evaluate_dense(
    "Qwen/Qwen3-Embedding-0.6B",
    batch_size=4,            # Gentler on MPS memory for LLM attention
    use_query_prompt=True,
    use_left_pad=True,
    max_seq_len=4096,
)

print("\n=== Per-Domain EN <-> UZ Top-5 Overlap ===")
print(f"  {'Domain':28s} | {'BM25':>6} | {'BGE-M3':>6} | {'Qwen3':>6}")
print("  " + "-" * 55)
rows = []
for i, q in enumerate(TEST_QUERIES):
    b_ov, g_ov, qw_ov = bm25_res[2][i], bge_res[2][i], qwen_res[2][i]
    print(f"  {q['name']:28s} | {b_ov*100:5.0f}% | {g_ov*100:5.0f}% | {qw_ov*100:5.0f}%")
    rows.append({
        "domain": q["name"],
        "bm25_en_r5": bm25_res[0][i][0], "bm25_en_mrr": round(bm25_res[0][i][1], 3),
        "bm25_uz_r5": bm25_res[1][i][0], "bm25_uz_mrr": round(bm25_res[1][i][1], 3),
        "bm25_overlap": b_ov,
        "bge_en_r5": bge_res[0][i][0], "bge_en_mrr": round(bge_res[0][i][1], 3),
        "bge_uz_r5": bge_res[1][i][0], "bge_uz_mrr": round(bge_res[1][i][1], 3),
        "bge_overlap": g_ov,
        "qwen_en_r5": qwen_res[0][i][0], "qwen_en_mrr": round(qwen_res[0][i][1], 3),
        "qwen_uz_r5": qwen_res[1][i][0], "qwen_uz_mrr": round(qwen_res[1][i][1], 3),
        "qwen_overlap": qw_ov,
    })

OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)

print("\n=== Final 3-Way Benchmark Summary (N=10 CS Domains, 87 Verified Faculty) ===")
print(f"{'Model / Language':<20} | {'Recall@5':>8} | {'MRR@5':>7} | {'EN<->UZ Ov.':>11} | {'ms/query':>8}")
print("-" * 66)

table_entries = [
    ("BM25 (EN)", bm25_res[0], bm25_res[2], bm25_res[3]),
    ("BM25 (UZ)", bm25_res[1], None, None),
    ("BGE-M3 (EN)", bge_res[0], bge_res[2], bge_res[3]),
    ("BGE-M3 (UZ)", bge_res[1], None, None),
    ("Qwen3-0.6B (EN)", qwen_res[0], qwen_res[2], qwen_res[3]),
    ("Qwen3-0.6B (UZ)", qwen_res[1], None, None),
]
for label, vals, ovs, ms in table_entries:
    r5 = sum(v[0] for v in vals) / len(vals)
    mrr = sum(v[1] for v in vals) / len(vals)
    ov_str = f"{sum(ovs)/len(ovs)*100:10.1f}%" if ovs is not None else "          —"
    ms_str = f"{ms:7.1f}" if ms is not None else "       —"
    print(f"{label:<20} | {r5:8.2f} | {mrr:7.2f} | {ov_str} | {ms_str}")

print(f"\nSaved detailed results to {OUT_CSV}")

