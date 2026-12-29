# === Block 1: Load Verified Professors & Pick Best Hardware (M3 Pro GPU) ===
import json
import torch
from sentence_transformers import SentenceTransformer

DATA_PATH = "experiments/data/faculty_corpus_verified.jsonl"

# Use Apple Silicon GPU (mps) if available, otherwise fall back to CPU
device = "mps" if torch.backends.mps.is_available() else "cpu"
print(f"Using device: {device}")

with open(DATA_PATH, encoding="utf-8") as f:
    professors = [json.loads(line) for line in f]
print(f"Loaded {len(professors)} verified professors.")


# === Block 2: Build Text Profiles & Load BAAI/bge-m3 ===
def build_profile_text(prof: dict) -> str:
    topics = " ".join(prof.get("topics", []))
    papers = " ".join(
        f"{p.get('title', '')} {p.get('abstract', '')}"
        for p in prof.get("papers", [])
    )
    return f"{topics} {papers}"

documents = [build_profile_text(p) for p in professors]

print("Loading BAAI/bge-m3 (first run downloads ~2.2GB and caches it locally)...")
model = SentenceTransformer("BAAI/bge-m3", device=device)


# === Block 3: Turn All 87 Professors Into 1,024-Number Vectors ===
print("Encoding 87 professor profiles...")
doc_embeddings = model.encode(
    documents,
    batch_size=8,
    normalize_embeddings=True,   # Makes dot-product equal cosine similarity (-1 to 1)
    show_progress_bar=True,
)


# === Block 4: Search With the Exact Same English & Uzbek Queries ===
def search(query: str, top_k: int = 3):
    print(f"\nQuery: {query!r}")
    query_vec = model.encode(query, normalize_embeddings=True)
    # Cosine similarity = dot product when vectors are normalized
    scores = doc_embeddings @ query_vec
    top_indices = scores.argsort()[::-1][:top_k]

    for rank, idx in enumerate(top_indices, start=1):
        p = professors[idx]
        print(f"  {rank}. [{scores[idx]:.3f}] {p['name']} ({p['university']})")
        print(f"       Topics: {', '.join(p['topics'][:3])}")

search("deep learning for medical image segmentation and computer vision")
search("tibbiy tasvirlarni tahlil qilish va kompyuter korishi uchun chuqur organish")

