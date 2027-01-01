# === Block 1: Imports & Health / Embedding Schemas ===
from pydantic import BaseModel, ConfigDict, Field


class HealthResponse(BaseModel):
    status: str
    model: str
    device: str
    fallback_enabled: bool
    fallback_profiles_loaded: int


class EmbedRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, description="Texts to encode with BGE-M3")


class EmbedResponse(BaseModel):
    model: str
    dimensions: int
    embeddings: list[list[float]]


# === Block 2: Open Recruiting Project Schemas (Matches backend/openapi.yaml) ===
class ProjectCandidate(BaseModel):
    """Matches Spring Boot's ProjectResponseBase; ignores extra UI fields cleanly."""
    model_config = ConfigDict(extra="ignore")

    id: str
    professorId: str | None = None
    title: str
    description: str
    field: str = ""
    regionFocus: str = ""
    requirements: str = ""
    status: str | None = None
    # Optional: pass pre-computed 1,024-dim vector from Postgres to skip re-encoding
    embedding: list[float] | None = None

    def to_embedding_text(self) -> str:
        parts = [
            f"Title: {self.title}",
            f"Field: {self.field}" if self.field else "",
            f"Description: {self.description}",
            f"Requirements: {self.requirements}" if self.requirements else "",
        ]
        return "\n".join(p for p in parts if p)


class ProjectMatchRequest(BaseModel):
    query: str = Field(..., min_length=2, description="Student interest query (EN or UZ)")
    projects: list[ProjectCandidate] = Field(..., description="Open recruiting projects to rank")
    top_k: int = Field(default=10, ge=1, le=50)
    regionFocus: str | None = Field(default=None, description="Optional region filter")
    min_score: float = Field(default=0.0, ge=-1.0, le=1.0)


class ProjectMatchItem(BaseModel):
    id: str
    professorId: str | None = None
    title: str
    field: str
    regionFocus: str
    match_score: float


class ProjectMatchResponse(BaseModel):
    query: str
    model: str
    latency_ms: float
    results: list[ProjectMatchItem]


# === Block 3: Toggleable OpenAlex Faculty Fallback Schemas ===
class FacultyPaper(BaseModel):
    title: str
    year: int | None = None
    url: str


class FacultyMatchRequest(BaseModel):
    query: str = Field(..., min_length=2, description="Student interest query (EN or UZ)")
    top_k: int = Field(default=5, ge=1, le=20)
    country: str | None = Field(default=None, description="2-letter code, e.g. DE, HU, EE, UZ")
    university: str | None = Field(default=None, description="Substring match on university name")
    min_h_index: int | None = Field(default=None, ge=0)


class FacultyMatchItem(BaseModel):
    professor_id: str
    name: str
    university: str
    country: str
    h_index: int
    topics: list[str]
    recent_papers: list[FacultyPaper]
    source: str
    match_score: float


class FacultyMatchResponse(BaseModel):
    query: str
    model: str
    fallback_enabled: bool
    latency_ms: float
    results: list[FacultyMatchItem]

