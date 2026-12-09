# CropGuard — AI Plant Disease Detection

![Python](https://img.shields.io/badge/Python-3.9%2B-3776AB?style=flat&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat&logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat&logo=vite&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Database-003B57?style=flat&logo=sqlite&logoColor=white)
![Model](https://img.shields.io/badge/CNN-MobileNetV2-FF6F00?style=flat)

**CropGuard** is a full-stack, bilingual (**English & Hindi**) AI plant leaf disease diagnostic web application. Farmers and growers can upload a leaf photo to receive instant disease classification, top-3 confidence scores, severity indicators, and actionable precautions and treatment guidance in their preferred language.

---

## Key Features

- **AI Leaf Scanner (CNN):** Classifies leaf images into **38 PlantVillage classes across 14 crops** using a fine-tuned **MobileNetV2** Convolutional Neural Network (`224×224` RGB input) and returns the **top-3 predictions** with confidence scores.
- **Bilingual Experience (English & Hindi):** Complete UI localization (`en` / `hi`) and localized crop/disease guides (cause, symptoms, precautions, and treatment steps).
- **38-Class Disease Encyclopedia:** Built-in searchable library covering all 14 supported crops and their diseases.
- **Scan History & Analytics:** Persists scan results in SQLite and displays the top-5 most frequently detected diseases.
- **User Accounts & Guest Mode:** Register/sign in with Bearer token authentication, try the one-click demo farmer account, or scan in guest mode.
- **Offline-Ready ONNX Inference:** Automatically switches to local `onnxruntime` inference when an exported `model.onnx` is placed inside `backend/models/plantvillage/`.
- **API Security Hardening:**
  - PBKDF2-HMAC-SHA256 password hashing (600,000 iterations) & HMAC-SHA256 signed Bearer tokens
  - Strict isolation between authenticated user scans and anonymous guest scans
  - Per-IP sliding-window rate limiting (`429 Too Many Requests`)
  - 10 MB upload size limit, image format allowlist (`PNG`/`JPEG`/`WEBP`/`BMP`), and `8192×8192` / decompression-bomb guards
  - Restricted CORS and security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `CSP`, `Cache-Control: no-store`)

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 6, JavaScript (JSX), CSS3, Lucide React |
| **Backend** | Python 3, FastAPI, Uvicorn, Pydantic |
| **AI / ML** | MobileNetV2 (`linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification`), Hugging Face `transformers`, PyTorch, ONNX Runtime, Pillow, NumPy |
| **Database** | SQLite (`backend/cropguard.db`) |

---

## Supported Crops (14 Crops / 38 Classes)

| Crop | Supported Classes |
| :--- | :--- |
| **Apple** | Apple Scab, Black Rot, Cedar Apple Rust, Healthy |
| **Blueberry** | Healthy |
| **Cherry** | Powdery Mildew, Healthy |
| **Citrus** | Citrus Greening |
| **Corn** | Gray Leaf Spot, Common Rust, Northern Leaf Blight, Healthy |
| **Grape** | Black Rot, Esca, Leaf Blight, Healthy |
| **Peach** | Bacterial Spot, Healthy |
| **Pepper** | Bacterial Spot, Healthy |
| **Potato** | Early Blight, Late Blight, Healthy |
| **Raspberry** | Healthy |
| **Soybean** | Healthy |
| **Squash** | Powdery Mildew |
| **Strawberry** | Leaf Scorch, Healthy |
| **Tomato** | Bacterial Spot, Early Blight, Late Blight, Leaf Mold, Septoria Leaf Spot, Spider Mites, Target Spot, Yellow Leaf Curl Virus, Mosaic Virus, Healthy |

---

## Project Structure

```text
.
├── README.md
├── .gitignore
├── backend/
│   ├── main.py              # FastAPI app, endpoints, CORS & security headers
│   ├── classifier.py        # MobileNetV2 (transformers / ONNX Runtime) inference
│   ├── diseases.py          # Bilingual disease guide lookup & helpers
│   ├── auth.py              # PBKDF2 password hashing & HMAC-SHA256 token auth
│   ├── db.py                # SQLite schema, users, scans, history & stats
│   ├── security.py          # Sliding-window rate limiter & upload/image guards
│   ├── test_backend.py      # Unit & ASGI security test suite
│   ├── requirements.txt     # Python dependencies
│   └── data/
│       └── diseases.json    # 38-class bilingual (EN/HI) disease knowledge base
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js       # Vite dev server (127.0.0.1:5185) + /api & /health proxy
    └── src/
        ├── App.jsx
        ├── api/client.js    # REST & multipart API client
        ├── i18n/translations.js
        └── components/      # AuthPage, ScannerView, LibraryView, HistoryView, AnalyticsView
```

---

## Getting Started

### Prerequisites
- **Python 3.9+**
- **Node.js 18+** and **npm**

### 1. Clone the Repository
```bash
git clone <your-repo-url>
cd "crop main project"
```

### 2. Backend Setup
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Start the FastAPI server:
```bash
python3 -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

### 3. Frontend Setup
Open a second terminal from the repository root:
```bash
cd frontend
npm install
npm run dev
```

### 4. Run Both Together (macOS / Linux / VS Code Terminal)
From the repository root (after installing dependencies):
```bash
(trap 'kill 0' INT TERM; (cd backend && .venv/bin/python3 -m uvicorn main:app --reload --host 127.0.0.1 --port 8000) & (cd frontend && npm run dev) & wait)
```

### Open the App
- **Frontend UI:** `http://127.0.0.1:5185`
- **Backend API:** `http://127.0.0.1:8000`
- **Swagger API Docs (dev):** `http://127.0.0.1:8000/docs`
- **Health Check:** `http://127.0.0.1:8000/health`
- **Seeded Demo Account:** `farmer@cropguard.app` / `harvest123`

> **Note on first prediction:** On the first leaf scan (when no local ONNX model is present), `transformers` downloads `linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification` from Hugging Face and caches it locally under `~/.cache/huggingface/hub`.

---

## Offline ONNX Mode (Optional)

To run inference 100% offline without Hugging Face network access, export your PlantVillage model to ONNX and place these files in `backend/models/plantvillage/`:
- `config.json`
- `preprocessor_config.json`
- `model.onnx`

`backend/classifier.py` automatically detects `model.onnx` and uses `onnxruntime` for inference.

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | API status & endpoint list |
| `GET` | `/health` | Backend health & active ML model source |
| `POST` | `/api/auth/register?lang=en\|hi` | Register a new user account |
| `POST` | `/api/auth/login?lang=en\|hi` | Sign in and obtain a Bearer token |
| `GET` | `/api/auth/me` | Verify current Bearer token |
| `GET` | `/api/diseases?lang=en\|hi` | Get all 38 localized disease guides |
| `POST` | `/api/predict?lang=en\|hi` | Upload a leaf image (`file`) for diagnosis |
| `GET` | `/api/history?lang=en\|hi` | Fetch authenticated user (or isolated guest) scan history |
| `GET` | `/api/stats?lang=en\|hi` | Fetch top-5 detected diseases |

---

## Environment Variables

| Variable | Description | Default |
| :--- | :--- | :--- |
| `CROPGUARD_SECRET` | HMAC token signing key (min 32 characters; set in production) | Auto-generated in `backend/.secret_key` |
| `CROPGUARD_ENV` | Set to `production` to disable `/docs`, `/redoc`, and `/openapi.json` | `development` |
| `CROPGUARD_ALLOWED_ORIGINS` | Comma-separated CORS origin allowlist | Localhost Vite origins (`5173`, `5175`, `5185`) |
| `CROPGUARD_DB_PATH` | Custom SQLite database path | `backend/cropguard.db` |
| `CROPGUARD_TRUST_PROXY` | Set to `1` behind a trusted reverse proxy for `X-Forwarded-For` | Disabled |
| `CROPGUARD_DISABLE_RATE_LIMIT` | Set to `1` to disable rate limiting | Disabled |
| `VITE_API_BASE_URL` | Optional frontend API base URL override | Empty (uses Vite dev proxy) |

---

## Testing & Production Build

**Run backend unit & security tests:**
```bash
cd backend
.venv/bin/python3 -m unittest test_backend.py -v
```

**Build frontend for production:**
```bash
cd frontend
npm run build
```

---

## Disclaimer

CropGuard predictions and treatment guides are intended as an educational and decision-support aid. Always verify severe crop infections with a local agricultural officer before applying chemical treatments.
