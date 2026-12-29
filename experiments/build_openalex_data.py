# === Block 1: Config (Exact Verified OpenAlex IDs) ===
import json
import os
import time
from pathlib import Path
import httpx

OPENALEX_BASE = "https://api.openalex.org"
API_KEY = os.getenv("OPENALEX_API_KEY")  # Optional; free at openalex.org/settings/api
CS_FIELD_ID = "17"                       # OpenAlex Field ID 17 = Computer Science

# Exact verified IDs (fixes the TUIT Samarkand branch bug!)
TARGET_UNIVERSITIES = [
    ("I56085075", "University of Tartu", "EE"),
    ("I106118109", "Eötvös Loránd University", "HU"),
    ("I78650965", "Technische Universität Dresden", "DE"),
    ("I62916508", "Technical University of Munich", "DE"),
    ("I21256249", "Tashkent University of Information Technology", "UZ"),
    ("I47151758", "National University of Uzbekistan", "UZ"),
    ("I4387155254", "New Uzbekistan University", "UZ"),
]

MIN_WORKS = 5
MIN_H_INDEX = 2


def _params(extra: dict) -> dict:
    params = dict(extra)
    if API_KEY:
        params["api_key"] = API_KEY
    return params


def reconstruct_abstract(inverted_index: dict | None) -> str:
    if not inverted_index:
        return ""
    word_positions = [
        (pos, word)
        for word, positions in inverted_index.items()
        for pos in positions
    ]
    word_positions.sort(key=lambda pair: pair[0])
    return " ".join(word for _, word in word_positions)


# === Block 2: Fetch CS Papers & Pick Last Local Author ===
def fetch_cs_papers(client: httpx.Client, inst_id: str, limit: int = 100) -> list[dict]:
    resp = client.get(
        f"{OPENALEX_BASE}/works",
        params=_params({
            "filter": (
                f"authorships.institutions.id:{inst_id},"
                f"primary_topic.field.id:{CS_FIELD_ID},"
                "has_abstract:true,"
                "from_publication_date:2022-01-01"
            ),
            "sort": "cited_by_count:desc",
            "per_page": min(limit, 100),
        }),
        timeout=30.0,
    )
    resp.raise_for_status()
    return resp.json().get("results", [])


def pick_last_local_author(authorships: list[dict], target_inst_id: str) -> dict | None:
    for entry in reversed(authorships):
        inst_ids = [
            inst["id"].split("/")[-1]
            for inst in entry.get("institutions", [])
            if inst.get("id")
        ]
        if target_inst_id in inst_ids and entry.get("author", {}).get("id"):
            return entry["author"]
    return None


# === Block 3: NEW — Verify Current University & Seniority via /authors ===
def fetch_author_metadata(client: httpx.Client, author_ids: list[str]) -> dict[str, dict]:
    """Batch-fetch /authors profiles (50 IDs per request) to verify current affiliation."""
    metadata: dict[str, dict] = {}
    for i in range(0, len(author_ids), 50):
        batch = "|".join(author_ids[i:i + 50])
        resp = client.get(
            f"{OPENALEX_BASE}/authors",
            params=_params({
                "filter": f"openalex:{batch}",
                "per_page": 50,
            }),
            timeout=30.0,
        )
        resp.raise_for_status()
        for a in resp.json().get("results", []):
            aid = a["id"].split("/")[-1]
            current_insts = [
                inst["id"].split("/")[-1]
                for inst in a.get("last_known_institutions", [])
                if inst.get("id")
            ]
            metadata[aid] = {
                "current_inst_ids": current_insts,
                "works_count": a.get("works_count", 0),
                "h_index": a.get("summary_stats", {}).get("h_index", 0),
            }
        time.sleep(0.2)
    return metadata


# === Block 4: Group, Verify, Filter & Save ===
def main():
    out_path = Path("experiments/data/faculty_corpus_verified.jsonl")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    candidates: dict[str, dict] = {}

    with httpx.Client() as client:
        for inst_id, uni_name, country in TARGET_UNIVERSITIES:
            print(f"Fetching CS papers for {uni_name} ({inst_id})...")
            works = fetch_cs_papers(client, inst_id, limit=100)
            print(f"  -> Retrieved {len(works)} papers")

            for work in works:
                abstract = reconstruct_abstract(work.get("abstract_inverted_index"))
                if len(abstract.split()) < 30:
                    continue
                author = pick_last_local_author(work.get("authorships", []), inst_id)
                if not author:
                    continue

                prof_id = author["id"].split("/")[-1]
                if prof_id not in candidates:
                    candidates[prof_id] = {
                        "professor_id": prof_id,
                        "name": author.get("display_name", "Unknown"),
                        "university": uni_name,
                        "institution_id": inst_id,
                        "country": country,
                        "topics": set(),
                        "papers": [],
                    }

                for topic in work.get("topics", [])[:3]:
                    if topic.get("display_name"):
                        candidates[prof_id]["topics"].add(topic["display_name"])

                candidates[prof_id]["papers"].append({
                    "work_id": work["id"].split("/")[-1],
                    "title": work.get("title", ""),
                    "year": work.get("publication_year"),
                    "cited_by_count": work.get("cited_by_count", 0),
                    "abstract": abstract[:1500],
                })
            time.sleep(0.2)

        # Only verify candidates who have >= 2 papers
        multi_paper = {pid: p for pid, p in candidates.items() if len(p["papers"]) >= 2}
        print(f"\nVerifying {len(multi_paper)} candidates via /authors endpoint...")
        author_meta = fetch_author_metadata(client, list(multi_paper.keys()))

    dropped_moved = 0
    dropped_junior = 0
    verified = []

    for pid, prof in multi_paper.items():
        meta = author_meta.get(pid)
        if not meta:
            continue
        if prof["institution_id"] not in meta["current_inst_ids"]:
            dropped_moved += 1
            continue
        if meta["works_count"] < MIN_WORKS or meta["h_index"] < MIN_H_INDEX:
            dropped_junior += 1
            continue

        prof["topics"] = sorted(prof["topics"])
        prof["works_count"] = meta["works_count"]
        prof["h_index"] = meta["h_index"]
        verified.append(prof)

    with out_path.open("w", encoding="utf-8") as f:
        for prof in verified:
            f.write(json.dumps(prof, ensure_ascii=False) + "\n")

    print(f"Dropped (moved universities): {dropped_moved}")
    print(f"Dropped (low works/h-index):  {dropped_junior}")
    print(f"Saved {len(verified)} VERIFIED faculty profiles to {out_path}")


if __name__ == "__main__":
    main()

