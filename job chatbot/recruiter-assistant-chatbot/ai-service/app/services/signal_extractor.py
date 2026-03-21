from __future__ import annotations

import re
from dataclasses import dataclass

from app.services.preprocess import normalize_text

SKILL_PATTERNS: dict[str, tuple[str, ...]] = {
    "Python": (r"\bpython\b",),
    "Java": (r"\bjava\b",),
    "JavaScript": (r"\bjavascript\b", r"\bjs\b"),
    "TypeScript": (r"\btypescript\b", r"\bts\b"),
    "React": (r"\breact\b",),
    "Node.js": (r"\bnode\s*\.?\s*js\b", r"\bnodejs\b"),
    "Express": (r"\bexpress\b",),
    "FastAPI": (r"\bfastapi\b",),
    "Django": (r"\bdjango\b",),
    "Flask": (r"\bflask\b",),
    "MongoDB": (r"\bmongodb\b",),
    "SQL": (r"\bsql\b",),
    "PostgreSQL": (r"\bpostgres(?:ql)?\b",),
    "MySQL": (r"\bmysql\b",),
    "AWS": (r"\baws\b", r"\bamazon web services\b"),
    "Azure": (r"\bazure\b",),
    "GCP": (r"\bgcp\b", r"\bgoogle cloud\b"),
    "Docker": (r"\bdocker\b",),
    "Kubernetes": (r"\bkubernetes\b", r"\bk8s\b"),
    "Jenkins": (r"\bjenkins\b",),
    "Terraform": (r"\bterraform\b",),
    "Git": (r"\bgit\b",),
    "CI/CD": (r"\bci\s*/\s*cd\b", r"\bci-cd\b", r"\bcicd\b"),
    "DevOps": (r"\bdevops\b", r"\bdev ops\b"),
    "Linux": (r"\blinux\b",),
    "NLP": (r"\bnlp\b", r"\bnatural language processing\b"),
    "Machine Learning": (r"\bmachine learning\b", r"\bml\b"),
}

LOCATION_PATTERNS: dict[str, tuple[str, ...]] = {
    "Remote": (r"\bremote\b",),
    "Hybrid": (r"\bhybrid\b",),
    "Onsite": (r"\bon[\s-]?site\b",),
    "UK": (r"\buk\b", r"\bunited kingdom\b", r"\bgreat britain\b"),
    "London": (r"\blondon\b",),
    "Manchester": (r"\bmanchester\b",),
    "USA": (r"\busa\b", r"\bus\b", r"\bunited states\b"),
    "India": (r"\bindia\b",),
    "Bengaluru": (r"\bbengaluru\b", r"\bbangalore\b"),
    "Pune": (r"\bpune\b",),
    "Delhi": (r"\bdelhi\b",),
    "Mumbai": (r"\bmumbai\b",),
    "Europe": (r"\beurope\b", r"\beu\b"),
}

YEARS_PATTERNS: tuple[str, ...] = (
    r"\b(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b",
    r"\bexperience\s*[:\-]?\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b",
)

NOISE_TERMS: set[str] = {
    "about",
    "across",
    "also",
    "an",
    "and",
    "any",
    "are",
    "as",
    "at",
    "be",
    "build",
    "candidate",
    "company",
    "data",
    "developer",
    "engineer",
    "experience",
    "for",
    "from",
    "have",
    "in",
    "into",
    "job",
    "knowledge",
    "must",
    "of",
    "on",
    "or",
    "our",
    "required",
    "role",
    "skills",
    "team",
    "the",
    "to",
    "using",
    "we",
    "with",
    "work",
    "working",
    "years",
}


@dataclass
class MatchSignals:
    keywords: list[str]
    matched_skills: list[str]
    matched_locations: list[str]
    experience_label: str = ""
    experience_note: str = ""

    def has_structured_matches(self) -> bool:
        return bool(
            self.matched_skills or self.matched_locations or self.experience_label or self.experience_note
        )

    def summary(self) -> str:
        parts: list[str] = []
        if self.matched_skills:
            parts.append(f"skills: {', '.join(self.matched_skills[:4])}")
        if self.matched_locations:
            parts.append(f"location: {', '.join(self.matched_locations[:2])}")
        if self.experience_note:
            parts.append(self.experience_note.lower())
        return "; ".join(parts)


def _extract_labels(text: str, patterns: dict[str, tuple[str, ...]]) -> list[str]:
    normalized = normalize_text(text).lower()
    labels: list[str] = []

    for label, variants in patterns.items():
        for pattern in variants:
            if re.search(pattern, normalized):
                labels.append(label)
                break

    return labels


def _extract_years(text: str) -> list[int]:
    normalized = normalize_text(text).lower()
    years: set[int] = set()

    for pattern in YEARS_PATTERNS:
        for match in re.finditer(pattern, normalized):
            year_value = int(match.group(1))
            if 0 < year_value <= 40:
                years.add(year_value)

    return sorted(years)


def match_signals(job_text: str, candidate_text: str, max_items: int = 6) -> MatchSignals:
    job_skills = _extract_labels(job_text, SKILL_PATTERNS)
    candidate_skills = _extract_labels(candidate_text, SKILL_PATTERNS)
    matched_skills = [skill for skill in job_skills if skill in set(candidate_skills)]

    job_locations = _extract_labels(job_text, LOCATION_PATTERNS)
    candidate_locations = _extract_labels(candidate_text, LOCATION_PATTERNS)
    matched_locations = [location for location in job_locations if location in set(candidate_locations)]

    job_years = _extract_years(job_text)
    candidate_years = _extract_years(candidate_text)
    experience_label = ""
    experience_note = ""
    if job_years and candidate_years:
        required_years = max(job_years)
        candidate_years_value = max(candidate_years)
        if candidate_years_value >= required_years:
            experience_label = f"Experience: {candidate_years_value}y (req {required_years}y)"
            experience_note = experience_label
        else:
            experience_note = f"Experience gap: {candidate_years_value}y (req {required_years}y)"

    keywords: list[str] = []
    for skill in matched_skills:
        keywords.append(skill)
    for location in matched_locations:
        keywords.append(f"Location: {location}")
    if experience_label:
        keywords.append(experience_label)

    return MatchSignals(
        keywords=keywords[:max_items],
        matched_skills=matched_skills,
        matched_locations=matched_locations,
        experience_label=experience_label,
        experience_note=experience_note,
    )


def filter_meaningful_terms(terms: list[str], max_items: int = 6) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()

    for term in terms:
        normalized = term.strip().lower()
        if (
            not normalized
            or normalized in seen
            or normalized in NOISE_TERMS
            or len(normalized) < 3
            or normalized.isdigit()
        ):
            continue
        seen.add(normalized)
        cleaned.append(normalized)
        if len(cleaned) >= max_items:
            break

    return cleaned
