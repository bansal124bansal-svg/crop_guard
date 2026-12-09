import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from auth import hash_password

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "cropguard.db"
_ENV_PATH = Path(__file__).resolve().parent / ".env"


def _load_local_env() -> None:
    """Load key=value pairs from backend/.env into os.environ if not already set."""
    if not _ENV_PATH.is_file():
        return
    for raw_line in _ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)


_load_local_env()

DEMO_USER = {
    "name": "Alex Farmer",
    "email": "farmer@cropguard.app",
    "password": "harvest123",
}


def get_admin_seed() -> Optional[Dict[str, str]]:
    email = os.environ.get("CROPGUARD_ADMIN_EMAIL", "").strip().lower()
    password = os.environ.get("CROPGUARD_ADMIN_PASSWORD", "")
    if not email or not password:
        return None
    name = os.environ.get("CROPGUARD_ADMIN_NAME", "CropGuard Admin").strip() or "CropGuard Admin"
    return {
        "name": name,
        "email": email,
        "password": password,
    }


def get_db_path() -> Path:
    custom = os.environ.get("CROPGUARD_DB_PATH")
    return Path(custom) if custom else DEFAULT_DB_PATH


def get_connection(db_path: Optional[Path] = None) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path or get_db_path()), check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    cols = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def init_db(db_path: Optional[Path] = None) -> None:
    """Create tables if needed and seed default accounts."""
    with get_connection(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS scans (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                label TEXT NOT NULL,
                crop TEXT NOT NULL,
                disease TEXT NOT NULL,
                healthy INTEGER NOT NULL,
                stat_key TEXT,
                confidence REAL NOT NULL,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS site_visits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                visitor_id TEXT NOT NULL,
                user_id INTEGER,
                session_mode TEXT NOT NULL DEFAULT 'guest',
                page TEXT NOT NULL,
                ip_address TEXT NOT NULL,
                user_agent TEXT NOT NULL DEFAULT '',
                lang TEXT NOT NULL DEFAULT 'en',
                referrer TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_site_visits_created_at ON site_visits (created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_site_visits_visitor_id ON site_visits (visitor_id);

            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                visitor_id TEXT NOT NULL,
                user_id INTEGER,
                event_type TEXT NOT NULL,
                query TEXT NOT NULL,
                metadata_json TEXT NOT NULL DEFAULT '{}',
                ip_address TEXT NOT NULL,
                lang TEXT NOT NULL DEFAULT 'en',
                created_at INTEGER NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
            );

            CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs (created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_activity_logs_type ON activity_logs (event_type);
            """
        )
        _ensure_column(conn, "users", "role", "TEXT NOT NULL DEFAULT 'user'")
        _ensure_column(conn, "users", "is_active", "INTEGER NOT NULL DEFAULT 1")

        existing = conn.execute(
            "SELECT id FROM users WHERE lower(email) = lower(?)",
            (DEMO_USER["email"],),
        ).fetchone()
        if not existing:
            conn.execute(
                "INSERT INTO users (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, 'user', 1, ?)",
                (
                    DEMO_USER["name"],
                    DEMO_USER["email"].lower(),
                    hash_password(DEMO_USER["password"]),
                    int(time.time()),
                ),
            )

        admin_seed = get_admin_seed()
        if admin_seed:
            existing_admin = conn.execute(
                "SELECT id, role FROM users WHERE lower(email) = lower(?)",
                (admin_seed["email"],),
            ).fetchone()
            if not existing_admin:
                conn.execute(
                    "INSERT INTO users (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, 'admin', 1, ?)",
                    (
                        admin_seed["name"],
                        admin_seed["email"],
                        hash_password(admin_seed["password"]),
                        int(time.time()),
                    ),
                )
            elif existing_admin["role"] != "admin":
                conn.execute(
                    "UPDATE users SET role = 'admin', is_active = 1 WHERE id = ?",
                    (existing_admin["id"],),
                )
        conn.commit()


def _format_user_row(row: Optional[sqlite3.Row]) -> Optional[Dict[str, Any]]:
    if not row:
        return None
    item = dict(row)
    item["role"] = item.get("role") or "user"
    item["is_active"] = bool(item.get("is_active", 1))
    return item


def get_user_by_email(email: str, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT id, name, email, password_hash, role, is_active, created_at FROM users WHERE lower(email) = lower(?)",
            (email.strip(),),
        ).fetchone()
        return _format_user_row(row)


def get_user_by_id(user_id: int, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT id, name, email, role, is_active, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        return _format_user_row(row)


def create_user(
    name: str,
    email: str,
    password: str,
    role: str = "user",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    now = int(time.time())
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            "INSERT INTO users (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
            (name.strip(), clean_email, hash_password(password), role, now),
        )
        conn.commit()
        return {
            "id": cursor.lastrowid,
            "name": name.strip(),
            "email": clean_email,
            "role": role,
            "is_active": True,
            "created_at": now,
        }


def add_scan(
    *,
    user_id: Optional[int],
    label: str,
    crop: str,
    disease: str,
    healthy: bool,
    stat_key: Optional[str],
    confidence: float,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    now = int(time.time())
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO scans (user_id, label, crop, disease, healthy, stat_key, confidence, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, label, crop, disease, 1 if healthy else 0, stat_key, float(confidence), now),
        )
        conn.commit()
        return {
            "id": cursor.lastrowid,
            "user_id": user_id,
            "label": label,
            "crop": crop,
            "disease": disease,
            "healthy": healthy,
            "stat_key": stat_key,
            "confidence": float(confidence),
            "created_at": now,
        }


def get_history(user_id: Optional[int] = None, limit: int = 40, db_path: Optional[Path] = None) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(int(limit), 100))
    with get_connection(db_path) as conn:
        if user_id is not None:
            rows = conn.execute(
                """
                SELECT id, user_id, label, crop, disease, healthy, stat_key, confidence, created_at
                FROM scans
                WHERE user_id = ?
                ORDER BY id DESC
                LIMIT ?
                """,
                (user_id, safe_limit),
            ).fetchall()
        else:
            # Never expose authenticated users' scans to unauthenticated callers
            rows = conn.execute(
                """
                SELECT id, label, crop, disease, healthy, stat_key, confidence, created_at
                FROM scans
                WHERE user_id IS NULL
                ORDER BY id DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            item["healthy"] = bool(item["healthy"])
            result.append(item)
        return result


def get_stats(user_id: Optional[int] = None, limit: int = 5, db_path: Optional[Path] = None) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(int(limit), 50))
    with get_connection(db_path) as conn:
        if user_id is not None:
            rows = conn.execute(
                """
                SELECT stat_key AS name, COUNT(*) AS cases
                FROM scans
                WHERE user_id = ? AND stat_key IS NOT NULL AND stat_key != ''
                GROUP BY stat_key
                ORDER BY cases DESC, name ASC
                LIMIT ?
                """,
                (user_id, safe_limit),
            ).fetchall()
        else:
            # Never aggregate authenticated users' scans for unauthenticated callers
            rows = conn.execute(
                """
                SELECT stat_key AS name, COUNT(*) AS cases
                FROM scans
                WHERE user_id IS NULL AND stat_key IS NOT NULL AND stat_key != ''
                GROUP BY stat_key
                ORDER BY cases DESC, name ASC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()
        return [dict(row) for row in rows]


def add_visit(
    *,
    visitor_id: str,
    user_id: Optional[int],
    session_mode: str,
    page: str,
    ip_address: str,
    user_agent: str,
    lang: str = "en",
    referrer: str = "",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    now = int(time.time())
    clean_visitor = (visitor_id or "anonymous")[:128]
    clean_mode = (session_mode or "guest")[:32]
    clean_page = (page or "scanner")[:64]
    clean_ip = (ip_address or "unknown")[:64]
    clean_ua = (user_agent or "")[:300]
    clean_lang = (lang or "en")[:12]
    clean_ref = (referrer or "")[:300]
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO site_visits (visitor_id, user_id, session_mode, page, ip_address, user_agent, lang, referrer, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (clean_visitor, user_id, clean_mode, clean_page, clean_ip, clean_ua, clean_lang, clean_ref, now),
        )
        conn.commit()
        return {"id": cursor.lastrowid, "created_at": now}


def add_activity(
    *,
    visitor_id: str,
    user_id: Optional[int],
    event_type: str,
    query: str,
    metadata: Optional[Dict[str, Any]] = None,
    ip_address: str = "unknown",
    lang: str = "en",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    now = int(time.time())
    clean_visitor = (visitor_id or "anonymous")[:128]
    clean_type = (event_type or "search")[:48]
    clean_query = (query or "").strip()[:500]
    meta_str = json.dumps(metadata or {}, ensure_ascii=False)[:1000]
    clean_ip = (ip_address or "unknown")[:64]
    clean_lang = (lang or "en")[:12]
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO activity_logs (visitor_id, user_id, event_type, query, metadata_json, ip_address, lang, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (clean_visitor, user_id, clean_type, clean_query, meta_str, clean_ip, clean_lang, now),
        )
        conn.commit()
        return {"id": cursor.lastrowid, "created_at": now}


def get_admin_overview(db_path: Optional[Path] = None) -> Dict[str, Any]:
    now = int(time.time())
    day_ago = now - 86400
    two_weeks_ago = now - (14 * 86400)
    with get_connection(db_path) as conn:
        total_visits = conn.execute("SELECT COUNT(*) FROM site_visits").fetchone()[0]
        unique_visitors = conn.execute("SELECT COUNT(DISTINCT visitor_id) FROM site_visits").fetchone()[0]
        visits_24h = conn.execute("SELECT COUNT(*) FROM site_visits WHERE created_at >= ?", (day_ago,)).fetchone()[0]
        total_users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        active_users = conn.execute("SELECT COUNT(*) FROM users WHERE is_active = 1").fetchone()[0]
        total_scans = conn.execute("SELECT COUNT(*) FROM scans").fetchone()[0]
        diseased_scans = conn.execute("SELECT COUNT(*) FROM scans WHERE healthy = 0").fetchone()[0]
        total_searches = conn.execute(
            "SELECT COUNT(*) FROM activity_logs WHERE event_type IN ('library_search', 'history_search')"
        ).fetchone()[0]
        total_chats = conn.execute(
            "SELECT COUNT(*) FROM activity_logs WHERE event_type = 'chat_query'"
        ).fetchone()[0]

        top_searches = [
            dict(row)
            for row in conn.execute(
                """
                SELECT LOWER(TRIM(query)) AS term, COUNT(*) AS count, MAX(created_at) AS last_at
                FROM activity_logs
                WHERE event_type IN ('library_search', 'history_search') AND TRIM(query) != ''
                GROUP BY LOWER(TRIM(query))
                ORDER BY count DESC, last_at DESC
                LIMIT 10
                """
            ).fetchall()
        ]

        top_diseases = [
            dict(row)
            for row in conn.execute(
                """
                SELECT stat_key AS name, COUNT(*) AS cases
                FROM scans
                WHERE stat_key IS NOT NULL AND stat_key != ''
                GROUP BY stat_key
                ORDER BY cases DESC, name ASC
                LIMIT 8
                """
            ).fetchall()
        ]

        top_pages = [
            dict(row)
            for row in conn.execute(
                """
                SELECT page, COUNT(*) AS visits
                FROM site_visits
                GROUP BY page
                ORDER BY visits DESC, page ASC
                LIMIT 8
                """
            ).fetchall()
        ]

        daily_visits = {
            row["day"]: row["cnt"]
            for row in conn.execute(
                """
                SELECT strftime('%Y-%m-%d', created_at, 'unixepoch', 'localtime') AS day, COUNT(*) AS cnt
                FROM site_visits
                WHERE created_at >= ?
                GROUP BY day
                """,
                (two_weeks_ago,),
            ).fetchall()
        }
        daily_searches = {
            row["day"]: row["cnt"]
            for row in conn.execute(
                """
                SELECT strftime('%Y-%m-%d', created_at, 'unixepoch', 'localtime') AS day, COUNT(*) AS cnt
                FROM activity_logs
                WHERE created_at >= ?
                GROUP BY day
                """,
                (two_weeks_ago,),
            ).fetchall()
        }
        daily_scans = {
            row["day"]: row["cnt"]
            for row in conn.execute(
                """
                SELECT strftime('%Y-%m-%d', created_at, 'unixepoch', 'localtime') AS day, COUNT(*) AS cnt
                FROM scans
                WHERE created_at >= ?
                GROUP BY day
                """,
                (two_weeks_ago,),
            ).fetchall()
        }

        all_days = sorted(set(daily_visits.keys()) | set(daily_searches.keys()) | set(daily_scans.keys()))[-14:]
        daily_activity = [
            {
                "day": day,
                "visits": daily_visits.get(day, 0),
                "activities": daily_searches.get(day, 0),
                "scans": daily_scans.get(day, 0),
            }
            for day in all_days
        ]

        return {
            "summary": {
                "total_visits": total_visits,
                "unique_visitors": unique_visitors,
                "visits_24h": visits_24h,
                "total_users": total_users,
                "active_users": active_users,
                "total_scans": total_scans,
                "diseased_scans": diseased_scans,
                "healthy_scans": max(0, total_scans - diseased_scans),
                "total_searches": total_searches,
                "total_chats": total_chats,
            },
            "top_searches": top_searches,
            "top_diseases": top_diseases,
            "top_pages": top_pages,
            "daily_activity": daily_activity,
        }


def get_admin_visits(
    *,
    search: str = "",
    page: str = "",
    session_mode: str = "",
    limit: int = 100,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    safe_limit = max(1, min(int(limit), 500))
    clauses = []
    params: List[Any] = []
    q = (search or "").strip().lower()
    if q:
        like = f"%{q}%"
        clauses.append(
            "(LOWER(v.visitor_id) LIKE ? OR LOWER(v.ip_address) LIKE ? OR LOWER(v.page) LIKE ? "
            "OR LOWER(v.user_agent) LIKE ? OR LOWER(COALESCE(u.name, '')) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ?)"
        )
        params.extend([like, like, like, like, like, like])
    if page and page.upper() != "ALL":
        clauses.append("v.page = ?")
        params.append(page)
    if session_mode and session_mode.upper() != "ALL":
        clauses.append("v.session_mode = ?")
        params.append(session_mode)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_connection(db_path) as conn:
        visits = [
            dict(row)
            for row in conn.execute(
                f"""
                SELECT
                    v.id, v.visitor_id, v.user_id, v.session_mode, v.page,
                    v.ip_address, v.user_agent, v.lang, v.referrer, v.created_at,
                    u.name AS user_name, u.email AS user_email
                FROM site_visits v
                LEFT JOIN users u ON u.id = v.user_id
                {where_sql}
                ORDER BY v.id DESC
                LIMIT ?
                """,
                (*params, safe_limit),
            ).fetchall()
        ]

        unique_visitors = [
            dict(row)
            for row in conn.execute(
                f"""
                SELECT
                    v.visitor_id,
                    MAX(v.ip_address) AS ip_address,
                    MAX(v.user_agent) AS user_agent,
                    MAX(v.lang) AS lang,
                    MAX(COALESCE(u.name, '')) AS user_name,
                    MAX(COALESCE(u.email, '')) AS user_email,
                    MAX(v.session_mode) AS session_mode,
                    COUNT(*) AS visit_count,
                    MIN(v.created_at) AS first_seen,
                    MAX(v.created_at) AS last_seen
                FROM site_visits v
                LEFT JOIN users u ON u.id = v.user_id
                {where_sql}
                GROUP BY v.visitor_id
                ORDER BY last_seen DESC
                LIMIT ?
                """,
                (*params, safe_limit),
            ).fetchall()
        ]
        return {"visits": visits, "unique_visitors": unique_visitors}


def get_admin_activities(
    *,
    search: str = "",
    event_type: str = "",
    limit: int = 150,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    safe_limit = max(1, min(int(limit), 500))
    clauses = []
    params: List[Any] = []
    q = (search or "").strip().lower()
    if q:
        like = f"%{q}%"
        clauses.append(
            "(LOWER(a.query) LIKE ? OR LOWER(a.ip_address) LIKE ? OR LOWER(a.visitor_id) LIKE ? "
            "OR LOWER(COALESCE(u.name, '')) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ?)"
        )
        params.extend([like, like, like, like, like])
    if event_type and event_type.upper() != "ALL":
        clauses.append("a.event_type = ?")
        params.append(event_type)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT
                a.id, a.visitor_id, a.user_id, a.event_type, a.query,
                a.metadata_json, a.ip_address, a.lang, a.created_at,
                u.name AS user_name, u.email AS user_email
            FROM activity_logs a
            LEFT JOIN users u ON u.id = a.user_id
            {where_sql}
            ORDER BY a.id DESC
            LIMIT ?
            """,
            (*params, safe_limit),
        ).fetchall()

        items = []
        for row in rows:
            item = dict(row)
            try:
                item["metadata"] = json.loads(item.pop("metadata_json") or "{}")
            except Exception:
                item["metadata"] = {}
            items.append(item)

        top_queries = [
            dict(row)
            for row in conn.execute(
                """
                SELECT LOWER(TRIM(query)) AS term, event_type, COUNT(*) AS count, MAX(created_at) AS last_at
                FROM activity_logs
                WHERE TRIM(query) != ''
                GROUP BY LOWER(TRIM(query)), event_type
                ORDER BY count DESC, last_at DESC
                LIMIT 12
                """
            ).fetchall()
        ]
        return {"items": items, "top_queries": top_queries}


def get_admin_users(
    *,
    search: str = "",
    limit: int = 150,
    db_path: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(int(limit), 500))
    clauses = []
    params: List[Any] = []
    q = (search or "").strip().lower()
    if q:
        like = f"%{q}%"
        clauses.append("(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.role) LIKE ?)")
        params.extend([like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT
                u.id, u.name, u.email, u.role, u.is_active, u.created_at,
                (SELECT COUNT(*) FROM scans s WHERE s.user_id = u.id) AS scan_count,
                (SELECT COUNT(*) FROM site_visits v WHERE v.user_id = u.id) AS visit_count,
                (SELECT COUNT(*) FROM activity_logs a WHERE a.user_id = u.id) AS activity_count
            FROM users u
            {where_sql}
            ORDER BY u.id DESC
            LIMIT ?
            """,
            (*params, safe_limit),
        ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            item["role"] = item.get("role") or "user"
            item["is_active"] = bool(item.get("is_active", 1))
            result.append(item)
        return result


def set_user_active(user_id: int, is_active: bool, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    with get_connection(db_path) as conn:
        existing = conn.execute("SELECT id, role FROM users WHERE id = ?", (user_id,)).fetchone()
        if not existing:
            return None
        conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (1 if is_active else 0, user_id))
        conn.commit()
    return get_user_by_id(user_id, db_path=db_path)


def get_admin_scans(
    *,
    search: str = "",
    status_filter: str = "ALL",
    limit: int = 150,
    db_path: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(int(limit), 500))
    clauses = []
    params: List[Any] = []
    q = (search or "").strip().lower()
    if q:
        like = f"%{q}%"
        clauses.append(
            "(LOWER(s.crop) LIKE ? OR LOWER(s.disease) LIKE ? OR LOWER(s.label) LIKE ? "
            "OR LOWER(COALESCE(u.name, '')) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ?)"
        )
        params.extend([like, like, like, like, like])
    if status_filter == "HEALTHY":
        clauses.append("s.healthy = 1")
    elif status_filter == "ISSUE":
        clauses.append("s.healthy = 0")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT
                s.id, s.user_id, s.label, s.crop, s.disease, s.healthy,
                s.stat_key, s.confidence, s.created_at,
                u.name AS user_name, u.email AS user_email
            FROM scans s
            LEFT JOIN users u ON u.id = s.user_id
            {where_sql}
            ORDER BY s.id DESC
            LIMIT ?
            """,
            (*params, safe_limit),
        ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            item["healthy"] = bool(item["healthy"])
            result.append(item)
        return result


def delete_scan(scan_id: int, db_path: Optional[Path] = None) -> bool:
    with get_connection(db_path) as conn:
        cursor = conn.execute("DELETE FROM scans WHERE id = ?", (scan_id,))
        conn.commit()
        return cursor.rowcount > 0
