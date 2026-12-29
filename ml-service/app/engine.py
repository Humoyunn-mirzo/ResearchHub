# === Block 1: Imports, Paths & Engine Configuration ===
import json
import os
import time
from pathlib import Path
import numpy as np
import torch
from sentence_transformers import SentenceTransformer

BASE_DIR = Path(__file__).resolve().parent.parent  # ml-service/
DEFAULT_INDEX_PATH = BASE_DIR / "data" / "faculty_index.npz"
DEFAULT_META_PATH = BASE_DIR / "data" / "faculty_metadata.json"


def _detect_device() -> str:
    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


# === Block 2: MatchingEngine Class (Startup Load + Stateless Embedding) ===
class MatchingEngine:
    def __init__(self) -> None:
        self.model_name = os.getenv("EMBEDDING_MODEL", "BAAI/bge-m3")
        self.fallback_enabled = os.getenv("ENABLE_OPENALEX_FALLBACK", "true").lower() in {
            "1", "true", "yes"
        }
        self.device = _detect_device()
        self.model: SentenceTransformer | None = None

        # Optional MVP cold-start fallback (loaded only if enabled)
        self.faculty_embeddings: np.ndarray | None = None
        self.faculty_metadata: list[dict] = []

    def load(self) -> None:
        """Called ONCE at FastAPI server startup via lifespan."""
        print(f"[ml-service] Loading {self.model_name} on {self.device}...")
        self.model = SentenceTransformer(self.model_name, device=self.device)
        # Single warmup call so the first live user query isn't slow
        _ = self.model.encode("warmup", normalize_embeddings=True)

        if self.fallback_enabled and DEFAULT_INDEX_PATH.exists() and DEFAULT_META_PATH.exists():
            data = np.load(DEFAULT_INDEX_PATH)
            self.faculty_embeddings = data["embeddings"].astype(np.float32)
            with DEFAULT_META_PATH.open(encoding="utf-8") as f:
                self.faculty_metadata = json.load(f)
            print(
                f"[ml-service] Loaded OpenAlex fallback index: "
                f"{len(self.faculty_metadata)} profiles."
            )
        else:
            print("[ml-service] OpenAlex fallback disabled or index not found (pure on-platform mode).")

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Encodes one or more texts into normalized 1,024-dim vectors."""
        if not texts:
            return []
        assert self.model is not None, "Engine not loaded."
        vecs = self.model.encode(
            texts,
            batch_size=8,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return vecs.astype(np.float32).tolist()


# === Block 3: Project Matching (Primary) & Faculty Fallback (Toggleable) ===
    def match_projects(
        self,
        query: str,
        project_texts: list[str],
        project_embeddings: list[list[float] | None],
        top_k: int = 10,
    ) -> tuple[list[tuple[int, float]], float]:
        """Ranks open recruiting projects against a student's EN/UZ query."""
        assert self.model is not None, "Engine not loaded."
        if not project_texts:
            return [], 0.0

        t0 = time.perf_counter()
        query_vec = self.model.encode(query, normalize_embeddings=True).astype(np.float32)

        # Use pre-computed vectors if Spring Boot passed them; embed any missing ones on the fly
        missing_indices = [i for i, emb in enumerate(project_embeddings) if emb is None]
        if missing_indices:
            missing_texts = [project_texts[i] for i in missing_indices]
            computed = self.model.encode(
                missing_texts, batch_size=8, normalize_embeddings=True, show_progress_bar=False
            )
            for idx, vec in zip(missing_indices, computed):
                project_embeddings[idx] = vec.astype(np.float32).tolist()

        matrix = np.asarray(project_embeddings, dtype=np.float32)
        # Ensure unit length in case caller stored unnormalized vectors
        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        matrix = matrix / np.maximum(norms, 1e-12)

        scores = matrix @ query_vec
        ranked_indices = np.argsort(scores)[::-1][:top_k]
        latency_ms = (time.perf_counter() - t0) * 1000
        return [(int(i), float(scores[i])) for i in ranked_indices], latency_ms

    def match_faculty(
        self,
        query: str,
        top_k: int = 5,
        country: str | None = None,
        university: str | None = None,
        min_h_index: int | None = None,
    ) -> tuple[list[tuple[dict, float]], float]:
        """Cold-start mentor fallback over pre-computed OpenAlex profiles."""
        assert self.model is not None, "Engine not loaded."
        if not self.fallback_enabled or self.faculty_embeddings is None:
            return [], 0.0

        t0 = time.perf_counter()
        # Apply optional metadata filters before scoring
        valid_indices = []
        for idx, prof in enumerate(self.faculty_metadata):
            if country and prof.get("country", "").upper() != country.upper():
                continue
            if university and university.lower() not in prof.get("university", "").lower():
                continue
            if min_h_index is not None and prof.get("h_index", 0) < min_h_index:
                continue
            valid_indices.append(idx)

        if not valid_indices:
            return [], (time.perf_counter() - t0) * 1000

        query_vec = self.model.encode(query, normalize_embeddings=True).astype(np.float32)
        sub_matrix = self.faculty_embeddings[valid_indices]
        scores = sub_matrix @ query_vec

        order = np.argsort(scores)[::-1][:top_k]
        results = [(self.faculty_metadata[valid_indices[int(i)]], float(scores[i])) for i in order]
        latency_ms = (time.perf_counter() - t0) * 1000
        return results, latency_ms


engine = MatchingEngine()

