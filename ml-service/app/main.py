# === Block 1: FastAPI App & Lifespan Startup Hook ===
from contextlib import asynccontextmanager
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.engine import engine
from app.schemas import (
    EmbedRequest,
    EmbedResponse,
    FacultyMatchItem,
    FacultyMatchRequest,
    FacultyMatchResponse,
    HealthResponse,
    ProjectMatchItem,
    ProjectMatchRequest,
    ProjectMatchResponse,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Load BGE-M3 + optional fallback index ONCE when the server boots
    engine.load()
    yield


app = FastAPI(
    title="ResearchHub ML Matching Service",
    version="0.1.0",
    description="Cross-lingual (EN/UZ) neural matching for recruiting research projects and faculty.",
    lifespan=lifespan,
)

cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://localhost:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in cors_origins if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


# === Block 2: Health & Stateless Embedding Endpoints ===
@app.get("/health", response_model=HealthResponse)
def health():
    return HealthResponse(
        status="ok",
        model=engine.model_name,
        device=engine.device,
        fallback_enabled=engine.fallback_enabled,
        fallback_profiles_loaded=len(engine.faculty_metadata),
    )


@app.post("/v1/embed", response_model=EmbedResponse)
def embed(req: EmbedRequest):
    """Used by Spring Boot whenever a professor creates or updates a project."""
    vectors = engine.embed_texts(req.texts)
    dims = len(vectors[0]) if vectors else 0
    return EmbedResponse(model=engine.model_name, dimensions=dims, embeddings=vectors)


# === Block 3: Matching Endpoints (Projects Primary + Faculty Cold-Start Fallback) ===
@app.post("/v1/match/projects", response_model=ProjectMatchResponse)
def match_projects(req: ProjectMatchRequest):
    """Ranks active on-platform recruiting projects against a student's EN/UZ query."""
    candidates = req.projects
    if req.regionFocus:
        target = req.regionFocus.lower()
        candidates = [p for p in candidates if target in p.regionFocus.lower()]

    if not candidates:
        return ProjectMatchResponse(
            query=req.query, model=engine.model_name, latency_ms=0.0, results=[]
        )

    texts = [p.to_embedding_text() for p in candidates]
    precomputed = [p.embedding for p in candidates]
    ranked, latency_ms = engine.match_projects(
        query=req.query,
        project_texts=texts,
        project_embeddings=precomputed,
        top_k=req.top_k,
    )

    items = []
    for idx, score in ranked:
        if score < req.min_score:
            continue
        p = candidates[idx]
        items.append(
            ProjectMatchItem(
                id=p.id,
                professorId=p.professorId,
                title=p.title,
                field=p.field,
                regionFocus=p.regionFocus,
                match_score=round(score, 4),
            )
        )

    return ProjectMatchResponse(
        query=req.query,
        model=engine.model_name,
        latency_ms=round(latency_ms, 2),
        results=items,
    )


@app.post("/v1/match/faculty", response_model=FacultyMatchResponse)
def match_faculty(req: FacultyMatchRequest):
    """Cold-start fallback over verified OpenAlex faculty (disable via ENABLE_OPENALEX_FALLBACK=false)."""
    matches, latency_ms = engine.match_faculty(
        query=req.query,
        top_k=req.top_k,
        country=req.country,
        university=req.university,
        min_h_index=req.min_h_index,
    )
    items = [
        FacultyMatchItem(**prof, match_score=round(score, 4))
        for prof, score in matches
    ]
    return FacultyMatchResponse(
        query=req.query,
        model=engine.model_name,
        fallback_enabled=engine.fallback_enabled,
        latency_ms=round(latency_ms, 2),
        results=items,
    )

