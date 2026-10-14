# -*- coding: utf-8 -*-
"""Async database layer: engine, session, base."""

from functools import lru_cache
from pathlib import Path

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from .config import get_settings

settings = get_settings()

engine = create_async_engine(
    settings.database_url,
    echo=settings.backend_debug,
    future=True,
)

async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    async with async_session() as session:
        yield session


async def init_db() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


def create_upload_dir() -> None:
    settings.upload_dir.mkdir(parents=True, exist_ok=True)


def get_upload_path(relative_path: str) -> Path:
    return (settings.upload_dir / relative_path).resolve()
