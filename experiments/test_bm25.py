# === Block 1: Load Our 87 Verified Professors ===
import json
import re
from rank_bm25 import BM25Okapi

DATA_PATH = "experiments/data/faculty_corpus_verified.jsonl"

with open(DATA_PATH, encoding="utf-8") as f:
    professors = [json.loads(line) for line in f]

print(f"Loaded {len(professors)} verified professors.")


# === Block 2: Turn Each Professor Into Searchable Text & Build BM25 Index ===
def tokenize(text: str) -> list[str]:
    """Lowercase and split text into simple alphanumeric word tokens."""
    return re.findall(r"[a-zA-Z0-9']+", text.lower())

def build_profile_text(prof: dict) -> str:
    """Combine a professor's topics + paper titles/abstracts into one document."""
    topics = " ".join(prof.get("topics", []))
    papers = " ".join(
        f"{p.get('title', '')} {p.get('abstract', '')}"
        for p in prof.get("papers", [])
    )
    return f"{topics} {papers}"

documents = [build_profile_text(p) for p in professors]
tokenized_docs = [tokenize(doc) for doc in documents]
bm25 = BM25Okapi(tokenized_docs)


# === Block 3: Search With English vs. Uzbek Student Queries ===
def search(query: str, top_k: int = 3):
    print(f"\nQuery: {query!r}")
    scores = bm25.get_scores(tokenize(query))
    top_indices = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)[:top_k]

    for rank, idx in enumerate(top_indices, start=1):
        p = professors[idx]
        print(f"  {rank}. [{scores[idx]:5.2f}] {p['name']} ({p['university']})")
        print(f"       Topics: {', '.join(p['topics'][:3])}")

# 1. English cold-start student query
search("deep learning for medical image segmentation and computer vision")

# 2. Same meaning, written in Uzbek (how a student on ResearchHub might write!)
search("tibbiy tasvirlarni tahlil qilish va kompyuter korishi uchun chuqur organish")

