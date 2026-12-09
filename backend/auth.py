import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path
from typing import Any, Dict, Optional

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
PBKDF2_ITERATIONS = 600_000
LEGACY_PBKDF2_ITERATIONS = 100_000
_SECRET_FILE = Path(__file__).resolve().parent / ".secret_key"


def _load_or_create_secret() -> bytes:
    """Load CROPGUARD_SECRET from env or a locally persisted 0600 random key."""
    env_secret = os.environ.get("CROPGUARD_SECRET", "").strip()
    if env_secret:
        if len(env_secret) < 32:
            raise RuntimeError("CROPGUARD_SECRET must be at least 32 characters long.")
        return env_secret.encode("utf-8")

    if _SECRET_FILE.is_file():
        stored = _SECRET_FILE.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored.encode("utf-8")

    generated = secrets.token_urlsafe(48)
    fd = os.open(str(_SECRET_FILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(generated)
    return generated.encode("utf-8")


SECRET_KEY = _load_or_create_secret()


def _pbkdf2_digest(password: str, salt: str, iterations: int) -> str:
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        iterations,
    )
    return base64.b64encode(digest).decode("ascii")


def hash_password(password: str, salt: Optional[str] = None) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 with a random salt and iteration tag."""
    used_salt = salt or secrets.token_hex(16)
    encoded = _pbkdf2_digest(password, used_salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${used_salt}${encoded}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against current or legacy PBKDF2 hash formats."""
    if not stored_hash or "$" not in stored_hash:
        return False

    parts = stored_hash.split("$")
    if len(parts) == 4 and parts[0] == "pbkdf2_sha256":
        _, iter_str, salt, expected_b64 = parts
        try:
            iterations = int(iter_str)
        except ValueError:
            return False
        if iterations < 10_000:
            return False
        candidate_b64 = _pbkdf2_digest(password, salt, iterations)
        return hmac.compare_digest(candidate_b64, expected_b64)

    if len(parts) == 2:
        salt, expected_b64 = parts
        candidate_b64 = _pbkdf2_digest(password, salt, LEGACY_PBKDF2_ITERATIONS)
        return hmac.compare_digest(candidate_b64, expected_b64)

    return False


_DUMMY_HASH = hash_password("dummy-constant-time-password")


def verify_password_constant_time(password: str, stored_hash: Optional[str]) -> bool:
    """Run PBKDF2 even when no user record exists to reduce timing side-channels."""
    if not stored_hash:
        verify_password(password, _DUMMY_HASH)
        return False
    return verify_password(password, stored_hash)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_token(user_id: int, email: str, name: str, role: str = "user") -> str:
    """Create a signed HMAC-SHA256 bearer token."""
    now = int(time.time())
    payload = {
        "sub": int(user_id),
        "email": email,
        "name": name,
        "role": role,
        "type": "access",
        "iat": now,
        "exp": now + TOKEN_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(SECRET_KEY, payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def decode_token(token: str) -> Optional[Dict[str, Any]]:
    """Verify and decode a bearer token, returning claims or None if invalid/expired."""
    if not token or "." not in token or len(token) > 4096:
        return None
    try:
        payload_b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(SECRET_KEY, payload_b64.encode("ascii"), hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if not isinstance(payload, dict):
            return None
        if payload.get("type") != "access":
            return None
        sub = payload.get("sub")
        if not isinstance(sub, int) or isinstance(sub, bool) or sub <= 0:
            return None
        exp = payload.get("exp", 0)
        if not isinstance(exp, int) or exp < int(time.time()):
            return None
        return payload
    except Exception:
        return None
