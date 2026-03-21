from fastapi import FastAPI, File, HTTPException, UploadFile

from app.schemas import (
    EvaluationRequest,
    EvaluationResponse,
    ExtractTextResponse,
    RankEmbeddingRequest,
    RankEmbeddingResponse,
    RankTfidfRequest,
    RankTfidfResponse,
)
from app.services.embedding_ranker import rank_candidates_embedding
from app.services.evaluation_service import evaluate_ranking_methods
from app.services.extractor import extract_text_from_upload
from app.services.tfidf_ranker import rank_candidates_tfidf

app = FastAPI(title="Recruiter Assistant AI Service")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/extract-text", response_model=ExtractTextResponse)
async def extract_text(file: UploadFile = File(...)):
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        extracted_text = extract_text_from_upload(
            filename=file.filename or "",
            content_type=file.content_type or "",
            file_bytes=file_bytes,
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Text extraction failed: {error}") from error

    return ExtractTextResponse(extracted_text=extracted_text)


@app.post("/rank/tfidf", response_model=RankTfidfResponse)
def rank_tfidf(payload: RankTfidfRequest):
    results = rank_candidates_tfidf(
        job_description=payload.job_description,
        candidates=payload.candidates,
    )
    return RankTfidfResponse(results=results)


@app.post("/rank/embedding", response_model=RankEmbeddingResponse)
def rank_embedding(payload: RankEmbeddingRequest):
    results = rank_candidates_embedding(
        job_description=payload.job_description,
        candidates=payload.candidates,
    )
    return RankEmbeddingResponse(results=results)


@app.post("/evaluate", response_model=EvaluationResponse)
def evaluate(payload: EvaluationRequest):
    return evaluate_ranking_methods(payload)
