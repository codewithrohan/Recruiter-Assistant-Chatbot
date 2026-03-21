from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Callable

from app.schemas import (
    CandidateTextInput,
    EvaluationComparisonRow,
    EvaluationQueryInput,
    EvaluationRequest,
    EvaluationResponse,
    MethodEvaluationOutput,
    MethodMetricSummary,
    QueryMethodResult,
    RankItem,
)
from app.services.embedding_ranker import rank_candidates_embedding
from app.services.tfidf_ranker import rank_candidates_tfidf

DEFAULT_K_VALUES = [1, 3, 5]
DEFAULT_DATASET_FILE = (
    Path(__file__).resolve().parent.parent / "data" / "evaluation_dataset.json"
)


def _sanitize_k_values(values: list[int]) -> list[int]:
    if not values:
        return DEFAULT_K_VALUES

    cleaned = sorted({int(value) for value in values if int(value) > 0})
    return cleaned or DEFAULT_K_VALUES


def _precision_at_k(ranked_ids: list[str], relevant_ids: set[str], k: int) -> float:
    if k <= 0:
        return 0.0
    top_k = ranked_ids[:k]
    relevant_count = sum(1 for candidate_id in top_k if candidate_id in relevant_ids)
    return relevant_count / k


def _recall_at_k(ranked_ids: list[str], relevant_ids: set[str], k: int) -> float:
    if not relevant_ids:
        return 0.0
    top_k = ranked_ids[:k]
    relevant_count = sum(1 for candidate_id in top_k if candidate_id in relevant_ids)
    return relevant_count / len(relevant_ids)


def _dcg_at_k(ranked_ids: list[str], relevance_map: dict[str, int], k: int) -> float:
    dcg = 0.0
    for index, candidate_id in enumerate(ranked_ids[:k], start=1):
        relevance = relevance_map.get(candidate_id, 0)
        if relevance <= 0:
            continue
        dcg += relevance / math.log2(index + 1)
    return dcg


def _ndcg_at_k(ranked_ids: list[str], relevance_map: dict[str, int], k: int) -> float:
    actual_dcg = _dcg_at_k(ranked_ids, relevance_map, k)
    ideal_ids = [
        candidate_id
        for candidate_id, _ in sorted(
            relevance_map.items(),
            key=lambda item: item[1],
            reverse=True,
        )
    ]
    ideal_dcg = _dcg_at_k(ideal_ids, relevance_map, k)
    if ideal_dcg == 0:
        return 0.0
    return actual_dcg / ideal_dcg


def _mrr(ranked_ids: list[str], relevant_ids: set[str]) -> float:
    for index, candidate_id in enumerate(ranked_ids, start=1):
        if candidate_id in relevant_ids:
            return 1.0 / index
    return 0.0


def _compute_metrics(
    ranked_items: list[RankItem],
    relevance_map: dict[str, int],
    k_values: list[int],
) -> dict[str, float]:
    ranked_ids = [item.candidate_id for item in sorted(ranked_items, key=lambda item: item.rank)]
    relevant_ids = {candidate_id for candidate_id, value in relevance_map.items() if value > 0}

    metric_values: dict[str, float] = {}
    for k in k_values:
        metric_values[f"precision@{k}"] = _precision_at_k(ranked_ids, relevant_ids, k)
        metric_values[f"recall@{k}"] = _recall_at_k(ranked_ids, relevant_ids, k)
        metric_values[f"ndcg@{k}"] = _ndcg_at_k(ranked_ids, relevance_map, k)

    metric_values["mrr"] = _mrr(ranked_ids, relevant_ids)
    return metric_values


def _average_metrics(per_query_metrics: list[dict[str, float]]) -> dict[str, float]:
    if not per_query_metrics:
        return {}

    keys = per_query_metrics[0].keys()
    averages: dict[str, float] = {}
    for key in keys:
        averages[key] = sum(metrics[key] for metrics in per_query_metrics) / len(per_query_metrics)
    return averages


