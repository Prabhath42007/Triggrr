from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routes import internal_router, router

app = FastAPI(
    title="Triggrr API",
    version="0.1.0",
    description="Client portal, service entitlement and automation control API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Organization-ID", "X-Internal-API-Key"],
)

app.include_router(router)
app.include_router(internal_router)


@app.get("/health", tags=["health"])
async def health():
    return {"status": "ok", "service": "triggrr-api"}
