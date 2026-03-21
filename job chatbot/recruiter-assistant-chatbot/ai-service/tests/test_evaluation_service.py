import app.services.evaluation_service as evaluation_service
from app.schemas import (
    EvaluationCandidateInput,
    EvaluationQueryInput,
    EvaluationRequest,
    RankItem,
)


def test_evaluation_service_computes_metrics_and_comparison(monkeypatch):
    def fake_tfidf(_job_description, _candidates):
        return [
            RankItem(candidate_id="a", score=0.95, rank=1, explanation=""),
            RankItem(candidate_id="c", score=0.89, rank=2, explanation=""),
            RankItem(candidate_id="b", score=0.1, rank=3, explanation=""),
        ]

    def fake_embedding(_job_description, _candidates):
        return [
            RankItem(candidate_id="c", score=0.93, rank=1, explanation=""),
            RankItem(candidate_id="a", score=0.91, rank=2, explanation=""),
            RankItem(candidate_id="b", score=0.2, rank=3, explanation=""),
        ]

    monkeypatch.setattr(evaluation_service, "rank_candidates_tfidf", fake_tfidf)
    monkeypatch.setattr(evaluation_service, "rank_candidates_embedding", fake_embedding)

    payload = EvaluationRequest(
        k_values=[1, 2, 3],
        dataset=[
            EvaluationQueryInput(
                query_id="q_demo",
                job_title="Demo Job",
                job_description="Python backend role",
                candidates=[
                    EvaluationCandidateInput(candidate_id="a", text="candidate a", relevance=3),
                    EvaluationCandidateInput(candidate_id="b", text="candidate b", relevance=0),
                    EvaluationCandidateInput(candidate_id="c", text="candidate c", relevance=2),
                ],
            )
        ],
    )

    result = evaluation_service.evaluate_ranking_methods(payload)
    assert result.dataset_name == "custom_request_dataset"
    assert result.query_count == 1
    assert len(result.methods) == 2

    comparison_map = {row.metric: row for row in result.comparison}
    assert comparison_map["ndcg@2"].winner == "tfidf"
    assert comparison_map["precision@1"].winner == "tie"
    assert "mrr" in comparison_map
