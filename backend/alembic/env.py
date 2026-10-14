# -*- coding: utf-8 -*-
"""Alembic migration environment (async-aware).

Reads the database URL from application settings so migrations always target
the same database as the app, and uses the app's declarative Base metadata as
the autogenerate source of truth.
"""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy import pool

from app.config import get_settings
from app.database import Base

# Import models so their tables register on Base.metadata for autogenerate.
import app.models  # noqa: F401

config = context.config
settings = get_settings()

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

# Strip the asyncpg/aiosqlite driver and use a sync-compatible URL for Alembic,
# which runs migrations with a synchronous engine by default.
_SYNC_PREFIXES = {
    'postgresql+asyncpg': 'postgresql',
    'sqlite+aiosqlite': 'sqlite',
}


def _sync_database_url(url: str) -> str:
    for async_prefix, sync_prefix in _SYNC_PREFIXES.items():
        if url.startswith(async_prefix + '://'):
            return sync_prefix + '://' + url.split('://', 1)[1]
    return url


SYNC_URL = _sync_database_url(settings.database_url)


def run_migrations_offline() -> None:
    """Run migrations without a DBAPI connection (emits SQL)."""
    context.configure(
        url=SYNC_URL,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={'paramstyle': 'named'},
        compare_type=True,
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    """Run migrations against a live database via an async engine."""
    connectable = create_async_engine(settings.database_url, poolclass=pool.NullPool)

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
