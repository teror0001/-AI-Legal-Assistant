# -*- coding: utf-8 -*-
"""Text extraction from uploaded contract bytes.

Supports plain text, DOCX (python-docx) and PDF (pypdf). Any other format
falls back to a best-effort UTF-8 decode so analysis never crashes. Kept
dependency-light and fully offline.
"""

import io


def extract_text(filename: str, mime: str, data: bytes) -> str:
    """Extract readable text from uploaded bytes based on name/MIME type."""
    name = (filename or '').lower()
    is_docx = name.endswith('.docx') or mime == (
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    is_pdf = name.endswith('.pdf') or mime == 'application/pdf'

    if is_docx:
        try:
            from docx import Document

            doc = Document(io.BytesIO(data))
            return '\n'.join(p.text for p in doc.paragraphs if p.text)
        except Exception:
            pass

    if is_pdf:
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            parts = []
            for page in reader.pages:
                try:
                    parts.append(page.extract_text() or '')
                except Exception:
                    continue
            return '\n'.join(parts)
        except Exception:
            pass

    # Fallback: treat as text (txt / unknown).
    return data.decode('utf-8', errors='ignore')
