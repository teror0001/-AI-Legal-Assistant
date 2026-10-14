# -*- coding: utf-8 -*-
"""Main FastAPI application."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .api.routes import auth, public
from .api.routes import documents, history, templates, upload
from .api.routes import assistant
from .database import create_upload_dir

settings = get_settings()

app = FastAPI(title='AI Legal Assistant', version='0.1.0')


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_upload_dir()
    # В production безопаснее делать init_db через Alembic + Startup-логику.
    yield


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)



app.include_router(public.router)
app.include_router(auth.router)
app.include_router(assistant.router)
app.include_router(documents.router)
app.include_router(history.router)
app.include_router(templates.router)
app.include_router(upload.router)


@app.get('/')
async def root():
    return {
        'name': 'AI Legal Assistant (MVP)',
        'status': 'running',
        'docs': '/docs',
        'env': settings.backend_env,
    }
