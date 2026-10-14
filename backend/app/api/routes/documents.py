# -*- coding: utf-8 -*-
"""Documents (saved documents / generated documents) routes."""

import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ...database import get_db
from ...models.user import User
from ...schemas.document import (
    GeneratedClause,
    GenerateRequest,
    GenerateResponse,
    SavedDocumentCreate,
    SavedDocumentPublic,
    SavedDocumentUpdate,
    TemplateCreate,
    TemplatePublic,
    TemplateUpdate,
)
from ...models.document import SavedDocument, Template
from ...models.history import RequestHistory
from ...models.upload import UploadedContract, LegalCheck
from ...services.auth_service import AuthService, get_current_user
from ...services.docgen import generate_document, parse_plain_text
from ...services import exporter

router = APIRouter(prefix='/documents', tags=['documents'])

DOCUMENT_TYPES = ('contract_issuance', 'tender', 'legal_agreement')


def _doc_to_schema(doc) -> SavedDocumentPublic:
    return SavedDocumentPublic(
        id=doc.id,
        owner_id=doc.owner_id,
        title=doc.title,
        document_type=doc.document_type,
        content=doc.content,
        template_id=doc.template_id,
        status=doc.status,
        format=doc.format,
        file_path=doc.file_path,
        file_size=doc.file_size,
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


@router.post('', response_model=SavedDocumentPublic, status_code=201)
async def create_document(
    payload: SavedDocumentCreate,
    db=Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.document_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail='Неизвестный тип документа')
    document = SavedDocument(
        owner_id=current_user.id,
        title=payload.title,
        document_type=payload.document_type,
        content=payload.content,
        template_id=payload.template_id,
        status=payload.status,
        format=payload.format,
        file_path=payload.file_path,
        file_size=payload.file_size,
    )
    db.add(document)
    await db.commit()
    await db.refresh(document)
    return _doc_to_schema(document)


@router.get('', response_model=list[SavedDocumentPublic])
async def list_documents(
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    result = await db.execute(
        select(SavedDocument).where(SavedDocument.owner_id == current_user.id)
    )
    return [_doc_to_schema(d) for d in result.scalars().all()]


@router.get('/{doc_id}', response_model=SavedDocumentPublic)
async def get_document(
    doc_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    document = await db.get(SavedDocument, doc_id)
    if not document or document.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Документ не найден')
    return _doc_to_schema(document)


@router.put('/{doc_id}', response_model=SavedDocumentPublic)
async def update_document(
    doc_id: int,
    payload: SavedDocumentUpdate,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    document = await db.get(SavedDocument, doc_id)
    if not document or document.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Документ не найден')
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(document, field, value)
    await db.commit()
    await db.refresh(document)
    return _doc_to_schema(document)


@router.delete('/{doc_id}', status_code=204)
async def delete_document(
    doc_id: int,
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    document = await db.get(SavedDocument, doc_id)
    if not document or document.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Документ не найден')
    await db.delete(document)
    await db.commit()
    return


@router.post('/template', response_model=TemplatePublic, status_code=201)
async def create_template(
    payload: TemplateCreate,
    db=Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    template = Template(
        owner_id=current_user.id,
        name=payload.name,
        document_type=payload.document_type,
        content=payload.content,
        language=payload.language,
        is_public=payload.is_public,
    )
    db.add(template)
    await db.commit()
    await db.refresh(template)
    count = await db.execute(
        select(SavedDocument).where(SavedDocument.template_id == template.id)
    )
    return TemplatePublic(
        id=template.id,
        owner_id=template.owner_id,
        name=template.name,
        document_type=template.document_type,
        content=template.content,
        language=template.language,
        is_public=template.is_public,
        created_at=template.created_at,
        saved_documents_count=count.scalar_one_or_none() or 0,
    )


@router.get('/templates', response_model=list[TemplatePublic])
async def list_templates(
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    result = await db.execute(
        select(Template).where(Template.owner_id == current_user.id)
    )
    templates = result.scalars().all()
    out = []
    for t in templates:
        count = await db.execute(
            select(SavedDocument).where(SavedDocument.template_id == t.id)
        )
        out.append(
            TemplatePublic(
                id=t.id,
                owner_id=t.owner_id,
                name=t.name,
                document_type=t.document_type,
                content=t.content,
                language=t.language,
                is_public=t.is_public,
                created_at=t.created_at,
                saved_documents_count=count.scalar_one_or_none() or 0,
            )
        )
    return out


@router.post('/generate', response_model=GenerateResponse, status_code=201)
async def generate(
    payload: GenerateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate a structured legal document from parameters.

    If ``save`` is true, the document is also persisted as a SavedDocument and
    the operation is recorded in the request history (module = 'generate').
    """
    try:
        doc = generate_document(payload.document_type, payload.data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    title = payload.title or doc.title
    content = doc.to_plain_text()
    clauses = [
        GeneratedClause(heading=c['heading'], body=c['body']) for c in doc.clauses
    ]

    saved_id = None
    if payload.save:
        saved = SavedDocument(
            owner_id=current_user.id,
            title=title,
            document_type=payload.document_type,
            content=content,
            status='draft',
            format='docx',
        )
        db.add(saved)
        await db.commit()
        await db.refresh(saved)
        saved_id = saved.id

    try:
        db.add(
            RequestHistory(
                user_id=current_user.id,
                module='generate',
                request_payload=json.dumps(
                    {'document_type': payload.document_type, 'title': title},
                    ensure_ascii=False,
                ),
                response_preview=content[:1000],
                status='success',
            )
        )
        await db.commit()
    except Exception:
        await db.rollback()

    return GenerateResponse(
        document_type=payload.document_type,
        title=title,
        content=content,
        clauses=clauses,
        saved_id=saved_id,
    )


@router.get('/{doc_id}/export')
async def export(
    doc_id: int,
    fmt: str = 'docx',
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export a saved document to DOCX or PDF and stream the bytes back."""
    document = await db.get(SavedDocument, doc_id)
    if not document or document.owner_id != current_user.id:
        raise HTTPException(status_code=404, detail='Документ не найден')

    doc = parse_plain_text(document.content)
    if document.title and document.title != doc.title:
        doc.title = document.title

    try:
        data = exporter.export_document(doc, fmt)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    fmt_norm = fmt.lower().lstrip('.')
    if fmt_norm == 'pdf':
        media = 'application/pdf'
        filename = f'document_{doc_id}.pdf'
    else:
        media = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        filename = f'document_{doc_id}.docx'

    return StreamingResponse(
        iter([data]),
        media_type=media,
        headers={'Content-Disposition': f'attachment; filename="{filename}"'},
    )
