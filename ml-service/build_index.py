# === Block 1: Paths & Load Verified OpenAlex Corpus ===
import json
from pathlib import Path
import numpy as np
import torch
from sentence_transformers import SentenceTransformer

SOURCE_PATH = Path("experiments/data/faculty_corpus_verified.jsonl")
OUT_DIR = Path("ml-service/data")
OUT_INDEX = OUT_DIR / "faculty_index.npz"
OUT_META = OUT_DIR / "faculty_metadata.json"
MODEL_NAME = "BAAI/bge-m3"

with SOURCE_PATH.open(encoding="utf-8") as f:
    professors = [json.loads(line) for line in f]
print(f"Loaded {len(professors)} verified OpenAlex faculty profiles.")


# === Block 2: Build Text Profiles & Encode With BAAI/bge-m3 ===
def build_profile_text(prof: dict) -> str:
    topics = " ".join(prof.get("topics", []))
    papers = " ".join(
        f"{p.get('title', '')} {p.get('abstract', '')}"
        for p in prof.get("papers", [])
    )
    return f"{topics} {papers}"

documents = [build_profile_text(p) for p in professors]
device = "mps" if torch.backends.mps.is_available() else "cpu"
print(f"Encoding with {MODEL_NAME} on {device}...")

model = SentenceTransformer(MODEL_NAME, device=device)
embeddings = model.encode(
    documents,
    batch_size=8,
    normalize_embeddings=True,
    show_progress_bar=True,
).astype(np.float32)


# === Block 3: Save Compact Pre-Computed Index & Lightweight UI Metadata ===
OUT_DIR.mkdir(parents=True, exist_ok=True)
np.savez_compressed(OUT_INDEX, embeddings=embeddings)

metadata = []
for p in professors:
    # Keep only lightweight UI fields (topics + optional clickable DOI/OpenAlex links)
    recent_papers = []
    for paper in p.get("papers", [])[:3]:
        work_id = paper.get("work_id", "")
        doi = paper.get("doi")
        url = doi if doi else (work_id if work_id.startswith("http") else f"https://openalex.org/{work_id}")
        recent_papers.append({
            "title": paper.get("title", ""),
            "year": paper.get("year"),
            "url": url,
        })

    metadata.append({
        "professor_id": p.get("professor_id"),
        "name": p.get("name"),
        "university": p.get("university"),
        "country": p.get("country", ""),
        "h_index": p.get("h_index", 0),
        "topics": p.get("topics", []),
        "recent_papers": recent_papers,
        "source": "openalex_unclaimed",  # Makes it easy to label or strip later!
    })

with OUT_META.open("w", encoding="utf-8") as f:
    json.dump(metadata, f, ensure_ascii=False, indent=2)

print(f"Saved index ({embeddings.shape}) -> {OUT_INDEX}")
print(f"Saved metadata ({len(metadata)} profiles) -> {OUT_META}")

