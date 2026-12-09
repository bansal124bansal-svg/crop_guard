import io
import os
import threading
import time
from collections import deque
from typing import Deque, Dict, Optional, Set, Tuple

from fastapi import HTTPException, Request, UploadFile, status
import numpy as np
from PIL import Image, UnidentifiedImageError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_IMAGE_PIXELS = 25_000_000
MAX_IMAGE_DIMENSION = 8192
ALLOWED_IMAGE_FORMATS: Set[str] = {"PNG", "JPEG", "WEBP", "BMP"}

# Guard Pillow globally against decompression bombs
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS


def get_client_ip(request: Request) -> str:
    """Resolve client IP without trusting spoofable headers unless configured."""
    if os.environ.get("CROPGUARD_TRUST_PROXY") == "1":
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter with bounded bucket tracking."""

    def __init__(self, max_buckets: int = 10_000) -> None:
        self._lock = threading.Lock()
        self._buckets: Dict[Tuple[str, str], Deque[float]] = {}
        self._max_buckets = max_buckets

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    def check(self, key: Tuple[str, str], limit: int, window_seconds: int) -> Optional[int]:
        """Record a hit and return retry-after seconds if rate limit is exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if key not in self._buckets and len(self._buckets) >= self._max_buckets:
                self._prune_expired(cutoff)
            bucket = self._buckets.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(bucket[0] + window_seconds - now) + 1)
                return retry_after
            bucket.append(now)
            return None

    def _prune_expired(self, cutoff: float) -> None:
        expired = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
        for k in expired:
            del self._buckets[k]
        if len(self._buckets) >= self._max_buckets:
            # Drop oldest quarter if still at capacity under flood
            drop_count = max(1, len(self._buckets) // 4)
            for k in list(self._buckets.keys())[:drop_count]:
                del self._buckets[k]


rate_limiter = SlidingWindowRateLimiter()


def make_rate_limit_dependency(scope: str, limit: int, window_seconds: int = 60):
    """Create a FastAPI dependency that enforces a per-IP sliding-window limit."""

    def _dependency(request: Request) -> None:
        if os.environ.get("CROPGUARD_DISABLE_RATE_LIMIT") == "1":
            return
        client_ip = get_client_ip(request)
        retry_after = rate_limiter.check((scope, client_ip), limit=limit, window_seconds=window_seconds)
        if retry_after is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please wait a moment and try again.",
                headers={"Retry-After": str(retry_after)},
            )

    return _dependency


async def read_upload_limited(file: UploadFile, max_bytes: int = MAX_UPLOAD_BYTES) -> bytes:
    """Stream an upload in chunks and abort with 413 if it exceeds max_bytes."""
    if file.content_type and not file.content_type.lower().startswith("image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a valid image file (PNG, JPG, JPEG, WEBP).",
        )

    chunks = []
    total = 0
    chunk_size = 64 * 1024
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Image is too large. Maximum allowed size is {max_bytes // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)

    data = b"".join(chunks)
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    return data


def validate_image_bytes(image_bytes: bytes) -> None:
    """Verify image integrity, format allowlist, and safe pixel dimensions."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img_format = (img.format or "").upper()
            width, height = img.size
            if img_format not in ALLOWED_IMAGE_FORMATS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Unsupported image format. Please upload PNG, JPG, JPEG, WEBP, or BMP.",
                )
            if width <= 0 or height <= 0 or width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Image dimensions must be within {MAX_IMAGE_DIMENSION}x{MAX_IMAGE_DIMENSION} pixels.",
                )
            img.verify()
    except HTTPException:
        raise
    except (Image.DecompressionBombError, UnidentifiedImageError, Exception):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a valid image file (PNG, JPG, JPEG, WEBP).",
        )


def check_leaf_presence(image_bytes: bytes) -> Dict[str, float]:
    """Verify the uploaded photo is not blank/flat and contains plant foliage signals."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        small = img.convert("RGB").resize((160, 160), Image.BILINEAR)

    rgb = np.asarray(small, dtype=np.float32)
    gray = np.mean(rgb, axis=2)
    gray_std = float(np.std(gray))
    gx = float(np.abs(np.diff(gray, axis=1)).mean())
    gy = float(np.abs(np.diff(gray, axis=0)).mean())
    edge_energy = gx + gy

    hsv = np.asarray(small.convert("HSV"), dtype=np.uint8)
    h, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]

    # Yellow-green to deep green foliage range in PIL HSV (H: 0..255)
    foliage = (h >= 22) & (h <= 120) & (s >= 28) & (v >= 28)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    exg = (2.0 * g - r - b) > 12.0
    exg_strict = (g > b + 4.0) & (g >= r - 12.0)

    plant_mask = foliage | (exg & exg_strict)
    plant_ratio = float(np.mean(plant_mask))
    center_ratio = float(np.mean(plant_mask[32:128, 32:128]))

    has_texture = gray_std >= 8.0 and edge_energy >= 0.35
    has_foliage = plant_ratio >= 0.06 and (center_ratio >= 0.08 or plant_ratio >= 0.12)

    return {
        "is_leaf": bool(has_texture and has_foliage),
        "plant_ratio": plant_ratio,
        "center_ratio": center_ratio,
        "gray_std": gray_std,
        "edge_energy": edge_energy,
    }
