# -*- coding: utf-8 -*-
"""Legal Q&A routes: grounded answers with >= 2 verifiable citations.

Every answer is produced by the RAG + LLM pipeline and is persisted into the
request history (module = 'search') so users can revisit past consultations.
"""

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from ...database import get_db
from ...models.user import User
from ...models.history import RequestHistory
from ...schemas.assistant import AskRequest, AskResponse, Citation
from ...services.auth_service import get_current_user
from ...services.qa_service import QAService

router = APIRouter(prefix='/assistant', tags=['assistant'])

# Single reusable service (retriever is built once and cached).
_qa_service = QAService()


@router.post('/ask', response_model=AskResponse)
async def ask(
    payload: AskRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Answer a legal question grounded in the corpus with citations."""
    try:
        result = await _qa_service.answer(payload.question, top_k=payload.top_k)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    sources = [
        Citation(
            id=c.id,
            citation=c.citation,
            title=c.title,
            url=c.url,
            score=c.score,
            snippet=c.snippet,
        )
        for c in result.sources
    ]

    # Persist to history (best-effort: never fail the answer if logging breaks).
    try:
        db.add(
            RequestHistory(
                user_id=current_user.id,
                module='search',
                request_payload=json.dumps(
                    {'question': payload.question, 'top_k': payload.top_k},
                    ensure_ascii=False,
                ),
                response_preview=result.answer[:1000],
                status='success' if result.grounded else 'no_sources',
            )
        )
        await db.commit()
    except Exception:
        await db.rollback()

    return AskResponse(
        question=result.question,
        answer=result.answer,
        citations=result.citations,
        sources=sources,
        grounded=result.grounded,
        provider=result.provider,
    )
