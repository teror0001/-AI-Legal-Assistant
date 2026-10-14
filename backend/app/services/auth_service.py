# -*- coding: utf-8 -*-
"""Authentication service: register, login, refresh, logout."""

from datetime import datetime, timezone
from typing import Optional, Tuple

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models.user import User, AuthToken
from ..schemas.user import UserCreate, UserPublic
from ..core.security import (
    hash_password,
    verify_password,
    create_access_token,
    create_refresh_token,
    decode_token,
)
from ..utils import generate_token_hash


class AuthService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def register(self, payload: UserCreate) -> Tuple[UserPublic, str, str]:
        exists = await self.db.execute(
            select(User).where(User.email == payload.email.lower().strip())
        )
        if exists.scalar_one_or_none():
            raise ValueError('Пользователь с таким email уже существует')

        user = User(
            email=payload.email.lower().strip(),
            password_hash=hash_password(payload.password),
            full_name=payload.full_name,
            company_name=payload.company_name,
        )
        self.db.add(user)
        await self.db.flush()

        access_token = create_access_token(subject=user.id)
        refresh_token = create_refresh_token(subject=user.id)
        self.db.add(
            AuthToken(
                user_id=user.id,
                token_hash=generate_token_hash(refresh_token),
                expires_at=datetime.now(timezone.utc),
            )
        )
        await self.db.commit()

        return user, access_token, refresh_token

    async def authenticate(self, email: str, password: str) -> Optional[User]:
        result = await self.db.execute(
            select(User).where(User.email == email.lower().strip())
        )
        user = result.scalar_one_or_none()
        if not user or not verify_password(password, user.password_hash):
            return None
        if not user.is_active:
            return None
        return user

    async def login(self, email: str, password: str) -> Tuple[UserPublic, str, str]:
        user = await self.authenticate(email, password)
        if not user:
            raise ValueError('Неверный email или пароль')

        access_token = create_access_token(subject=user.id)
        refresh_token = create_refresh_token(subject=user.id)
        self.db.add(
            AuthToken(
                user_id=user.id,
                token_hash=generate_token_hash(refresh_token),
                expires_at=datetime.now(timezone.utc),
            )
        )
        await self.db.commit()
        return user, access_token, refresh_token

    async def refresh_tokens(self, refresh_token: str) -> Tuple[UserPublic, str, str]:
        payload = decode_token(refresh_token)
        if not payload or payload.get('type') != 'refresh':
            raise ValueError('Некорректный refresh-токен')
        try:
            user_id = int(payload['sub'])
        except (KeyError, ValueError, TypeError):
            raise ValueError('Некорректный refresh-токен')

        result = await self.db.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if not user or not user.is_active:
            raise ValueError('Пользователь не найден')

        access_token = create_access_token(subject=user.id)
        new_refresh = create_refresh_token(subject=user.id)
        self.db.add(
            AuthToken(
                user_id=user.id,
                token_hash=generate_token_hash(new_refresh),
                expires_at=datetime.now(timezone.utc),
            )
        )
        await self.db.commit()
        return user, access_token, new_refresh

    async def logout(self, refresh_token: str) -> None:
        token_hash = generate_token_hash(refresh_token)
        result = await self.db.execute(
            select(AuthToken).where(AuthToken.token_hash == token_hash)
        )
        token = result.scalar_one_or_none()
        if token:
            await self.db.delete(token)
            await self.db.commit()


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
