import csv
import io
import logging
import os
import re
import sqlite3
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

import auth
import chat_assistant
import classifier
import db
import diseases
import security

logger = logging.getLogger("cropguard.api")

_EMAIL_RE = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$")

_DEFAULT_ALLOWED_ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:5175",
    "http://localhost:5175",
    "http://127.0.0.1:5185",
    "http://localhost:5185",
]


def _allowed_origins() -> List[str]:
    raw = os.environ.get("CROPGUARD_ALLOWED_ORIGINS", "").strip()
    if not raw:
        return _DEFAULT_ALLOWED_ORIGINS
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return [o for o in origins if o != "*"] or _DEFAULT_ALLOWED_ORIGINS


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


_is_prod = os.environ.get("CROPGUARD_ENV", "").lower() == "production"

app = FastAPI(
    title="Plant Disease Detection Python API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Visitor-Id"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"

    path = request.url.path
    if not path.startswith(("/docs", "/redoc", "/openapi.json")):
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"

    if path.startswith(("/api/auth/", "/api/history", "/api/chat", "/api/admin/")):
        response.headers["Cache-Control"] = "no-store"

    return response


auth_rate_limit = security.make_rate_limit_dependency("auth", limit=10, window_seconds=60)
predict_rate_limit = security.make_rate_limit_dependency("predict", limit=20, window_seconds=60)
chat_rate_limit = security.make_rate_limit_dependency("chat", limit=60, window_seconds=60)
read_rate_limit = security.make_rate_limit_dependency("read", limit=120, window_seconds=60)


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters.")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _EMAIL_RE.match(cleaned):
            raise ValueError("Enter a valid email address.")
        return cleaned


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1000)
    scan_context: Optional[Dict[str, Any]] = None

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be empty.")
        return cleaned


class VisitTrackRequest(BaseModel):
    page: str = Field(..., min_length=1, max_length=64)
    session_mode: str = Field(default="guest", max_length=32)
    lang: str = Field(default="en", max_length=12)
    visitor_id: str = Field(default="", max_length=128)
    referrer: str = Field(default="", max_length=300)


class SearchTrackRequest(BaseModel):
    event_type: str = Field(default="library_search", max_length=48)
    query: str = Field(..., min_length=1, max_length=500)
    metadata: Optional[Dict[str, Any]] = None
    lang: str = Field(default="en", max_length=12)
    visitor_id: str = Field(default="", max_length=128)

    @field_validator("event_type")
    @classmethod
    def validate_event_type(cls, value: str) -> str:
        allowed = {"library_search", "history_search", "guide_view", "chat_query"}
        cleaned = value.strip()
        if cleaned not in allowed:
            raise ValueError("Unsupported event_type.")
        return cleaned

    @field_validator("query")
    @classmethod
    def validate_query(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Query cannot be empty.")
        return cleaned


class UserStatusRequest(BaseModel):
    is_active: bool


def _extract_bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def get_optional_user(authorization: Optional[str] = Header(default=None)) -> Optional[Dict[str, Any]]:
    token = _extract_bearer(authorization)
    if not token:
        return None
    claims = auth.decode_token(token)
    if not claims:
        return None
    user = db.get_user_by_id(int(claims["sub"]))
    if not user or not user.get("is_active", True):
        return None
    return user


def require_user(user: Optional[Dict[str, Any]] = Depends(get_optional_user)) -> Dict[str, Any]:
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return user


def require_admin(user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required.",
        )
    return user


def _resolve_visitor_id(request: Request, explicit_id: str = "") -> str:
    candidate = (explicit_id or request.headers.get("x-visitor-id") or "").strip()
    if candidate:
        return candidate[:128]
    return f"ip:{security.get_client_ip(request)}"[:128]


@app.get("/", dependencies=[Depends(read_rate_limit)])
def root() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "Plant Disease Detection Python API",
        "health": "/health",
        "endpoints": [
            "POST /api/auth/register",
            "POST /api/auth/login",
            "GET /api/auth/me",
            "GET /api/diseases?lang=en|hi",
            "POST /api/predict?lang=en|hi",
            "POST /api/chat?lang=en|hi",
            "POST /api/chat/diagnose?lang=en|hi",
            "GET /api/history?lang=en|hi",
            "GET /api/stats?lang=en|hi",
        ],
    }


