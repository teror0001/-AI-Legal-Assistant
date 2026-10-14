# -*- coding: utf-8 -*-
"""History of user requests routes."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ...database import get_db
from ...models.user import User
from ...models.history import RequestHistory
from ...schemas.history import RequestHistoryCreate, RequestHistoryPublic
from ...services.auth_service import AuthService, get_current_user

router = APIRouter(prefix='/history', tags=['history'])


def _history_to_schema(item) -> RequestHistoryPublic:
    return RequestHistoryPublic(
        id=item.id,
        user_id=item.user_id,
        module=item.module,
        request_payload=item.request_payload,
        response_preview=item.response_preview,
        status=item.status,
        error_message=item.error_message,
        created_at=item.created_at,
    )


@router.post('', response_model=RequestHistoryPublic, status_code=201)
async def create_history(
    payload: RequestHistoryCreate,
    db=Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.user_id != current_user.id:
        raise HTTPException(status_code=403, detail='Доступ запрещён')
    record = RequestHistory(
        user_id=payload.user_id,
        module=payload.module,
        request_payload=payload.request_payload,
        response_preview=payload.response_preview,
        status=payload.status,
        error_message=payload.error_message,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return _history_to_schema(record)


@router.get('', response_model=list[RequestHistoryPublic])
async def list_history(
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    result = await db.execute(
        select(RequestHistory)
        .where(RequestHistory.user_id == current_user.id)
        .order_by(RequestHistory.created_at.desc())
        .limit(200)
    )
    return [_history_to_schema(r) for r in result.scalars().all()]
