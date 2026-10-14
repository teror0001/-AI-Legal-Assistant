# -*- coding: utf-8 -*-
"""User model + password helpers."""

from datetime import datetime, timezone

from sqlalchemy import String, Text, Boolean, DateTime, UniqueConstraint, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from typing import List, Optional

from ..database import Base


class User(Base):
    __tablename__ = 'users'

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    company_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    tokens: Mapped[List['AuthToken']] = relationship(
        'AuthToken', back_populates='user', cascade='all, delete-orphan'
    )
    history: Mapped[List['RequestHistory']] = relationship(
        'RequestHistory', back_populates='user', cascade='all, delete-orphan'
    )
    saved_documents: Mapped[List['SavedDocument']] = relationship(
        'SavedDocument', back_populates='owner', cascade='all, delete-orphan'
    )
    templates: Mapped[List['Template']] = relationship(
        'Template', back_populates='owner', cascade='all, delete-orphan'
    )
    uploaded_contracts: Mapped[List['UploadedContract']] = relationship(
        'UploadedContract', back_populates='owner', cascade='all, delete-orphan'
    )

    def __repr__(self) -> str:
        return f'<User(id={self.id}, email={self.email})>'


class AuthToken(Base):
    __tablename__ = 'auth_tokens'
    __table_args__ = (UniqueConstraint('token_hash', name='uq_auth_token_hash'),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )

    user: Mapped['User'] = relationship(back_populates='tokens')

    def __repr__(self) -> str:
        return f'<AuthToken(id={self.id}, user_id={self.user_id})>'

