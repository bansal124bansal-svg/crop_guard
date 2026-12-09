import json
from pathlib import Path
from typing import Any, Dict, Optional

DATA_PATH = Path(__file__).resolve().parent / "data" / "diseases.json"

with DATA_PATH.open("r", encoding="utf-8") as f:
    _RAW = json.load(f)

LABEL_MAP: Dict[str, str] = _RAW["label_map"]
SEVERITY_LABELS: Dict[str, Dict[str, str]] = _RAW["severity_labels"]
DISEASES: Dict[str, Dict[str, Dict[str, Any]]] = _RAW["diseases"]

_DISEASE_NAME_HI: Dict[str, str] = {
    en_val["disease"]: DISEASES["hi"][key]["disease"]
    for key, en_val in DISEASES["en"].items()
    if not en_val["healthy"] and key in DISEASES["hi"]
}

_WINDOW_SPECS: Dict[str, Dict[str, Dict[str, Any]]] = {
    "en": {
        "urgent": {
            "days_label": "1–2 days",
            "max_days": 2,
            "warning": "Treat within 1–2 days — otherwise you may be too late to save this plant, and the infection can spread rapidly to neighboring plants and nearby crops.",
        },
        "high": {
            "days_label": "2–4 days",
            "max_days": 4,
            "warning": "Treat within 2–4 days — delaying increases crop loss and risks spreading to nearby healthy plants.",
        },
        "moderate": {
            "days_label": "5–7 days",
            "max_days": 7,
            "warning": "Treat within 5–7 days — if left untreated, it can worsen across the foliage and spread to other plants nearby.",
        },
        "low": {
            "days_label": "7–10 days",
            "max_days": 10,
            "warning": "Monitor and treat within 7–10 days — acting early prevents wider spread to other plants in your field.",
        },
        "none": {
            "days_label": "Routine check (5–7 days)",
            "max_days": 0,
            "warning": "Plant looks healthy. Keep routine checks every 5–7 days so early signs never spread to nearby plants.",
        },
    },
    "hi": {
        "urgent": {
            "days_label": "1–2 दिन",
            "max_days": 2,
            "warning": "1–2 दिनों के भीतर उपचार शुरू करें — देर होने पर इस पौधे को बचाना मुश्किल होगा और यह रोग तेजी से आसपास के अन्य पौधों को भी प्रभावित कर सकता है।",
        },
        "high": {
            "days_label": "2–4 दिन",
            "max_days": 4,
            "warning": "2–4 दिनों के भीतर उपचार करें — देरी करने से फसल को अधिक नुकसान होगा और यह पास के स्वस्थ पौधों में भी फैल सकता है।",
        },
        "moderate": {
            "days_label": "5–7 दिन",
            "max_days": 7,
            "warning": "5–7 दिनों के भीतर उपचार करें — समय पर इलाज न करने पर यह पत्तियों में बढ़ेगा और आसपास के अन्य पौधों को भी प्रभावित कर सकता है।",
        },
        "low": {
            "days_label": "7–10 दिन",
            "max_days": 10,
            "warning": "7–10 दिनों के भीतर निगरानी और उपचार करें — समय रहते कार्रवाई करने से यह खेत के दूसरे पौधों में नहीं फैलेगा।",
        },
        "none": {
            "days_label": "नियमित जांच (5–7 दिन)",
            "max_days": 0,
            "warning": "पौधा स्वस्थ दिखता है। हर 5–7 दिन में नियमित जांच करते रहें ताकि कोई भी शुरुआती लक्षण पास के पौधों को प्रभावित न करे।",
        },
    },
}


def normalize_lang(lang: Optional[str]) -> str:
    return "hi" if lang == "hi" else "en"


def _spread_risk_note(info: Dict[str, Any], used_lang: str) -> str:
    if info.get("healthy"):
        return ""
    text = f"{info.get('disease', '')} {info.get('cause', '')}".lower()
    if any(k in text for k in ("virus", "विषाणु", "वायरस", "greening", "ग्रीनिंग", "whitefl", "psyllid", "सफेद मक्खी")):
        return (
            "इंसेक्ट वेक्टर (सफेद मक्खी/माहू/सिलिड) और संक्रमित पौधों से तेजी से पास की फसलों में फैलता है; प्रभावित पौधों को तुरंत अलग करें।"
            if used_lang == "hi"
            else "Spreads via insect vectors (whiteflies/psyllids/aphids) to neighboring plants; isolate or rogue severely affected plants quickly."
        )
    if any(k in text for k in ("bacteria", "bacterial", "जीवाणु", "बैक्टीरिया")):
        return (
            "पानी के छींटों, हवा-बारिश और गीले औजारों से आसपास के पौधों में फैलता है; गीले खेत में काम करने से बचें।"
            if used_lang == "hi"
            else "Spreads easily via rain splash, overhead watering, and tools to nearby plants; avoid working around wet foliage."
        )
    if any(k in text for k in ("mite", "माइट", "मकड़ी")):
        return (
            "गर्म और सूखे मौसम में हवा व पत्तों के संपर्क से तेजी से पास के पौधों पर फैलता है।"
            if used_lang == "hi"
            else "Spreads rapidly between touching leaves and in warm, dry airflow to neighboring plants."
        )
    return (
        "हवा, नमी और बारिश के पानी के माध्यम से इसके बीजाणु आसपास के पौधों तक पहुंच सकते हैं।"
        if used_lang == "hi"
        else "Spores can spread via wind, humidity, and water splash to nearby healthy plants."
    )


