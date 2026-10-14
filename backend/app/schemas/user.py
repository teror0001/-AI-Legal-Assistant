# -*- coding: utf-8 -*-
"""Pydantic schemas: user, token."""
from pydantic import BaseModel, EmailStr
from typing import Optional
from datetime import datetime, timezone


class UserPublic(BaseModel):
    id: int
    email: str
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    is_active: bool = True
    created_at: datetime

    class Config:
        from_datetime = datetime
        populate_by_name = True


class UserCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: Optional[str] = None
    company_name: Optional[str] = None


class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    avatar_url: Optional[str] = None
    password: Optional[str] = None


class TokenPublic(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = 'bearer'
    user: UserPublic

    class Config:
        from_datetime = datetime


class TokenPayload(BaseModel):
    sub: int
    exp: datetime
    type: str
