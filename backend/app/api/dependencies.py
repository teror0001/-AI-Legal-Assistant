# -*- coding: utf-8 -*-
"""Dependency: current authenticated user."""

from typing import Optional

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models.user import User
from ..core.security import decode_token


async def get_current_user(
    db: AsyncSession = Depends(get_db), authorization: Optional[str] = Header(None)
) -> User:
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(status_code=401, detail='Токен авторизации не передан')
    token = authorization.split(' ', 1)[1]
    payload = decode_token(token)
    if not payload or payload.get('type') != 'access':
        raise HTTPException(status_code=401, detail='Неверный access-токен')
    try:
        user_id = int(payload['sub'])
    except (KeyError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail='Неверный access-токен')
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail='Пользователь не найден')
    return user
