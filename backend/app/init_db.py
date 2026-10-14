# -*- coding: utf-8 -*-
"""Create database tables for the configured database.

Usage (from the backend directory):
    python -m app.init_db

Reads DATABASE_URL from the environment / .env, so with the local dev .env
(backend/.env) it initializes the SQLite file; under Docker it targets
PostgreSQL (though production should prefer Alembic migrations).
"""
import asyncio

from .database import Base, init_db
# Import all model modules so their tables are registered on Base.metadata
# before create_all() runs. Without these imports no tables would be created.
from .models import user, document, history, upload  # noqa: F401


async def main() -> None:
    await init_db()
    print('Database tables created successfully.')
    print('Tables:', ', '.join(sorted(Base.metadata.tables)))


if __name__ == '__main__':
    asyncio.run(main())
