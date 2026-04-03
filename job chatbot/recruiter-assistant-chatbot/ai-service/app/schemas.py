from pydantic import BaseModel, Field


class ExtractTextResponse(BaseModel):
    extracted_text: str


class ExtractNameEmailRequest(BaseModel):
    text: str = ""
    filename: str = ""


class ExtractNameEmailResponse(BaseModel):
    name: str
    email: str


class CandidateTextInput(BaseModel):
    candidate_id: str
    text: str = ""


class RankTfidfRequest(BaseModel):
    job_description: str = ""
    candidates: list[CandidateTextInput] = Field(default_factory=list)


class RankItem(BaseModel):
    candidate_id: str
    score: float
    rank: int
    explanation: str
    matched_snippet: str = ""
    matched_keywords: list[str] = Field(default_factory=list)


class RankTfidfResponse(BaseModel):
    results: list[RankItem] = Field(default_factory=list)


class RankEmbeddingRequest(BaseModel):
    job_description: str = ""
    candidates: list[CandidateTextInput] = Field(default_factory=list)


class RankEmbeddingResponse(BaseModel):
    results: list[RankItem] = Field(default_factory=list)


class EvaluationCandidateInput(BaseModel):
    candidate_id: str
    text: str = ""
    relevance: int = 0


class EvaluationQueryInput(BaseModel):
    query_id: str
    job_title: str = ""
    job_description: str = ""
    candidates: list[EvaluationCandidateInput] = Field(default_factory=list)


class EvaluationRequest(BaseModel):
    k_values: list[int] = Field(default_factory=lambda: [1, 3, 5])
    dataset: list[EvaluationQueryInput] = Field(default_factory=list)


class MethodMetricSummary(BaseModel):
    metric: str
    value: float


class QueryMethodResult(BaseModel):
    query_id: str
    job_title: str
    total_candidates: int
    total_relevant: int
    metrics: list[MethodMetricSummary] = Field(default_factory=list)


class MethodEvaluationOutput(BaseModel):
    method: str
    macro_metrics: list[MethodMetricSummary] = Field(default_factory=list)
    per_query: list[QueryMethodResult] = Field(default_factory=list)


class EvaluationComparisonRow(BaseModel):
    metric: str
    tfidf: float
    embedding: float
    winner: str


class EvaluationResponse(BaseModel):
    dataset_name: str
    query_count: int
    k_values: list[int]
    methods: list[MethodEvaluationOutput] = Field(default_factory=list)
    comparison: list[EvaluationComparisonRow] = Field(default_factory=list)
