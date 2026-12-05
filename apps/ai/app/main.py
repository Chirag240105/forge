from fastapi import FastAPI
from app.api.routes import router
from app.core.logging import configure_logging

configure_logging()

app = FastAPI(
    title="Forge AI Intelligence Service",
    version="0.1.0",
    description="Internal LangGraph orchestration, specialist agents, and evidence verification service.",
)

app.include_router(router)
