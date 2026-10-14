# -*- coding: utf-8 -*-
"""Request history model."""

from sqlalchemy import String, Text, DateTime, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from typing import Optional

from ..database import Base
from datetime import datetime, timezone


class RequestHistory(Base):
    __tablename__ = 'request_history'
    __table_args__ = (
        Index('ix_request_history_user_created', 'user_id', 'created_at'),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'), index=True
    )
    module: Mapped[str] = mapped_column(String(50))  # search | generate | check
    request_payload: Mapped[str] = mapped_column(Text)  # JSON ser
    response_preview: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(50), default='success')
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    user: Mapped['User'] = relationship(back_populates='history')

    def __repr__(self) -> str:
        return f'<RequestHistory(id={self.id}, module={self.module})>'


class Feedback(Base):
    __tablename__ = 'feedback'

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'), index=True
    )
    item_type: Mapped[str] = mapped_column(String(50))  # answer | document
    item_id: Mapped[int] = mapped_column(String(36))  # uuid
    rating: Mapped[int] = mapped_column(nullable=True)  # 1 | 0 | -1
    comment: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    def __repr__(self) -> str:
        return f'<Feedback(id={self.id}, rating={self.rating})>'
