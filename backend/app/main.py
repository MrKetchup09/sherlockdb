"""FastAPI application entry point for Sherlock DB Static SQL Analyzer."""

from __future__ import annotations

import hmac
import os
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.analyzer.engine import ANALYZER_ENGINE
from app.analyzer.examples import SAMPLE_QUERIES
from app.dialects.registry import DIALECT_REGISTRY
from app.models.schema import AnalyzeRequest, AnalyzeResponse, DialectInfo, SampleQuery

# --- Security configuration (via environment variables) ---
ENABLE_DOCS = os.getenv("SHERLOCK_ENABLE_DOCS", "false").strip().lower() in ("1", "true", "yes")
API_KEY = os.getenv("SHERLOCK_API_KEY", "").strip()
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "SHERLOCK_ALLOWED_ORIGINS",
        "http://localhost:8088,http://127.0.0.1:8088",
    ).split(",")
    if origin.strip()
]
MAX_UPLOAD_BYTES = int(os.getenv("SHERLOCK_MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))  # 10 MB
RATE_LIMIT_PER_MIN = int(os.getenv("SHERLOCK_RATE_LIMIT_PER_MIN", "60"))
RATE_LIMIT_WINDOW_SEC = 60.0

_rate_lock = threading.Lock()
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)

_PUBLIC_PATHS = {"/api/v1/health"}

app = FastAPI(
    title="Sherlock DB — Static SQL Analysis & Visual Diagramming API",
    version="1.0.0",
    description=(
        "100% static multi-dialect SQL syntactic, semantic, and dependency analyzer. "
        "Performs zero database or network connections."
    ),
    docs_url="/docs" if ENABLE_DOCS else None,
    redoc_url="/redoc" if ENABLE_DOCS else None,
    openapi_url="/openapi.json" if ENABLE_DOCS else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Key"],
)


def _get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    return request.client.host if request.client else "unknown"


@app.middleware("http")
async def security_middleware(request: Request, call_next):
    path = request.url.path

    # Allow CORS preflight requests through without auth/rate-limit interference
    if request.method != "OPTIONS" and path not in _PUBLIC_PATHS:
        # 1. Optional API Key enforcement (when SHERLOCK_API_KEY is configured)
        if API_KEY:
            provided = request.headers.get("x-api-key", "")
            if not provided or not hmac.compare_digest(provided, API_KEY):
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Invalid or missing API key."},
                    headers={"WWW-Authenticate": "ApiKey"},
                )

        # 2. In-memory sliding-window rate limiter per client IP
        if RATE_LIMIT_PER_MIN > 0:
            client_ip = _get_client_ip(request)
            now = time.monotonic()
            cutoff = now - RATE_LIMIT_WINDOW_SEC
            with _rate_lock:
                bucket = _rate_buckets[client_ip]
                while bucket and bucket[0] <= cutoff:
                    bucket.popleft()
                if len(bucket) >= RATE_LIMIT_PER_MIN:
                    return JSONResponse(
                        status_code=429,
                        content={"detail": "Rate limit exceeded. Please try again later."},
                        headers={"Retry-After": str(int(RATE_LIMIT_WINDOW_SEC))},
                    )
                bucket.append(now)

                # Opportunistic cleanup to prevent unbounded memory growth
                if len(_rate_buckets) > 5000:
                    stale_keys = [k for k, v in _rate_buckets.items() if not v or v[-1] <= cutoff]
                    for k in stale_keys:
                        _rate_buckets.pop(k, None)

    response = await call_next(request)

    # 3. Defensive HTTP security headers
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.get("/api/v1/health")
def health_check() -> dict[str, object]:
    now_utc = datetime.now(timezone.utc)
    return {
        "status": "ok",
        "service": "sherlock-db-static-analyzer",
        "mode": "100%_static_zero_db_connection",
        "supported_dialects": len(DIALECT_REGISTRY.list_dialects()),
        "server_date": now_utc.strftime("%Y-%m-%d"),
        "server_utc_iso": now_utc.isoformat(),
    }


@app.get("/api/v1/time")
def get_server_time() -> dict[str, object]:
    now_utc = datetime.now(timezone.utc)
    next_midnight = (now_utc + timedelta(days=1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    seconds_until_reset = max(1, int((next_midnight - now_utc).total_seconds()))
    return {
        "server_date": now_utc.strftime("%Y-%m-%d"),
        "server_utc_iso": now_utc.isoformat(),
        "next_reset_utc_iso": next_midnight.isoformat(),
        "seconds_until_reset": seconds_until_reset,
    }


@app.get("/api/v1/dialects", response_model=list[DialectInfo])
def get_dialects() -> list[DialectInfo]:
    return DIALECT_REGISTRY.list_dialects()


@app.get("/api/v1/examples", response_model=list[SampleQuery])
def get_examples(dialect: str | None = None) -> list[SampleQuery]:
    if dialect:
        key = dialect.strip().lower()
        return [q for q in SAMPLE_QUERIES if q.dialect.lower() == key]
    return SAMPLE_QUERIES


@app.post("/api/v1/analyze", response_model=AnalyzeResponse)
def analyze_sql(payload: AnalyzeRequest) -> AnalyzeResponse:
    if not payload.sql or not payload.sql.strip():
        raise HTTPException(status_code=400, detail="SQL source code must not be empty.")
    try:
        return ANALYZER_ENGINE.analyze(payload)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err


@app.post("/api/v1/analyze/upload", response_model=AnalyzeResponse)
async def analyze_uploaded_sql(
    file: UploadFile = File(...),
    dialect: str = Form("tsql"),
) -> AnalyzeResponse:
    # Read bounded chunk (+1 byte) to enforce MAX_UPLOAD_BYTES without loading huge files into RAM
    raw_bytes = await file.read(MAX_UPLOAD_BYTES + 1)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded SQL file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        max_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=413,
            detail=f"Uploaded file exceeds maximum allowed size ({max_mb} MB).",
        )

    # Decode resiliently supporting UTF-8, UTF-8-BOM, UTF-16 (common in SSMS .sql exports!), and Latin-1
    decoded: str | None = None
    for enc in ("utf-8-sig", "utf-16", "latin-1"):
        try:
            decoded = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue

    if not decoded or not decoded.strip():
        raise HTTPException(status_code=400, detail="Could not decode SQL text from uploaded file.")

    try:
        return ANALYZER_ENGINE.analyze(
            AnalyzeRequest(sql=decoded, dialect=dialect, filename=file.filename)
        )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