def get_treatment_window(info: Dict[str, Any], lang: str = "en") -> Dict[str, Any]:
    used_lang = normalize_lang(lang)
    healthy = bool(info.get("healthy"))
    severity = "none" if healthy else str(info.get("severity") or "moderate")
    spec = _WINDOW_SPECS[used_lang].get(severity, _WINDOW_SPECS[used_lang]["moderate"])
    return {
        "days_label": spec["days_label"],
        "max_days": spec["max_days"],
        "urgency_level": severity,
        "warning": spec["warning"],
        "spread_note": _spread_risk_note(info, used_lang),
        "healthy": healthy,
    }


def _enrich_guide(guide: Dict[str, Any], used_lang: str) -> Dict[str, Any]:
    return {
        **guide,
        "treatment_window": get_treatment_window(guide, used_lang),
    }


_ENRICHED_DISEASES: Dict[str, Dict[str, Dict[str, Any]]] = {
    lang_code: {
        key: _enrich_guide(guide, lang_code)
        for key, guide in lang_map.items()
    }
    for lang_code, lang_map in DISEASES.items()
}


def describe(label: str, lang: str = "en") -> Dict[str, Any]:
    """Return disease metadata for a PlantVillage or display label in the requested language."""
    used_lang = normalize_lang(lang)
    mapped = LABEL_MAP.get(label, label)
    guide = _ENRICHED_DISEASES[used_lang].get(mapped)
    if guide:
        return guide

    is_healthy = mapped.startswith("Healthy") or "healthy" in mapped.lower()
    if used_lang == "hi":
        fallback = {
            "crop": "पौधा",
            "disease": mapped,
            "healthy": is_healthy,
            "severity": "none" if is_healthy else "moderate",
            "cause": "मॉडल ने इस गाइड के बाहर का एक वर्ग बताया है।",
            "agent": f"सबसे करीबी मिलान {mapped} है। इसे केवल संकेत मानें और उपचार करने से पहले स्थानीय कृषि अधिकारी से पुष्टि करें।",
            "symptoms": ["फोटो में धब्बे, फफूंदी, मुड़ाव या मुरझाने के लक्षण जांचें"],
            "precautions": [
                "फोटो दोबारा लें: एक पत्ती, फ्रेम को भरती हुई, समान दिन की रोशनी में।",
                "जब तक रोग की पुष्टि न हो जाए, पौधे को स्वस्थ फसलों से अलग रखें।",
            ],
            "treatment": ["जब तक स्थानीय रोगों के जानकार पुष्टि न कर दें, किसी दवा का छिड़काव न करें।"],
        }
        return _enrich_guide(fallback, "hi")

    fallback = {
        "crop": "Plant",
        "disease": mapped,
        "healthy": is_healthy,
        "severity": "none" if is_healthy else "moderate",
        "cause": "The model returned a class outside this guide.",
        "agent": f"The closest match is {mapped}. Use it as a hint and confirm with a local agriculture officer before you treat the crop.",
        "symptoms": ["Check the photo for spots, mold, curling, or wilt"],
        "precautions": [
            "Retake the photo: one leaf, filling the frame, in even daylight.",
            "Keep the plant apart from healthy crops until you know what it is.",
        ],
        "treatment": ["Do not spray until someone who knows local diseases has confirmed the problem."],
    }
    return _enrich_guide(fallback, "en")


def severity_label(severity: str, lang: str = "en") -> str:
    used_lang = normalize_lang(lang)
    default = "जांचें" if used_lang == "hi" else "Check"
    return SEVERITY_LABELS[used_lang].get(severity, default)


def stat_key(info: Optional[Dict[str, Any]]) -> Optional[str]:
    if not info or info.get("healthy"):
        return None
    return info.get("disease")


def translate_disease_name(name: str, lang: str = "en") -> str:
    if normalize_lang(lang) == "hi":
        return _DISEASE_NAME_HI.get(name, name)
    return name


def list_diseases(lang: str = "en") -> Dict[str, Dict[str, Any]]:
    return _ENRICHED_DISEASES[normalize_lang(lang)]
