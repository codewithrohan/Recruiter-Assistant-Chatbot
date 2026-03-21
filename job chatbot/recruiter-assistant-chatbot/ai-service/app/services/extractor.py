from io import BytesIO
from pathlib import Path

from PyPDF2 import PdfReader

from app.services.preprocess import normalize_text


def extract_text_from_txt(file_bytes: bytes) -> str:
    return file_bytes.decode("utf-8", errors="ignore")


def extract_text_from_pdf(file_bytes: bytes) -> str:
    reader = PdfReader(BytesIO(file_bytes))
    pages = []
    for page in reader.pages:
        pages.append(page.extract_text() or "")
    return "\n".join(pages)


def extract_text_from_upload(filename: str, content_type: str, file_bytes: bytes) -> str:
    extension = Path(filename or "").suffix.lower()

    is_txt = content_type == "text/plain" or extension == ".txt"
    is_pdf = content_type == "application/pdf" or extension == ".pdf"

    if is_txt:
        text = extract_text_from_txt(file_bytes)
    elif is_pdf:
        text = extract_text_from_pdf(file_bytes)
    else:
        raise ValueError("Unsupported CV file type. Only PDF and TXT are allowed.")

    return normalize_text(text)
