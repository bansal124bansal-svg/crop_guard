# Crop Disease Detection — Python Backend

Standalone **FastAPI + SQLite + PlantVillage** Python backend stored separately in `crop/backend/` so it does not mix with the React frontend in `crop/src/`.

## Setup & Run Locally (VS Code Terminal)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Once running:
- Interactive API docs (Swagger UI): `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`

## Features & Endpoints

- `POST /api/auth/register` — Create a user account (PBKDF2-SHA256 hashed password in `cropguard.db`)
- `POST /api/auth/login` — Sign in (seeded demo user: `farmer@cropguard.app` / `harvest123`) and receive a Bearer token
- `GET /api/auth/me` — Verify current Bearer token
- `GET /api/diseases?lang=en|hi` — All 38 PlantVillage crop/disease guides in English or Hindi
- `POST /api/predict?lang=en|hi` — Upload a leaf image (`file`), run PlantVillage MobileNetV2 classification, save scan in SQLite, and return top-3 predictions + treatment guide
- `GET /api/history?lang=en|hi` — Scan history from SQLite
- `GET /api/stats?lang=en|hi` — Top-5 detected diseases from SQLite

## Using a Local PlantVillage ONNX Model (Optional)

If you export your own PlantVillage model to ONNX (`config.json`, `preprocessor_config.json`, `model.onnx`), place those files inside:

```
backend/models/plantvillage/
```

The classifier automatically detects `backend/models/plantvillage/model.onnx` and runs inference offline via `onnxruntime`. Otherwise, it uses Hugging Face `transformers` (`linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification`).