@app.get("/health", dependencies=[Depends(read_rate_limit)])
def health() -> Dict[str, Any]:
    return {"status": "ok", "model": classifier.model_info()}


@app.post("/api/auth/register", dependencies=[Depends(auth_rate_limit)])
def register(payload: RegisterRequest, lang: str = Query(default="en")) -> Dict[str, Any]:
    try:
        user = db.create_user(payload.name, payload.email, payload.password)
    except sqlite3.IntegrityError:
        msg = (
            "इस ईमेल से पहले से खाता मौजूद है। कृपया साइन इन करें।"
            if lang == "hi"
            else "An account with that email already exists. Sign in instead."
        )
        raise HTTPException(status_code=409, detail=msg)
    token = auth.create_token(user["id"], user["email"], user["name"], user.get("role", "user"))
    return {
        "token": token,
        "user": {"id": user["id"], "name": user["name"], "email": user["email"], "role": user.get("role", "user")},
    }


@app.post("/api/auth/login", dependencies=[Depends(auth_rate_limit)])
def login(payload: LoginRequest, lang: str = Query(default="en")) -> Dict[str, Any]:
    user = db.get_user_by_email(payload.email)
    stored_hash = user["password_hash"] if user else None
    if not auth.verify_password_constant_time(payload.password, stored_hash):
        msg = (
            "यह ईमेल और पासवर्ड मेल नहीं खाते।"
            if lang == "hi"
            else "That email and password do not match."
        )
        raise HTTPException(status_code=401, detail=msg)
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="This account has been disabled by an administrator.")
    token = auth.create_token(user["id"], user["email"], user["name"], user.get("role", "user"))
    return {
        "token": token,
        "user": {"id": user["id"], "name": user["name"], "email": user["email"], "role": user.get("role", "user")},
    }


