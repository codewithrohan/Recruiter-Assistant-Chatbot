import re


def normalize_text(text: str) -> str:
    cleaned = text.replace("\r\n", "\n")
    cleaned = re.sub(r"[ \t]+", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def tokenize(text: str) -> list[str]:
    normalized = normalize_text(text).lower()
    normalized = re.sub(r"[^a-z0-9\s]", " ", normalized)
    return [token for token in normalized.split() if len(token) > 1]
