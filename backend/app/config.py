# -*- coding: utf-8 -*-
"""Application settings (Pydantic Settings)."""

from functools import lru_cache
from pathlib import Path
from typing import List, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file='.env',
        case_sensitive=False,
        extra='ignore',
    )

    # ---- web ----
    backend_env: str = 'development'
    backend_debug: bool = True
    backend_host: str = '0.0.0.0'
    backend_port: int = 8000
    # Comma-separated list of allowed CORS origins. Kept as a plain string so
    # that environment variables / .env files work naturally (pydantic-settings
    # would otherwise try to JSON-decode a List[str] field). See cors_origins.
    backend_cors_origins: str = 'http://localhost:5173,http://127.0.0.1:5173'

    # ---- postgres ----
    postgres_host: str = 'postgres'
    postgres_port: int = 5432
    postgres_db: str = 'legal_assistant'
    postgres_user: str = 'legal_user'
    postgres_password: str = 'legal_password'

    # Optional full database URL override. If set, it takes precedence over the
    # individual POSTGRES_* parts. Useful for local dev without PostgreSQL, e.g.
    #   DATABASE_URL=sqlite+aiosqlite:///./dev.db
    # The Docker deployment leaves this unset and keeps using PostgreSQL.
    database_url_override: Optional[str] = None

    # ---- qdrant ----
    qdrant_host: str = 'qdrant'
    qdrant_port: int = 6333
    qdrant_collection_name: str = 'legal_docs'
    qdrant_vector_size: int = 1024

    # ---- jwt ----
    jwt_secret_key: str = 'change-me-in-production-jwt-secret'
    jwt_algorithm: str = 'HS256'
    jwt_access_token_expire_minutes: int = 30
    jwt_refresh_token_expire_days: int = 7

    # ---- password ----
    password_context_rounds: int = 12

    # ---- upload ----
    upload_dir: Path = Path('./uploads')
    download_enabled: bool = True

    # ---- LLM ----
    llm_provider: str = 'yandex'  # yandex | gigachat | openai
    llm_api_key: str = ''
    llm_model: str = 'gpt-4o-mini'
    llm_base_url: str = 'https://llm.api.cloud.yandex.net/llm/v1beta1'
    llm_rag_enabled: bool = True
    llm_max_tokens: int = 2048

    @property
    def database_url(self) -> str:
        if self.database_url_override:
            return self.database_url_override
        return (
            f'postgresql+asyncpg://{self.postgres_user}:{self.postgres_password}@'
            f'{self.postgres_host}:{self.postgres_port}/{self.postgres_db}'
        )

    @property
    def qdrant_url(self) -> str:
        return f'http://{self.qdrant_host}:{self.qdrant_port}'

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.backend_cors_origins.split(',') if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
