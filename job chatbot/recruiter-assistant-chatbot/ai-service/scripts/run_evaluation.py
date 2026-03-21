#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from app.schemas import EvaluationRequest  # noqa: E402
from app.services.evaluation_service import evaluate_ranking_methods  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run controlled TF-IDF vs embedding evaluation for the recruiter assistant."
    )
    parser.add_argument(
        "--k",
        nargs="+",
        type=int,
        default=[1, 3, 5],
        help="K values for Precision@K, Recall@K, and NDCG@K (default: 1 3 5).",
    )
    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()

    payload = EvaluationRequest(k_values=args.k)
    result = evaluate_ranking_methods(payload)
    output = result.model_dump()

    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
