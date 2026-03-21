from fastapi.testclient import TestClient

import app.main as main_module
from app.main import app
from app.schemas import (
    EvaluationComparisonRow,
    EvaluationResponse,
    MethodEvaluationOutput,
    MethodMetricSummary,
    QueryMethodResult,
    RankItem,
)

client = TestClient(app)


def test_extract_text_txt():
    response = client.post(
        "/extract-text",
        files={"file": ("sample.txt", b"Python   developer\n\n\nwith FastAPI", "text/plain")},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["extracted_text"] == "Python developer\n\nwith FastAPI"


def test_extract_text_rejects_unsupported_type():
    response = client.post(
        "/extract-text",
        files={"file": ("sample.docx", b"binary-data", "application/octet-stream")},
    )

    assert response.status_code == 400
    assert "Unsupported CV file type" in response.json()["detail"]


def test_rank_tfidf_endpoint():
    response = client.post(
        "/rank/tfidf",
        json={
            "job_description": "Python FastAPI AWS",
            "candidates": [
                {"candidate_id": "c1", "text": "Python FastAPI AWS engineer"},
                {"candidate_id": "c2", "text": "React TypeScript UI developer"},
            ],
        },
    )

    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) == 2
    assert results[0]["candidate_id"] == "c1"
    assert results[0]["score"] >= results[1]["score"]


def test_rank_embedding_endpoint_with_monkeypatch(monkeypatch):
    def fake_rank_embedding(job_description, candidates):
        return [
            RankItem(
                candidate_id=candidates[0].candidate_id,
                score=0.91,
                rank=1,
                explanation="Embedding mock response.",
                matched_snippet="Relevant sentence.",
                matched_keywords=["python"],
            )
        ]

    monkeypatch.setattr(main_module, "rank_candidates_embedding", fake_rank_embedding)

    response = client.post(
        "/rank/embedding",
        json={
            "job_description": "Python engineer",
            "candidates": [{"candidate_id": "c1", "text": "Python experience"}],
        },
    )

    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) == 1
    assert results[0]["candidate_id"] == "c1"
    assert results[0]["matched_keywords"] == ["python"]


def test_evaluate_endpoint_with_monkeypatch(monkeypatch):
    def fake_evaluate(_payload):
        return EvaluationResponse(
            dataset_name="mock_dataset",
            query_count=1,
            k_values=[1, 3, 5],
            methods=[
                MethodEvaluationOutput(
                    method="tfidf",
                    macro_metrics=[MethodMetricSummary(metric="mrr", value=0.8)],
                    per_query=[
                        QueryMethodResult(
                            query_id="q1",
                            job_title="Mock Job",
                            total_candidates=2,
                            total_relevant=1,
                            metrics=[MethodMetricSummary(metric="mrr", value=0.8)],
                        )
                    ],
                ),
                MethodEvaluationOutput(
                    method="embedding",
                    macro_metrics=[MethodMetricSummary(metric="mrr", value=1.0)],
                    per_query=[],
                ),
            ],
            comparison=[
                EvaluationComparisonRow(
                    metric="mrr",
                    tfidf=0.8,
                    embedding=1.0,
                    winner="embedding",
                )
            ],
        )

    monkeypatch.setattr(main_module, "evaluate_ranking_methods", fake_evaluate)

    response = client.post("/evaluate", json={})
    assert response.status_code == 200
    payload = response.json()
    assert payload["dataset_name"] == "mock_dataset"
    assert payload["comparison"][0]["winner"] == "embedding"
