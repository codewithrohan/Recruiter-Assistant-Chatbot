from __future__ import annotations

import re

from sentence_transformers import SentenceTransformer

from app.schemas import CandidateTextInput, RankItem
from app.services.preprocess import normalize_text, tokenize
from app.services.signal_extractor import filter_meaningful_terms, match_signals

MODEL_NAME = "all-MiniLM-L6-v2"
EMBEDDING_EXPLANATION = f"Semantic similarity using {MODEL_NAME} embeddings."

_model: SentenceTransformer | None = None


def _get_model() -> SentenceTransformer:
    global _model
    if _model is None:
        _model = SentenceTransformer(MODEL_NAME)
    return _model


def _sentences(text: str) -> list[str]:
    cleaned = normalize_text(text)
    if not cleaned:
        return []
    return [segment.strip() for segment in re.split(r"(?<=[.!?])\s+", cleaned) if segment.strip()]


def _best_snippet(candidate_text: str, job_tokens: set[str]) -> str:
    snippets = _sentences(candidate_text)
    if not snippets:
        return ""

    best = ""
    best_overlap = -1
    for snippet in snippets:
        snippet_tokens = set(tokenize(snippet))
        overlap = len(snippet_tokens.intersection(job_tokens))
        if overlap > best_overlap:
            best_overlap = overlap
            best = snippet

    return best[:220]


def _matched_keywords(candidate_text: str, job_tokens: set[str], max_items: int = 6) -> list[str]:
    candidate_tokens = tokenize(candidate_text)
    seen: set[str] = set()
    matches: list[str] = []
    for token in candidate_tokens:
        if token in job_tokens and token not in seen:
            seen.add(token)
            matches.append(token)
            if len(matches) >= max_items:
                break
    return filter_meaningful_terms(matches, max_items=max_items)


def rank_candidates_embedding(
    job_description: str, candidates: list[CandidateTextInput]
) -> list[RankItem]:
    if not candidates:
        return []

    model = _get_model()
    job_text = normalize_text(job_description or "")
    candidate_texts = [normalize_text(candidate.text or "") for candidate in candidates]

    job_embedding = model.encode(job_text, normalize_embeddings=True)
    candidate_embeddings = model.encode(candidate_texts, normalize_embeddings=True)

    scored: list[tuple[CandidateTextInput, float, str, list[str], str]] = []
    job_tokens = set(tokenize(job_text))
    for index, candidate in enumerate(candidates):
        score = float(job_embedding @ candidate_embeddings[index])
        snippet = _best_snippet(candidate_texts[index], job_tokens)
        signals = match_signals(job_text, candidate_texts[index])
        keywords = signals.keywords or _matched_keywords(candidate_texts[index], job_tokens)

        if signals.has_structured_matches():
            explanation = f"{EMBEDDING_EXPLANATION} {signals.summary()}."
        elif keywords:
            explanation = (
                f"{EMBEDDING_EXPLANATION} Shared important terms: {', '.join(keywords[:4])}."
            )
        elif snippet:
            explanation = f"{EMBEDDING_EXPLANATION} Relevant sentence identified."
        else:
            explanation = EMBEDDING_EXPLANATION

        scored.append((candidate, round(score, 6), snippet, keywords, explanation))

    scored.sort(key=lambda item: item[1], reverse=True)

    ranked: list[RankItem] = []
    for rank, (candidate, score, snippet, keywords, explanation) in enumerate(scored, start=1):
        ranked.append(
            RankItem(
                candidate_id=candidate.candidate_id,
                score=score,
                rank=rank,
                explanation=explanation,
                matched_snippet=snippet,
                matched_keywords=keywords,
            )
        )

    return ranked
