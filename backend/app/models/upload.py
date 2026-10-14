# -*- coding: utf-8 -*-
"""Uploaded contract model."""

from sqlalchemy import String, Text, DateTime, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from typing import Optional

from ..database import Base
from datetime import datetime, timezone


class UploadedContract(Base):
    __tablename__ = 'uploaded_contracts'
    __table_args__ = (Index('ix_uploaded_contracts_owner', 'owner_id'),)

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(
        ForeignKey('users.id', ondelete='CASCADE'), index=True
    )
    title: Mapped[str] = mapped_column(String(255))
    file_name: Mapped[str] = mapped_column(String(512))
    file_path: Mapped[str] = mapped_column(String(512))
    mime_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int] = mapped_column(nullable=True)
    status: Mapped[str] = mapped_column(String(50), default='pending')  # pending | checking | done | error
    summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    owner: Mapped['User'] = relationship(back_populates='uploaded_contracts')
    legal_check: Mapped[Optional['LegalCheck']] = relationship(
        back_populates='upload', uselist=False, cascade='all, delete-orphan'
    )

    def __repr__(self) -> str:
        return f'<UploadedContract(id={self.id}, title={self.title})>'


class LegalCheck(Base):
    """Результат проверки контракта (для хранения отчётов)."""

    __tablename__ = 'legal_checks'

    id: Mapped[int] = mapped_column(primary_key=True)
    upload_id: Mapped[int] = mapped_column(
        ForeignKey('uploaded_contracts.id', ondelete='CASCADE'), unique=True, index=True
    )
    risk_level: Mapped[str] = mapped_column(String(20), default='low')  # low | medium | high
    sections: Mapped[str] = mapped_column(Text)  # JSON список рисков
    recommendations: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    check_type: Mapped[str] = mapped_column(String(50), default='basic')
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    upload: Mapped['UploadedContract'] = relationship(back_populates='legal_check')

    def __repr__(self) -> str:
        return f'<LegalCheck(id={self.id}, risk_level={self.risk_level})>'