@app.get("/api/auth/me", dependencies=[Depends(read_rate_limit)])
def me(user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    return {"user": user}


@app.get("/api/diseases", dependencies=[Depends(read_rate_limit)])
def get_diseases(lang: str = Query(default="en")) -> Dict[str, Any]:
    used_lang = diseases.normalize_lang(lang)
    return {
        "lang": used_lang,
        "count": len(diseases.list_diseases(used_lang)),
        "diseases": diseases.list_diseases(used_lang),
    }


LOW_CONFIDENCE_THRESHOLD = 0.55
CLOSE_MARGIN_THRESHOLD = 0.15


def _is_low_confidence(preds: List[Dict[str, Any]]) -> bool:
    top_score = float(preds[0]["score"])
    if top_score < LOW_CONFIDENCE_THRESHOLD:
        return True
    if len(preds) > 1 and top_score < 0.75:
        second_score = float(preds[1]["score"])
        if (top_score - second_score) < CLOSE_MARGIN_THRESHOLD:
            return True
    return False


def _run_leaf_diagnosis(
    image_bytes: bytes,
    used_lang: str,
    user: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Validate leaf presence, run MobileNetV2 classification, and record the scan."""
    leaf_metrics = security.check_leaf_presence(image_bytes)
    if not leaf_metrics["is_leaf"]:
        msg = (
            "इस फोटो में पौधे का पत्ता नहीं मिला। कृपया केवल पौधे के पत्ते की स्पष्ट फोटो अपलोड करें।"
            if used_lang == "hi"
            else "No plant leaf detected in this image. Diagnosis only runs when a plant leaf photo is provided."
        )
        raise HTTPException(status_code=422, detail=msg)

    try:
        preds = classifier.classify_image_bytes(image_bytes, top_k=3)
    except Exception:
        logger.exception("Model inference failed during leaf diagnosis")
        msg = (
            "पत्ती की जांच अभी पूरी नहीं हो सकी। कृपया कुछ देर बाद फिर प्रयास करें।"
            if used_lang == "hi"
            else "Prediction failed due to an internal error. Please try again shortly."
        )
        raise HTTPException(status_code=500, detail=msg)

    if not preds:
        raise HTTPException(status_code=500, detail="Model returned no predictions.")

    top_raw = preds[0]
    if float(top_raw["score"]) < 0.35 or (
        leaf_metrics["plant_ratio"] < 0.12 and float(top_raw["score"]) < 0.50
    ):
        msg = (
            "फोटो में पौधे के पत्ते की पुष्टि नहीं हो सकी। कृपया दिन की रोशनी में एक पत्ते की स्पष्ट फोटो लें।"
            if used_lang == "hi"
            else "Could not confirm a plant leaf in this photo. Please upload a clear photo of a single leaf."
        )
        raise HTTPException(status_code=422, detail=msg)

    ranked: List[Dict[str, Any]] = []
    for item in preds:
        info = diseases.describe(item["label"], used_lang)
        ranked.append(
            {
                "label": item["label"],
                "score": item["score"],
                "severity_label": diseases.severity_label(info["severity"], used_lang),
                "info": info,
            }
        )

    low_confidence = _is_low_confidence(preds)
    en_info = diseases.describe(top_raw["label"], "en")
    scan = db.add_scan(
        user_id=user["id"] if user else None,
        label=top_raw["label"],
        crop=en_info["crop"],
        disease=en_info["disease"],
        healthy=bool(en_info["healthy"]),
        stat_key=diseases.stat_key(en_info),
        confidence=float(top_raw["score"]),
    )

    return {
        "lang": used_lang,
        "scan_id": scan["id"],
        "low_confidence": low_confidence,
        "confidence_threshold": LOW_CONFIDENCE_THRESHOLD,
        "top": ranked[0],
        "ranked": ranked,
    }


@app.post("/api/predict", dependencies=[Depends(predict_rate_limit)])
async def predict(
    file: UploadFile = File(...),
    lang: str = Query(default="en"),
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    image_bytes = await security.read_upload_limited(file, max_bytes=security.MAX_UPLOAD_BYTES)
    security.validate_image_bytes(image_bytes)
    used_lang = diseases.normalize_lang(lang)
    return _run_leaf_diagnosis(image_bytes, used_lang, user)


@app.post("/api/chat", dependencies=[Depends(chat_rate_limit)])
def chat(
    payload: ChatRequest,
    lang: str = Query(default="en"),
    request: Request = None,
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    result = chat_assistant.generate_chat_reply(
        message=payload.message,
        lang=lang,
        scan_context=payload.scan_context,
    )
    if isinstance(request, Request):
        resolved_user = user if isinstance(user, dict) else None
        try:
            db.add_activity(
                visitor_id=_resolve_visitor_id(request),
                user_id=resolved_user["id"] if resolved_user else None,
                event_type="chat_query",
                query=payload.message,
                metadata={"intent": result.get("intent", "")},
                ip_address=security.get_client_ip(request),
                lang=diseases.normalize_lang(lang),
            )
        except Exception:
            logger.debug("Failed to log chat activity", exc_info=True)
    return result


@app.post("/api/chat/diagnose", dependencies=[Depends(predict_rate_limit)])
async def chat_diagnose(
    request: Request,
    file: UploadFile = File(...),
    message: str = Form(default="", max_length=1000),
    lang: str = Query(default="en"),
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    image_bytes = await security.read_upload_limited(file, max_bytes=security.MAX_UPLOAD_BYTES)
    security.validate_image_bytes(image_bytes)
    used_lang = diseases.normalize_lang(lang)
    diagnosis = _run_leaf_diagnosis(image_bytes, used_lang, user)
    chat_result = chat_assistant.generate_diagnosis_reply(
        diagnosis=diagnosis,
        message=message,
        lang=used_lang,
    )
    if message.strip():
        try:
            db.add_activity(
                visitor_id=_resolve_visitor_id(request),
                user_id=user["id"] if user else None,
                event_type="chat_query",
                query=message.strip(),
                metadata={
                    "intent": chat_result.get("intent", ""),
                    "scan_id": diagnosis.get("scan_id"),
                },
                ip_address=security.get_client_ip(request),
                lang=used_lang,
            )
        except Exception:
            logger.debug("Failed to log chat diagnose activity", exc_info=True)
    return {
        **diagnosis,
        "reply": chat_result["reply"],
        "intent": chat_result["intent"],
        "suggested_questions": chat_result["suggested_questions"],
    }


@app.get("/api/history", dependencies=[Depends(read_rate_limit)])
def history(
    lang: str = Query(default="en"),
    limit: int = Query(default=40, ge=1, le=100),
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    used_lang = diseases.normalize_lang(lang)
    items = db.get_history(user_id=user["id"], limit=limit)
    for item in items:
        localized = diseases.describe(item["label"], used_lang)
        item["localized_crop"] = localized["crop"]
        item["localized_disease"] = localized["disease"]
    return {"lang": used_lang, "items": items}


@app.get("/api/stats", dependencies=[Depends(read_rate_limit)])
def stats(
    lang: str = Query(default="en"),
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    used_lang = diseases.normalize_lang(lang)
    raw_stats = db.get_stats(user_id=user["id"], limit=5)
    localized_stats = [
        {
            "key": row["name"],
            "name": diseases.translate_disease_name(row["name"], used_lang),
            "cases": row["cases"],
        }
        for row in raw_stats
    ]
    return {"lang": used_lang, "stats": localized_stats}


@app.post("/api/track/visit", dependencies=[Depends(read_rate_limit)])
def track_visit(
    payload: VisitTrackRequest,
    request: Request,
    user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    if user and user.get("role") == "admin":
        return {"ok": True, "skipped": True}
    record = db.add_visit(
        visitor_id=_resolve_visitor_id(request, payload.visitor_id),
        user_id=user["id"] if user else None,
        session_mode=payload.session_mode,
        page=payload.page,
        ip_address=security.get_client_ip(request),
        user_agent=request.headers.get("user-agent", ""),
        lang=diseases.normalize_lang(payload.lang),
        referrer=payload.referrer,
    )
    return {"ok": True, "id": record["id"]}


@app.post("/api/track/search", dependencies=[Depends(read_rate_limit)])
def track_search(
    payload: SearchTrackRequest,
    request: Request,
    user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    if user and user.get("role") == "admin":
        return {"ok": True, "skipped": True}
    record = db.add_activity(
        visitor_id=_resolve_visitor_id(request, payload.visitor_id),
        user_id=user["id"] if user else None,
        event_type=payload.event_type,
        query=payload.query,
        metadata=payload.metadata or {},
        ip_address=security.get_client_ip(request),
        lang=diseases.normalize_lang(payload.lang),
    )
    return {"ok": True, "id": record["id"]}


@app.post("/api/admin/login", dependencies=[Depends(auth_rate_limit)])
def admin_login(payload: LoginRequest) -> Dict[str, Any]:
    user = db.get_user_by_email(payload.email)
    stored_hash = user["password_hash"] if user else None
    if not auth.verify_password_constant_time(payload.password, stored_hash):
        raise HTTPException(status_code=401, detail="Invalid admin email or password.")
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="This admin account is disabled.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="This account does not have administrator privileges.")
    token = auth.create_token(user["id"], user["email"], user["name"], "admin")
    return {
        "token": token,
        "user": {"id": user["id"], "name": user["name"], "email": user["email"], "role": "admin"},
    }


@app.get("/api/admin/overview", dependencies=[Depends(read_rate_limit)])
def admin_overview(admin_user: Dict[str, Any] = Depends(require_admin)) -> Dict[str, Any]:
    overview = db.get_admin_overview()
    overview["admin"] = {
        "id": admin_user["id"],
        "name": admin_user["name"],
        "email": admin_user["email"],
    }
    return overview


@app.get("/api/admin/visits", dependencies=[Depends(read_rate_limit)])
def admin_visits(
    search: str = Query(default="", max_length=120),
    page: str = Query(default="", max_length=64),
    session_mode: str = Query(default="", max_length=32),
    limit: int = Query(default=100, ge=1, le=500),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    return db.get_admin_visits(search=search, page=page, session_mode=session_mode, limit=limit)


@app.get("/api/admin/searches", dependencies=[Depends(read_rate_limit)])
def admin_searches(
    search: str = Query(default="", max_length=120),
    event_type: str = Query(default="", max_length=48),
    limit: int = Query(default=150, ge=1, le=500),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    return db.get_admin_activities(search=search, event_type=event_type, limit=limit)


@app.get("/api/admin/users", dependencies=[Depends(read_rate_limit)])
def admin_users(
    search: str = Query(default="", max_length=120),
    limit: int = Query(default=150, ge=1, le=500),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    return {"users": db.get_admin_users(search=search, limit=limit)}


@app.patch("/api/admin/users/{user_id}/status", dependencies=[Depends(read_rate_limit)])
def admin_update_user_status(
    user_id: int,
    payload: UserStatusRequest,
    admin_user: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    if user_id == admin_user["id"] and not payload.is_active:
        raise HTTPException(status_code=400, detail="You cannot disable your own admin account.")
    updated = db.set_user_active(user_id, payload.is_active)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"user": updated}


@app.get("/api/admin/scans", dependencies=[Depends(read_rate_limit)])
def admin_scans(
    search: str = Query(default="", max_length=120),
    status_filter: str = Query(default="ALL", max_length=16),
    limit: int = Query(default=150, ge=1, le=500),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    return {"scans": db.get_admin_scans(search=search, status_filter=status_filter.upper(), limit=limit)}


@app.delete("/api/admin/scans/{scan_id}", dependencies=[Depends(read_rate_limit)])
def admin_delete_scan(
    scan_id: int,
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    deleted = db.delete_scan(scan_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Scan not found.")
    return {"ok": True, "deleted_id": scan_id}


def _csv_safe(value: Any) -> str:
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


@app.get("/api/admin/export", dependencies=[Depends(read_rate_limit)])
def admin_export(
    dataset: str = Query(default="visits"),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Response:
    buf = io.StringIO()
    writer = csv.writer(buf)

    if dataset == "visits":
        rows = db.get_admin_visits(limit=500)["visits"]
        writer.writerow(["id", "visitor_id", "user_name", "user_email", "session_mode", "page", "ip_address", "lang", "user_agent", "created_at"])
        for r in rows:
            writer.writerow([_csv_safe(r.get(k)) for k in ("id", "visitor_id", "user_name", "user_email", "session_mode", "page", "ip_address", "lang", "user_agent", "created_at")])
    elif dataset == "searches":
        rows = db.get_admin_activities(limit=500)["items"]
        writer.writerow(["id", "event_type", "query", "user_name", "user_email", "visitor_id", "ip_address", "lang", "created_at"])
        for r in rows:
            writer.writerow([_csv_safe(r.get(k)) for k in ("id", "event_type", "query", "user_name", "user_email", "visitor_id", "ip_address", "lang", "created_at")])
    elif dataset == "scans":
        rows = db.get_admin_scans(limit=500)
        writer.writerow(["id", "user_name", "user_email", "crop", "disease", "healthy", "confidence", "label", "created_at"])
        for r in rows:
            writer.writerow([_csv_safe(r.get(k)) for k in ("id", "user_name", "user_email", "crop", "disease", "healthy", "confidence", "label", "created_at")])
    elif dataset == "users":
        rows = db.get_admin_users(limit=500)
        writer.writerow(["id", "name", "email", "role", "is_active", "scan_count", "visit_count", "activity_count", "created_at"])
        for r in rows:
            writer.writerow([_csv_safe(r.get(k)) for k in ("id", "name", "email", "role", "is_active", "scan_count", "visit_count", "activity_count", "created_at")])
    else:
        raise HTTPException(status_code=400, detail="Unsupported export dataset.")

    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="cropguard-{dataset}.csv"'},
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
