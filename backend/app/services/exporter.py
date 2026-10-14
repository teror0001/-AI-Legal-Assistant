# -*- coding: utf-8 -*-
"""Binary export of generated documents to DOCX and PDF.

* DOCX uses ``python-docx`` (fonts carry Cyrillic natively).
* PDF uses ``reportlab`` with the system ``arial.ttf`` registered as a
  Unicode TrueType font so Cyrillic renders correctly.

Both exporters accept a ``GeneratedDocument`` and write bytes. A single
``export_document`` helper dispatches by format string.
"""

from __future__ import annotations

import io
import os
from typing import Optional

from .docgen import GeneratedDocument

_FALLBACK_FONT_PATHS = [
    r'C:\Windows\Fonts\arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/Library/Fonts/Arial.ttf',
]


# --------------------------------------------------------------------------- #
# DOCX
# --------------------------------------------------------------------------- #


def export_docx(doc: GeneratedDocument) -> bytes:
    """Render a ``GeneratedDocument`` to a .docx byte string."""
    from docx import Document
    from docx.shared import Pt

    document = Document()

    # base style with a normal font size
    normal = document.styles['Normal']
    normal.font.name = 'Times New Roman'
    normal.font.size = Pt(12)

    title = document.add_heading(doc.title, level=0)

    for clause in doc.clauses:
        document.add_heading(clause['heading'], level=2)
        for paragraph in clause['body'].split('\n'):
            if paragraph.strip():
                document.add_paragraph(paragraph)

    buffer = io.BytesIO()
    document.save(buffer)
    buffer.seek(0)
    return buffer.read()


# --------------------------------------------------------------------------- #
# PDF
# --------------------------------------------------------------------------- #


def _register_font():
    """Register a Unicode TrueType font with reportlab; return its name."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    font_name = 'ArialUnicode'
    for path in _FALLBACK_FONT_PATHS:
        if os.path.exists(path):
            try:
                pdfmetrics.registerFont(TTFont(font_name, path))
                return font_name
            except Exception:
                continue
    # last resort: built-in Helvetica (loses Cyrillic but never crashes)
    return 'Helvetica'


def export_pdf(doc: GeneratedDocument) -> bytes:
    """Render a ``GeneratedDocument`` to a .pdf byte string."""
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    font_name = _register_font()

    title_style = ParagraphStyle(
        'DocTitle', fontName=font_name, fontSize=18, leading=22,
        spaceAfter=12, alignment=1,
    )
    heading_style = ParagraphStyle(
        'ClauseHeading', fontName=font_name, fontSize=13, leading=16,
        spaceBefore=10, spaceAfter=4,
    )
    body_style = ParagraphStyle(
        'ClauseBody', fontName=font_name, fontSize=11, leading=15,
        spaceAfter=4,
    )

    buffer = io.BytesIO()
    pdf = SimpleDocTemplate(
        buffer, pagesize=A4,
        leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=20 * mm, bottomMargin=20 * mm,
        title=doc.title,
    )

    story = [Paragraph(doc.title, title_style), Spacer(1, 6)]
    for clause in doc.clauses:
        story.append(Paragraph(clause['heading'], heading_style))
        for paragraph in clause['body'].split('\n'):
            if paragraph.strip():
                story.append(Paragraph(paragraph, body_style))
        story.append(Spacer(1, 4))

    pdf.build(story)
    buffer.seek(0)
    return buffer.read()


# --------------------------------------------------------------------------- #
# Dispatcher
# --------------------------------------------------------------------------- #


def export_document(doc: GeneratedDocument, fmt: str = 'docx') -> bytes:
    """Export to the requested format (``docx`` or ``pdf``, case-insensitive)."""
    fmt = fmt.lower().lstrip('.')
    if fmt == 'docx':
        return export_docx(doc)
    if fmt == 'pdf':
        return export_pdf(doc)
    raise ValueError(f'Неподдерживаемый формат экспорта: {fmt!r}. Доступно: docx, pdf')
