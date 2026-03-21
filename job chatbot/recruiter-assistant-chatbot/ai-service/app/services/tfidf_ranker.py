import math
from collections import Counter

from app.schemas import CandidateTextInput, RankItem
from app.services.preprocess import tokenize
from app.services.signal_extractor import filter_meaningful_terms, match_signals

TFIDF_EXPLANATION = "Matched on key terms from the job description using TF-IDF baseline"


def _term_frequency(tokens: list[str]) -> dict[str, float]:
    total = len(tokens) or 1
    counts = Counter(tokens)
    return {term: count / total for term, count in counts.items()}


def _build_tfidf_vectors(documents: list[str]) -> list[dict[str, float]]:
    tokenized_docs = [tokenize(document or "") for document in documents]
    total_docs = len(tokenized_docs)
    doc_frequency: Counter[str] = Counter()

    for tokens in tokenized_docs:
        for term in set(tokens):
            doc_frequency[term] += 1

    tfidf_vectors: list[dict[str, float]] = []
    for tokens in tokenized_docs:
        tf = _term_frequency(tokens)
        vector: dict[str, float] = {}
        for term, term_tf in tf.items():
            df = doc_frequency.get(term, 0)
            idf = math.log((total_docs + 1) / (df + 1)) + 1
            vector[term] = term_tf * idf
        tfidf_vectors.append(vector)

    return tfidf_vectors


def _cosine_similarity(a: dict[str, float], b: dict[str, float]) -> float:
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0

    for value in a.values():
        norm_a += value * value

    for value in b.values():
        norm_b += value * value

    for term, value_a in a.items():
        value_b = b.get(term, 0.0)
        dot += value_a * value_b

    if not norm_a or not norm_b:
        return 0.0

    return dot / (math.sqrt(norm_a) * math.sqrt(norm_b))


def _top_overlap_terms(
    job_vector: dict[str, float], candidate_vector: dict[str, float], max_items: int = 6
) -> list[str]:
    overlaps: list[tuple[str, float]] = []
    for term, job_weight in job_vector.items():
        candidate_weight = candidate_vector.get(term, 0.0)
        if candidate_weight > 0:
            overlaps.append((term, job_weight * candidate_weight))

    overlaps.sort(key=lambda item: item[1], reverse=True)
    return [term for term, _ in overlaps[:max_items]]


def rank_candidates_tfidf(job_description: str, candidates: list[CandidateTextInput]) -> list[RankItem]:
    if not candidates:
        return []

    documents = [job_description] + [candidate.text or "" for candidate in candidates]
    vectors = _build_tfidf_vectors(documents)
    job_vector = vectors[0]

    scored: list[tuple[CandidateTextInput, float, list[str], str]] = []
    for index, candidate in enumerate(candidates):
        candidate_vector = vectors[index + 1]
        score = _cosine_similarity(job_vector, candidate_vector)
        signals = match_signals(job_description, candidate.text or "")

        keywords = signals.keywords
        if not keywords:
            overlap_terms = _top_overlap_terms(job_vector, candidate_vector)
            keywords = filter_meaningful_terms(overlap_terms)

        if signals.has_structured_matches():
            explanation = f"TF-IDF overlap on job signals ({signals.summary()})."
        elif keywords:
            explanation = f"TF-IDF overlap on relevant terms: {', '.join(keywords[:4])}."
        else:
            explanation = TFIDF_EXPLANATION
        scored.append((candidate, round(score, 6), keywords, explanation))

    scored.sort(key=lambda item: item[1], reverse=True)

    ranked: list[RankItem] = []
    for rank, (candidate, score, keywords, explanation) in enumerate(scored, start=1):
        ranked.append(
            RankItem(
                candidate_id=candidate.candidate_id,
                score=score,
                rank=rank,
                explanation=explanation,
                matched_keywords=keywords,
            )
        )

    return ranked
