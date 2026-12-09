import asyncio
import base64
import hashlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageDraw
from pydantic import ValidationError

import auth
import db
import diseases
import main
import security


async def _asgi_request(
    app,
    method: str,
    path: str,
    *,
    headers=None,
    body: bytes = b"",
    client=("127.0.0.1", 12345),
):
    raw_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    clean_path, _, query_part = path.partition("?")
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": clean_path,
        "raw_path": clean_path.encode("ascii"),
        "query_string": query_part.encode("ascii"),
        "headers": raw_headers,
        "client": client,
        "server": ("127.0.0.1", 8000),
    }

    sent_body = False

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    status_code = 0
    resp_headers = {}
    resp_chunks = []

    async def send(message):
        nonlocal status_code
        if message["type"] == "http.response.start":
            status_code = message["status"]
            resp_headers.update(
                {
                    k.decode("latin-1").lower(): v.decode("latin-1")
                    for k, v in message.get("headers", [])
                }
            )
        elif message["type"] == "http.response.body":
            resp_chunks.append(message.get("body", b""))

    await app(scope, receive, send)
    return status_code, resp_headers, b"".join(resp_chunks)


class BackendTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test.db"
        db.init_db(self.db_path)
        security.rate_limiter.reset()

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_demo_user_seeded_and_auth_works(self) -> None:
        user = db.get_user_by_email("farmer@cropguard.app", db_path=self.db_path)
        self.assertIsNotNone(user)
        self.assertTrue(auth.verify_password("harvest123", user["password_hash"]))
        self.assertFalse(auth.verify_password("wrong", user["password_hash"]))

        token = auth.create_token(user["id"], user["email"], user["name"])
        claims = auth.decode_token(token)
        self.assertIsNotNone(claims)
        self.assertEqual(claims["email"], "farmer@cropguard.app")
        self.assertEqual(claims["type"], "access")

    def test_legacy_and_upgraded_password_hashes(self) -> None:
        upgraded = auth.hash_password("strongpass123")
        self.assertTrue(upgraded.startswith("pbkdf2_sha256$600000$"))
        self.assertTrue(auth.verify_password("strongpass123", upgraded))
        self.assertFalse(auth.verify_password("wrongpass", upgraded))

        # Verify backward compatibility with legacy 100k salt$hash rows
        salt = "0123456789abcdef"
        legacy_digest = hashlib.pbkdf2_hmac("sha256", b"legacy123", salt.encode("utf-8"), 100_000)
        legacy_hash = f"{salt}${base64.b64encode(legacy_digest).decode('ascii')}"
        self.assertTrue(auth.verify_password("legacy123", legacy_hash))
        self.assertFalse(auth.verify_password("wrong", legacy_hash))

        self.assertFalse(auth.verify_password_constant_time("anything", None))

    def test_token_tampering_and_claims(self) -> None:
        token = auth.create_token(1, "farmer@cropguard.app", "Alex")
        payload_b64, sig_b64 = token.split(".", 1)
        tampered = f"{payload_b64[:-1]}A.{sig_b64}"
        self.assertIsNone(auth.decode_token(tampered))
        self.assertIsNone(auth.decode_token("invalid-token"))

    def test_diseases_english_and_hindi(self) -> None:
        en_guide = diseases.describe("Tomato___Late_blight", "en")
        hi_guide = diseases.describe("Tomato___Late_blight", "hi")
        self.assertEqual(en_guide["crop"], "Tomato")
        self.assertEqual(en_guide["disease"], "Late Blight")
        self.assertEqual(hi_guide["crop"], "टमाटर")
        self.assertEqual(hi_guide["disease"], "पछेती झुलसा (लेट ब्लाइट)")
        self.assertEqual(diseases.severity_label("urgent", "hi"), "आज ही कार्रवाई करें")
        self.assertEqual(en_guide["treatment_window"]["max_days"], 2)
        self.assertIn("1–2 days", en_guide["treatment_window"]["warning"])
        self.assertIn("neighboring plants", en_guide["treatment_window"]["warning"])
        self.assertEqual(hi_guide["treatment_window"]["max_days"], 2)
        self.assertIn("1–2", hi_guide["treatment_window"]["days_label"])
        healthy_guide = diseases.describe("Tomato___healthy", "en")
        self.assertEqual(healthy_guide["treatment_window"]["max_days"], 0)
        self.assertEqual(len(diseases.list_diseases("en")), 38)
        self.assertEqual(len(diseases.list_diseases("hi")), 38)

    def test_scan_history_and_stats_with_guest_isolation(self) -> None:
        user = db.get_user_by_email("farmer@cropguard.app", db_path=self.db_path)
        db.add_scan(
            user_id=user["id"],
            label="Tomato___Late_blight",
            crop="Tomato",
            disease="Late Blight",
            healthy=False,
            stat_key="Late Blight",
            confidence=0.98,
            db_path=self.db_path,
        )
        db.add_scan(
            user_id=user["id"],
            label="Strawberry___healthy",
            crop="Strawberry",
            disease="Healthy",
            healthy=True,
            stat_key=None,
            confidence=0.99,
            db_path=self.db_path,
        )
        db.add_scan(
            user_id=None,
            label="Potato___Early_blight",
            crop="Potato",
            disease="Early Blight",
            healthy=False,
            stat_key="Early Blight",
            confidence=0.91,
            db_path=self.db_path,
        )

        user_history = db.get_history(user_id=user["id"], db_path=self.db_path)
        self.assertEqual(len(user_history), 2)
        user_stats = db.get_stats(user_id=user["id"], db_path=self.db_path)
        self.assertEqual(user_stats, [{"name": "Late Blight", "cases": 1}])

        # Guest callers must only see guest scans, never registered users' scans
        guest_history = db.get_history(user_id=None, db_path=self.db_path)
        self.assertEqual(len(guest_history), 1)
        self.assertEqual(guest_history[0]["crop"], "Potato")
        self.assertNotIn("user_id", guest_history[0])

        guest_stats = db.get_stats(user_id=None, db_path=self.db_path)
        self.assertEqual(guest_stats, [{"name": "Early Blight", "cases": 1}])

    def test_register_validation_rejects_weak_passwords_and_bad_email(self) -> None:
        with self.assertRaises(ValidationError):
            main.RegisterRequest(name="Alex", email="farmer@example.com", password="short")
        with self.assertRaises(ValidationError):
            main.RegisterRequest(name="Alex", email="not-an-email", password="validpassword1")
        req = main.RegisterRequest(name="  Alex Farmer ", email="USER@Example.COM ", password="validpassword1")
        self.assertEqual(req.name, "Alex Farmer")
        self.assertEqual(req.email, "user@example.com")

    def test_upload_size_and_image_validation(self) -> None:
        oversized = UploadFile(filename="big.png", file=io.BytesIO(b"x" * 1024))
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(security.read_upload_limited(oversized, max_bytes=512))
        self.assertEqual(ctx.exception.status_code, 413)

        with self.assertRaises(HTTPException) as bad_ctx:
            security.validate_image_bytes(b"not-a-real-image")
        self.assertEqual(bad_ctx.exception.status_code, 400)

        buf = io.BytesIO()
        Image.new("RGB", (32, 32), color=(0, 128, 0)).save(buf, format="PNG")
        security.validate_image_bytes(buf.getvalue())

    def test_security_headers_rate_limit_and_error_masking_via_asgi(self) -> None:
        with mock.patch.dict(os.environ, {"CROPGUARD_DB_PATH": str(self.db_path)}):
            db.init_db(self.db_path)

            # Security headers and Cache-Control: no-store on auth endpoints
            bad_login = json.dumps({"email": "nobody@example.com", "password": "wrong"}).encode("utf-8")
            status_code, headers, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/auth/login",
                    headers={"content-type": "application/json"},
                    body=bad_login,
                    client=("10.0.0.1", 5000),
                )
            )
            self.assertEqual(status_code, 401)
            self.assertEqual(headers.get("x-content-type-options"), "nosniff")
            self.assertEqual(headers.get("x-frame-options"), "DENY")
            self.assertEqual(headers.get("cache-control"), "no-store")

            # Auth rate limit triggers 429 after 10 requests in 60s
            for _ in range(9):
                sc, _, _ = asyncio.run(
                    _asgi_request(
                        main.app,
                        "POST",
                        "/api/auth/login",
                        headers={"content-type": "application/json"},
                        body=bad_login,
                        client=("10.0.0.1", 5000),
                    )
                )
                self.assertEqual(sc, 401)

            sc_limited, limited_headers, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/auth/login",
                    headers={"content-type": "application/json"},
                    body=bad_login,
                    client=("10.0.0.1", 5000),
                )
            )
            self.assertEqual(sc_limited, 429)
            self.assertIn("retry-after", limited_headers)

            # Guest/unauthenticated requests to result endpoints must fail with 401
            farmer = db.get_user_by_email("farmer@cropguard.app", db_path=self.db_path)
            farmer_token = auth.create_token(farmer["id"], farmer["email"], farmer["name"], "user")

            sc_guest_hist, _, _ = asyncio.run(
                _asgi_request(main.app, "GET", "/api/history", client=("10.0.0.9", 5010))
            )
            self.assertEqual(sc_guest_hist, 401)
            sc_guest_stats, _, _ = asyncio.run(
                _asgi_request(main.app, "GET", "/api/stats", client=("10.0.0.9", 5011))
            )
            self.assertEqual(sc_guest_stats, 401)

            # Non-leaf / blank images must be rejected with 422 before running inference
            non_leaf_buf = io.BytesIO()
            non_leaf_img = Image.new("RGB", (120, 120), color=(215, 195, 180))
            ImageDraw.Draw(non_leaf_img).ellipse([35, 20, 85, 70], fill=(215, 165, 135))
            ImageDraw.Draw(non_leaf_img).rectangle([20, 75, 100, 120], fill=(40, 55, 85))
            non_leaf_img.save(non_leaf_buf, format="PNG")
            boundary = "----TestBoundary"
            non_leaf_body = (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="file"; filename="selfie.png"\r\n'
                "Content-Type: image/png\r\n\r\n"
            ).encode("utf-8") + non_leaf_buf.getvalue() + f"\r\n--{boundary}--\r\n".encode("utf-8")

            sc_guest_pred, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/predict",
                    headers={"content-type": f"multipart/form-data; boundary={boundary}"},
                    body=non_leaf_body,
                    client=("10.0.0.9", 5012),
                )
            )
            self.assertEqual(sc_guest_pred, 401)

            with mock.patch("classifier.classify_image_bytes") as mock_clf:
                sc_non_leaf, _, _ = asyncio.run(
                    _asgi_request(
                        main.app,
                        "POST",
                        "/api/predict",
                        headers={
                            "authorization": f"Bearer {farmer_token}",
                            "content-type": f"multipart/form-data; boundary={boundary}",
                        },
                        body=non_leaf_body,
                        client=("10.0.0.4", 5003),
                    )
                )
            self.assertEqual(sc_non_leaf, 422)
            mock_clf.assert_not_called()

            # Predict error masking: internal exception details must not leak to clients
            img_buf = io.BytesIO()
            leaf_img = Image.new("RGB", (120, 120), color=(110, 95, 80))
            ImageDraw.Draw(leaf_img).ellipse([20, 15, 100, 105], fill=(45, 135, 45))
            ImageDraw.Draw(leaf_img).line([60, 20, 60, 100], fill=(90, 175, 75), width=3)
            leaf_img.save(img_buf, format="PNG")
            multipart_body = (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="file"; filename="leaf.png"\r\n'
                "Content-Type: image/png\r\n\r\n"
            ).encode("utf-8") + img_buf.getvalue() + f"\r\n--{boundary}--\r\n".encode("utf-8")

            with mock.patch("classifier.classify_image_bytes", side_effect=RuntimeError("SECRET_INTERNAL_STACK")):
                sc_pred, _, body_pred = asyncio.run(
                    _asgi_request(
                        main.app,
                        "POST",
                        "/api/predict",
                        headers={
                            "authorization": f"Bearer {farmer_token}",
                            "content-type": f"multipart/form-data; boundary={boundary}",
                        },
                        body=multipart_body,
                        client=("10.0.0.2", 5001),
                    )
                )
            self.assertEqual(sc_pred, 500)
            self.assertNotIn(b"SECRET_INTERNAL_STACK", body_pred)

            # Low-confidence guardrail flags uncertain or close-margin predictions
            self.assertTrue(main._is_low_confidence([{"label": "Tomato___Early_blight", "score": 0.42}]))
            self.assertTrue(
                main._is_low_confidence(
                    [
                        {"label": "Tomato___Early_blight", "score": 0.60},
                        {"label": "Tomato___Late_blight", "score": 0.50},
                    ]
                )
            )
            self.assertFalse(
                main._is_low_confidence(
                    [
                        {"label": "Tomato___Early_blight", "score": 0.91},
                        {"label": "Tomato___Late_blight", "score": 0.05},
                    ]
                )
            )

            low_preds = [
                {"label": "Tomato___Early_blight", "score": 0.41},
                {"label": "Tomato___Late_blight", "score": 0.35},
                {"label": "Tomato___healthy", "score": 0.24},
            ]
            with mock.patch("classifier.classify_image_bytes", return_value=low_preds):
                sc_low, _, body_low = asyncio.run(
                    _asgi_request(
                        main.app,
                        "POST",
                        "/api/predict",
                        headers={
                            "authorization": f"Bearer {farmer_token}",
                            "content-type": f"multipart/form-data; boundary={boundary}",
                        },
                        body=multipart_body,
                        client=("10.0.0.3", 5002),
                    )
                )
            self.assertEqual(sc_low, 200)
            payload_low = json.loads(body_low.decode("utf-8"))
            self.assertTrue(payload_low["low_confidence"])
            self.assertEqual(payload_low["confidence_threshold"], main.LOW_CONFIDENCE_THRESHOLD)

    def test_leaf_chat_endpoints_and_bilingual_answers(self) -> None:
        with mock.patch.dict(os.environ, {"CROPGUARD_DB_PATH": str(self.db_path)}):
            db.init_db(self.db_path)
            farmer = db.get_user_by_email("farmer@cropguard.app", db_path=self.db_path)
            farmer_token = auth.create_token(farmer["id"], farmer["email"], farmer["name"], "user")
            boundary = "----ChatTestBoundary"

            # Unauthenticated guests cannot receive chat or chat/diagnose results
            sc_guest_chat, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/chat",
                    headers={"content-type": "application/json"},
                    body=json.dumps({"message": "How do I treat tomato blight?"}).encode("utf-8"),
                    client=("10.0.0.15", 5015),
                )
            )
            self.assertEqual(sc_guest_chat, 401)

            img_buf = io.BytesIO()
            leaf_img = Image.new("RGB", (120, 120), color=(110, 95, 80))
            ImageDraw.Draw(leaf_img).ellipse([20, 15, 100, 105], fill=(45, 135, 45))
            ImageDraw.Draw(leaf_img).line([60, 20, 60, 100], fill=(90, 175, 75), width=3)
            leaf_img.save(img_buf, format="PNG")

            multipart_chat = (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="message"\r\n\r\n'
                "How do I treat this?\r\n"
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="file"; filename="leaf.png"\r\n'
                "Content-Type: image/png\r\n\r\n"
            ).encode("utf-8") + img_buf.getvalue() + f"\r\n--{boundary}--\r\n".encode("utf-8")

            sc_guest_diag, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/chat/diagnose",
                    headers={"content-type": f"multipart/form-data; boundary={boundary}"},
                    body=multipart_chat,
                    client=("10.0.0.15", 5016),
                )
            )
            self.assertEqual(sc_guest_diag, 401)

            preds = [
                {"label": "Tomato___Early_blight", "score": 0.91},
                {"label": "Tomato___Late_blight", "score": 0.06},
                {"label": "Tomato___healthy", "score": 0.03},
            ]
            with mock.patch("classifier.classify_image_bytes", return_value=preds):
                sc_diag, _, body_diag = asyncio.run(
                    _asgi_request(
                        main.app,
                        "POST",
                        "/api/chat/diagnose",
                        headers={
                            "authorization": f"Bearer {farmer_token}",
                            "content-type": f"multipart/form-data; boundary={boundary}",
                        },
                        body=multipart_chat,
                        client=("10.0.0.5", 5004),
                    )
                )
            self.assertEqual(sc_diag, 200)
            diag_payload = json.loads(body_diag.decode("utf-8"))
            self.assertEqual(diag_payload["top"]["info"]["disease"], "Early Blight")
            self.assertIn("Treatment plan", diag_payload["reply"])
            self.assertTrue(len(diag_payload["suggested_questions"]) >= 3)

            # Follow-up question in Hindi using the scan context
            followup_body = json.dumps(
                {
                    "message": "इसके मुख्य लक्षण क्या हैं?",
                    "scan_context": {
                        "scan_id": diag_payload["scan_id"],
                        "low_confidence": diag_payload["low_confidence"],
                        "top": diag_payload["top"],
                        "ranked": diag_payload["ranked"],
                    },
                }
            ).encode("utf-8")
            sc_hi, _, body_hi = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/chat?lang=hi",
                    headers={
                        "authorization": f"Bearer {farmer_token}",
                        "content-type": "application/json",
                    },
                    body=followup_body,
                    client=("10.0.0.5", 5004),
                )
            )
            self.assertEqual(sc_hi, 200)
            hi_asgi_payload = json.loads(body_hi.decode("utf-8"))
            self.assertEqual(hi_asgi_payload["lang"], "hi")
            self.assertIn("symptoms", hi_asgi_payload["intent"])
            self.assertIn("टमाटर", hi_asgi_payload["reply"])

            # Non-leaf photo sent to /api/chat/diagnose is rejected with 422
            non_leaf_buf = io.BytesIO()
            Image.new("RGB", (120, 120), color=(215, 195, 180)).save(non_leaf_buf, format="PNG")
            non_leaf_chat = (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="file"; filename="blank.png"\r\n'
                "Content-Type: image/png\r\n\r\n"
            ).encode("utf-8") + non_leaf_buf.getvalue() + f"\r\n--{boundary}--\r\n".encode("utf-8")
            sc_non_leaf, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/chat/diagnose",
                    headers={
                        "authorization": f"Bearer {farmer_token}",
                        "content-type": f"multipart/form-data; boundary={boundary}",
                    },
                    body=non_leaf_chat,
                    client=("10.0.0.5", 5004),
                )
            )
            self.assertEqual(sc_non_leaf, 422)

            hi_reply = main.chat(
                main.ChatRequest(
                    message="इसके मुख्य लक्षण क्या हैं?",
                    scan_context=diag_payload,
                ),
                lang="hi",
            )
            self.assertEqual(hi_reply["lang"], "hi")
            self.assertIn("symptoms", hi_reply["intent"])
            self.assertIn("टमाटर", hi_reply["reply"])

            # Symptom-only chat without scan context matches knowledge base
            symptom_reply = main.chat(
                main.ChatRequest(message="My apple leaf has bright yellow-orange spots"),
                lang="en",
            )
            self.assertEqual(symptom_reply["intent"], "knowledge_match")
            self.assertTrue(len(symptom_reply["matched_guides"]) >= 1)
            self.assertIn("Rust", symptom_reply["reply"])

    def test_tracking_and_admin_endpoints(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "CROPGUARD_DB_PATH": str(self.db_path),
                "CROPGUARD_ADMIN_NAME": "Test Admin",
                "CROPGUARD_ADMIN_EMAIL": "test-admin@example.com",
                "CROPGUARD_ADMIN_PASSWORD": "test-admin-password-123",
            },
        ):
            db.init_db(self.db_path)

            # 1. Track a guest visit and a search query (including formula-like prefix to verify CSV safety)
            sc_v, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/track/visit",
                    headers={
                        "content-type": "application/json",
                        "user-agent": "Mozilla/5.0 Chrome/122.0",
                        "x-visitor-id": "visitor-abc-123",
                    },
                    body=json.dumps({"page": "library", "session_mode": "guest", "lang": "en"}).encode("utf-8"),
                    client=("10.0.0.21", 6001),
                )
            )
            self.assertEqual(sc_v, 200)

            sc_s, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/track/search",
                    headers={
                        "content-type": "application/json",
                        "x-visitor-id": "visitor-abc-123",
                    },
                    body=json.dumps(
                        {
                            "event_type": "library_search",
                            "query": "=SUM(1,2) blight",
                            "metadata": {"crop": "Tomato", "matches": 2},
                            "lang": "en",
                        }
                    ).encode("utf-8"),
                    client=("10.0.0.21", 6001),
                )
            )
            self.assertEqual(sc_s, 200)

            # 2. Regular user cannot log into /api/admin/login or access /api/admin/overview
            sc_non_admin_login, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/admin/login",
                    headers={"content-type": "application/json"},
                    body=json.dumps({"email": "farmer@cropguard.app", "password": "harvest123"}).encode("utf-8"),
                    client=("10.0.0.22", 6002),
                )
            )
            self.assertEqual(sc_non_admin_login, 403)

            farmer = db.get_user_by_email("farmer@cropguard.app", db_path=self.db_path)
            farmer_token = auth.create_token(farmer["id"], farmer["email"], farmer["name"], "user")
            sc_non_admin_ov, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "GET",
                    "/api/admin/overview",
                    headers={"authorization": f"Bearer {farmer_token}"},
                    client=("10.0.0.22", 6002),
                )
            )
            self.assertEqual(sc_non_admin_ov, 403)

            # 3. Seeded admin can log in and inspect visits, searches, users, and CSV export
            admin_seed = db.get_admin_seed()
            sc_admin_login, _, body_admin_login = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/admin/login",
                    headers={"content-type": "application/json"},
                    body=json.dumps({"email": admin_seed["email"], "password": admin_seed["password"]}).encode("utf-8"),
                    client=("10.0.0.23", 6003),
                )
            )
            self.assertEqual(sc_admin_login, 200)
            admin_token = json.loads(body_admin_login.decode("utf-8"))["token"]

            sc_ov, _, body_ov = asyncio.run(
                _asgi_request(
                    main.app,
                    "GET",
                    "/api/admin/overview",
                    headers={"authorization": f"Bearer {admin_token}"},
                    client=("10.0.0.23", 6003),
                )
            )
            self.assertEqual(sc_ov, 200)
            ov = json.loads(body_ov.decode("utf-8"))
            self.assertEqual(ov["summary"]["total_visits"], 1)
            self.assertEqual(ov["summary"]["unique_visitors"], 1)
            self.assertEqual(ov["summary"]["total_searches"], 1)

            sc_vis, _, body_vis = asyncio.run(
                _asgi_request(
                    main.app,
                    "GET",
                    "/api/admin/visits?search=visitor-abc",
                    headers={"authorization": f"Bearer {admin_token}"},
                    client=("10.0.0.23", 6003),
                )
            )
            self.assertEqual(sc_vis, 200)
            vis_payload = json.loads(body_vis.decode("utf-8"))
            self.assertEqual(len(vis_payload["visits"]), 1)
            self.assertEqual(vis_payload["visits"][0]["ip_address"], "10.0.0.21")

            sc_srch, _, body_srch = asyncio.run(
                _asgi_request(
                    main.app,
                    "GET",
                    "/api/admin/searches?event_type=library_search",
                    headers={"authorization": f"Bearer {admin_token}"},
                    client=("10.0.0.23", 6003),
                )
            )
            self.assertEqual(sc_srch, 200)
            srch_payload = json.loads(body_srch.decode("utf-8"))
            self.assertEqual(srch_payload["items"][0]["query"], "=SUM(1,2) blight")

            # 4. CSV export sanitizes leading formula characters
            sc_exp, _, body_exp = asyncio.run(
                _asgi_request(
                    main.app,
                    "GET",
                    "/api/admin/export?dataset=searches",
                    headers={"authorization": f"Bearer {admin_token}"},
                    client=("10.0.0.23", 6003),
                )
            )
            self.assertEqual(sc_exp, 200)
            self.assertIn("'=SUM(1,2) blight", body_exp.decode("utf-8"))

            # 5. Admin can disable and re-enable a non-admin user
            sc_disable, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "PATCH",
                    f"/api/admin/users/{farmer['id']}/status",
                    headers={
                        "authorization": f"Bearer {admin_token}",
                        "content-type": "application/json",
                    },
                    body=json.dumps({"is_active": False}).encode("utf-8"),
                    client=("10.0.0.23", 6003),
                )
            )
            self.assertEqual(sc_disable, 200)

            sc_disabled_login, _, _ = asyncio.run(
                _asgi_request(
                    main.app,
                    "POST",
                    "/api/auth/login",
                    headers={"content-type": "application/json"},
                    body=json.dumps({"email": "farmer@cropguard.app", "password": "harvest123"}).encode("utf-8"),
                    client=("10.0.0.22", 6002),
                )
            )
            self.assertEqual(sc_disabled_login, 403)


if __name__ == "__main__":
    unittest.main()