def _to_metric_list(metrics: dict[str, float]) -> list[MethodMetricSummary]:
    return [MethodMetricSummary(metric=key, value=round(value, 6)) for key, value in metrics.items()]


def _evaluate_method(
    method: str,
    queries: list[EvaluationQueryInput],
    k_values: list[int],
    ranker: Callable[[str, list[CandidateTextInput]], list[RankItem]],
) -> MethodEvaluationOutput:
    per_query_outputs: list[QueryMethodResult] = []
    per_query_metric_dicts: list[dict[str, float]] = []

    for query in queries:
        candidate_inputs = [
            CandidateTextInput(candidate_id=candidate.candidate_id, text=candidate.text)
            for candidate in query.candidates
        ]
        ranked_items = ranker(query.job_description, candidate_inputs)
        relevance_map = {
            candidate.candidate_id: int(candidate.relevance)
            for candidate in query.candidates
        }

        metrics = _compute_metrics(
            ranked_items=ranked_items,
            relevance_map=relevance_map,
            k_values=k_values,
        )
        per_query_metric_dicts.append(metrics)

        total_relevant = sum(1 for value in relevance_map.values() if value > 0)
        per_query_outputs.append(
            QueryMethodResult(
                query_id=query.query_id,
                job_title=query.job_title,
                total_candidates=len(query.candidates),
                total_relevant=total_relevant,
                metrics=_to_metric_list(metrics),
            )
        )

    macro_metrics = _average_metrics(per_query_metric_dicts)
    return MethodEvaluationOutput(
        method=method,
        macro_metrics=_to_metric_list(macro_metrics),
        per_query=per_query_outputs,
    )


def _comparison_rows(
    tfidf_metrics: list[MethodMetricSummary],
    embedding_metrics: list[MethodMetricSummary],
) -> list[EvaluationComparisonRow]:
    tfidf_map = {item.metric: item.value for item in tfidf_metrics}
    embedding_map = {item.metric: item.value for item in embedding_metrics}

    rows: list[EvaluationComparisonRow] = []
    metric_order = list(tfidf_map.keys())
    for metric in metric_order:
        tfidf_value = tfidf_map.get(metric, 0.0)
        embedding_value = embedding_map.get(metric, 0.0)
        if embedding_value > tfidf_value:
            winner = "embedding"
        elif tfidf_value > embedding_value:
            winner = "tfidf"
        else:
            winner = "tie"

        rows.append(
            EvaluationComparisonRow(
                metric=metric,
                tfidf=tfidf_value,
                embedding=embedding_value,
                winner=winner,
            )
        )

    return rows


def _load_default_dataset() -> tuple[str, list[EvaluationQueryInput]]:
    with DEFAULT_DATASET_FILE.open("r", encoding="utf-8") as dataset_file:
        payload = json.load(dataset_file)

    dataset_name = payload.get("dataset_name", "controlled_eval_v1")
    queries = [EvaluationQueryInput(**query) for query in payload.get("queries", [])]
    return dataset_name, queries


def evaluate_ranking_methods(payload: EvaluationRequest) -> EvaluationResponse:
    k_values = _sanitize_k_values(payload.k_values)

    if payload.dataset:
        dataset_name = "custom_request_dataset"
        queries = payload.dataset
    else:
        dataset_name, queries = _load_default_dataset()

    tfidf_output = _evaluate_method(
        method="tfidf",
        queries=queries,
        k_values=k_values,
        ranker=rank_candidates_tfidf,
    )
    embedding_output = _evaluate_method(
        method="embedding",
        queries=queries,
        k_values=k_values,
        ranker=rank_candidates_embedding,
    )

    return EvaluationResponse(
        dataset_name=dataset_name,
        query_count=len(queries),
        k_values=k_values,
        methods=[tfidf_output, embedding_output],
        comparison=_comparison_rows(
            tfidf_metrics=tfidf_output.macro_metrics,
            embedding_metrics=embedding_output.macro_metrics,
        ),
    )

