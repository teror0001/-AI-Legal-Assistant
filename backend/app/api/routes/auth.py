# -*- coding: utf-8 -*-
"""Authentication routes."""

from typing import Optional

from fastapi import APIRouter, Body, Depends, Header, HTTPException

from ...schemas.user import UserCreate, UserPublic, UserUpdate
from ...services.auth_service import AuthService, get_current_user
from ...models.user import User
from ...database import get_db

router = APIRouter(prefix='/auth', tags=['auth'])


@router.post('/register', response_model=UserPublic, status_code=201)
async def register(payload: UserCreate = Body(...), db=Depends(get_db)):
    service = AuthService(db)
    try:
        user, _, _ = await service.register(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return user


@router.post('/login')
async def login(email: str = Body(...), password: str = Body(...), db=Depends(get_db)):
    service = AuthService(db)
    try:
        user, access_token, refresh_token = await service.login(email, password)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    return {'user': user, 'access_token': access_token, 'refresh_token': refresh_token}


@router.post('/refresh')
async def refresh(
    refresh_token: str = Body(...),
    db=Depends(get_db),
):
    service = AuthService(db)
    try:
        user, access_token, new_refresh = await service.refresh_tokens(refresh_token)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    return {'user': user, 'access_token': access_token, 'refresh_token': new_refresh}


@router.post('/logout')
async def logout(
    refresh_token: str = Body(...),
    current_user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    service = AuthService(db)
    await service.logout(refresh_token)
    return {'detail': 'Успешно выход'}
