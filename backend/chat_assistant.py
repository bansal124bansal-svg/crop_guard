import re
from typing import Any, Dict, List, Optional, Set, Tuple

import diseases

_STOP_WORDS = {
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "am", "it", "its",
    "this", "that", "these", "those", "my", "our", "your", "i", "me", "we", "you",
    "in", "on", "at", "to", "for", "of", "with", "from", "by", "about", "as", "or",
    "and", "but", "if", "so", "do", "does", "did", "can", "could", "should", "would",
    "will", "what", "which", "who", "whom", "how", "why", "when", "where", "tell",
    "give", "show", "please", "leaf", "leaves", "plant", "plants", "crop", "crops",
    "disease", "problem", "issue", "result", "scan", "photo", "image",
    "क्या", "है", "हैं", "में", "पर", "के", "की", "का", "को", "से", "और", "या",
    "यह", "इस", "मेरा", "मेरे", "पत्ता", "पत्ते", "पत्ती", "पौधे", "पौधा", "रोग", "फसल",
    "बताएं", "बताओ", "कृपया", "कैसे", "क्यों",
}

_SUPPORTED_CROPS_EN = [
    "Apple", "Blueberry", "Cherry", "Citrus (Orange)", "Corn (Maize)", "Grape",
    "Peach", "Bell Pepper", "Potato", "Raspberry", "Soybean", "Squash",
    "Strawberry", "Tomato",
]

_SUPPORTED_CROPS_HI = [
    "सेब", "ब्लूबेरी", "चेरी", "संतरा / नींबू प्रजाति", "मक्का", "अंगूर",
    "आड़ू", "शिमला मिर्च", "आलू", "रसभरी", "सोयाबीन", "कद्दू / स्क्वैश",
    "स्ट्रॉबेरी", "टमाटर",
]

_INTENT_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "symptoms": (
        "symptom", "symptoms", "sign", "signs", "look like", "looks like", "spot", "spots",
        "yellow", "brown", "black", "mold", "curl", "wilt", "lesion", "blister", "scab",
        "लक्षण", "पहचान", "निशान", "धब्बे", "धब्बा", "पीला", "काला", "भूरा", "फफूंदी", "मुड़ाव",
        "lakshan",
    ),
    "treatment": (
        "treat", "treatment", "cure", "remedy", "fix", "spray", "medicine", "fungicide",
        "pesticide", "bactericide", "control", "manage", "heal", "solution", "step", "steps",
        "do now", "next step", "what should i do", "how to save",
        "उपचार", "इलाज", "दवा", "दवाई", "छिड़काव", "स्प्रे", "नियंत्रण", "ठीक", "समाधान", "क्या करें",
        "upchar", "ilaj", "dawa",
    ),
    "precautions": (
        "precaution", "precautions", "prevent", "prevention", "avoid", "protect", "spread",
        "stop spread", "safe", "hygiene", "sanitation", "water", "watering", "prune",
        "सावधानी", "सावधानियां", "रोकथाम", "बचाव", "बचें", "फैलने", "सुरक्षा", "रोकें",
        "savdhani", "bachav",
    ),
    "cause": (
        "cause", "causes", "caused", "why", "reason", "origin", "fungus", "bacteria",
        "virus", "mite", "pathogen", "weather", "spread by",
        "कारण", "क्यों", "वजह", "किससे", "फफूंद", "बैक्टीरिया", "वायरस", "जीवाणु", "विषाणु",
        "karan",
    ),
    "severity": (
        "severity", "severe", "urgent", "urgency", "serious", "dangerous", "bad", "risk",
        "critical", "how fast", "emergency", "days", "how long", "within", "late", "delay",
        "affect other", "other plant", "nearby",
        "गंभीर", "गंभीरता", "खतरनाक", "खतरा", "तुरंत", "कितना", "जरूरी", "दिन", "देर", "दूसरे पौधों",
    ),
    "alternatives": (
        "other", "alternative", "alternatives", "second", "third", "top 3", "candidate",
        "candidates", "confidence", "score", "accurate", "accuracy", "sure", "certain",
        "probability", "percentage", "match", "matches",
        "अन्य", "दूसरा", "तीसरा", "विकल्प", "विश्वसनीयता", "प्रतिशत", "पक्का", "संभावना",
    ),
    "crops": (
        "which crop", "what crop", "supported crop", "supported plant", "which plant",
        "list crop", "how many crop", "38 class", "14 crop",
        "कौन सी फसल", "कौन-सी फसल", "समर्थित फसल", "कितनी फसल", "कौन से पौधे",
    ),
    "photo_tips": (
        "how to scan", "take photo", "take a photo", "photo tip", "camera", "upload",
        "blurry", "lighting", "daylight",
        "फोटो कैसे", "तस्वीर कैसे", "कैमरा", "अपलोड", "धुंधली", "रोशनी",
    ),
}

_GREETING_EXACT = {
    "hi", "hello", "hey", "hii", "helo", "namaste", "good morning", "good afternoon",
    "good evening", "help", "start", "नमस्ते", "नमस्कार", "हेलो", "हाय", "मदद", "सहायता",
}


def _tokenize(text: str) -> List[str]:
    cleaned = re.sub(r"[^\w\u0900-\u097F]+", " ", text.lower())
    return [tok for tok in cleaned.split() if len(tok) >= 2 and tok not in _STOP_WORDS]


def _detect_intents(message: str) -> Set[str]:
    lowered = message.strip().lower()
    intents: Set[str] = set()

    if lowered in _GREETING_EXACT or any(lowered.startswith(g + " ") for g in ("hi", "hello", "hey", "namaste", "नमस्ते")):
        if len(lowered.split()) <= 4:
            intents.add("greeting")

    for intent, keywords in _INTENT_KEYWORDS.items():
        for kw in keywords:
            if kw in lowered:
                intents.add(intent)
                break

    return intents


def _format_bullets(items: List[str]) -> str:
    return "\n".join(f"• {item}" for item in items if item)


def _search_guides(query: str, used_lang: str, limit: int = 3) -> List[Dict[str, Any]]:
    tokens = _tokenize(query)
    if not tokens:
        return []

    lowered = query.lower()
    en_map = diseases.list_diseases("en")
    hi_map = diseases.list_diseases("hi")
    scored: List[Tuple[int, str, Dict[str, Any]]] = []

    for key, en_guide in en_map.items():
        hi_guide = hi_map.get(key, en_guide)
        score = 0

        en_crop = en_guide.get("crop", "").lower()
        hi_crop = hi_guide.get("crop", "").lower()
        en_disease = en_guide.get("disease", "").lower()
        hi_disease = hi_guide.get("disease", "").lower()

        if en_crop and en_crop in lowered:
            score += 8
        if hi_crop and hi_crop in lowered:
            score += 8
        if en_disease and en_disease in lowered:
            score += 12
        if hi_disease and hi_disease in lowered:
            score += 12

        crop_tokens = set(_tokenize(f"{en_crop} {hi_crop}"))
        disease_tokens = set(_tokenize(f"{en_disease} {hi_disease}"))
        body_text = " ".join(
            [
                en_guide.get("cause", ""),
                en_guide.get("agent", ""),
                " ".join(en_guide.get("symptoms", [])),
                " ".join(en_guide.get("precautions", [])),
                " ".join(en_guide.get("treatment", [])),
                hi_guide.get("cause", ""),
                hi_guide.get("agent", ""),
                " ".join(hi_guide.get("symptoms", [])),
                " ".join(hi_guide.get("precautions", [])),
                " ".join(hi_guide.get("treatment", [])),
            ]
        ).lower()

        for tok in tokens:
            if tok in disease_tokens:
                score += 6
            elif tok in crop_tokens:
                score += 4
            elif tok in body_text:
                score += 2

        if "healthy" in lowered or "स्वस्थ" in lowered:
            if en_guide.get("healthy"):
                score += 3
        elif en_guide.get("healthy") and score > 0 and len(tokens) > 1:
            # Slightly prefer diseased guides when user describes symptoms
            score -= 1

        if score >= 6:
            localized = diseases.list_diseases(used_lang).get(key, en_guide)
            scored.append((score, key, localized))

    scored.sort(key=lambda item: (-item[0], item[1]))
    results: List[Dict[str, Any]] = []
    for score, key, guide in scored[:limit]:
        results.append(
            {
                "key": key,
                "score": score,
                "severity_label": diseases.severity_label(guide.get("severity", "moderate"), used_lang),
                "info": guide,
            }
        )
    return results


def _normalize_scan_context(scan_context: Optional[Dict[str, Any]], used_lang: str) -> Optional[Dict[str, Any]]:
    if not scan_context or not isinstance(scan_context, dict):
        return None

    top = scan_context.get("top")
    if not isinstance(top, dict):
        return None

    ranked_raw = scan_context.get("ranked")
    ranked: List[Dict[str, Any]] = []
    if isinstance(ranked_raw, list) and ranked_raw:
        for item in ranked_raw[:3]:
            if not isinstance(item, dict):
                continue
            label = str(item.get("label") or "")
            info = diseases.describe(label, used_lang) if label else item.get("info")
            if not isinstance(info, dict):
                continue
            ranked.append(
                {
                    "label": label,
                    "score": float(item.get("score", 0.0)),
                    "severity_label": diseases.severity_label(info.get("severity", "moderate"), used_lang),
                    "info": info,
                }
            )

    if not ranked:
        label = str(top.get("label") or "")
        info = diseases.describe(label, used_lang) if label else top.get("info")
        if not isinstance(info, dict):
            return None
        ranked.append(
            {
                "label": label,
                "score": float(top.get("score", 0.0)),
                "severity_label": diseases.severity_label(info.get("severity", "moderate"), used_lang),
                "info": info,
            }
        )

    return {
        "scan_id": scan_context.get("scan_id"),
        "low_confidence": bool(scan_context.get("low_confidence", False)),
        "top": ranked[0],
        "ranked": ranked,
    }


def _suggested_questions(has_scan: bool, is_healthy: bool, used_lang: str) -> List[str]:
    if not has_scan:
        if used_lang == "hi":
            return [
                "टमाटर के पत्ते पर काले धब्बे हैं",
                "कौन-कौन सी फसलें समर्थित हैं?",
                "पत्ते की साफ फोटो कैसे लें?",
            ]
        return [
            "My tomato leaf has dark spots",
            "Which crops are supported?",
            "How should I take a good leaf photo?",
        ]

    if is_healthy:
        if used_lang == "hi":
            return [
                "स्वस्थ पत्ते की देखभाल कैसे करें?",
                "रोग से बचाव की सावधानियां क्या हैं?",
                "अन्य संभावित अनुमान क्या हैं?",
            ]
        return [
            "How do I keep this plant healthy?",
            "What precautions prevent future disease?",
            "What were the other model matches?",
        ]

    if used_lang == "hi":
        return [
            "इसका उपचार कैसे करें?",
            "इसके मुख्य लक्षण क्या हैं?",
            "फैलने से रोकने की सावधानियां बताएं",
            "यह रोग किस कारण होता है?",
        ]
    return [
        "How do I treat this?",
        "What are the main symptoms?",
        "What precautions prevent spread?",
        "What caused this disease?",
    ]


def _build_scan_reply(
    ctx: Dict[str, Any],
    intents: Set[str],
    used_lang: str,
    *,
    is_fresh_upload: bool = False,
) -> Tuple[str, str]:
    top = ctx["top"]
    info = top["info"]
    score_pct = round(float(top["score"]) * 100, 1)
    sev = top["severity_label"]
    low_conf = ctx["low_confidence"]
    crop = info.get("crop", "")
    disease = info.get("disease", "")
    healthy = bool(info.get("healthy"))

    parts: List[str] = []

    if is_fresh_upload:
        if used_lang == "hi":
            parts.append(
                f"मैंने आपके पत्ते की जांच पूरी कर ली है: **{crop} — {disease}** "
                f"(विश्वसनीयता: **{score_pct}%**, स्तर: **{sev}**)."
            )
        else:
            parts.append(
                f"I analyzed your leaf photo: **{crop} — {disease}** "
                f"(confidence: **{score_pct}%**, action level: **{sev}**)."
            )
        if low_conf:
            if used_lang == "hi":
                parts.append(
                    "ध्यान दें: मॉडल की विश्वसनीयता कम है। दवा छिड़कने से पहले दिन की समान रोशनी में एक पत्ते की स्पष्ट फोटो दोबारा लेकर पुष्टि करें।"
                )
            else:
                parts.append(
                    "Note: Confidence is relatively low. Please verify with a close, clear daylight photo of a single leaf before applying treatment."
                )

    specific_intents = intents & {"symptoms", "treatment", "precautions", "cause", "severity", "alternatives"}

    if not specific_intents:
        # Full structured overview
        if not is_fresh_upload:
            if used_lang == "hi":
                parts.append(
                    f"मौजूदा पत्ते का परिणाम **{crop} — {disease}** है (विश्वसनीयता: **{score_pct}%**, स्तर: **{sev}**)."
                )
            else:
                parts.append(
                    f"The active leaf diagnosis is **{crop} — {disease}** (confidence: **{score_pct}%**, action level: **{sev}**)."
                )

        if info.get("agent"):
            parts.append(info["agent"])
        tw = info.get("treatment_window") or diseases.get_treatment_window(info, used_lang)
        if tw and not healthy:
            tw_label = f"उपचार की समय-सीमा ({tw['days_label']})" if used_lang == "hi" else f"Treatment window ({tw['days_label']})"
            tw_text = f"{tw['warning']} {tw.get('spread_note', '')}".strip()
            parts.append(f"**{tw_label}:** {tw_text}")
        if info.get("cause"):
            label = "संभावित कारण" if used_lang == "hi" else "Likely cause"
            parts.append(f"**{label}:** {info['cause']}")

        symptoms = info.get("symptoms") or []
        if symptoms:
            label = "मुख्य लक्षण" if used_lang == "hi" else "Key symptoms"
            parts.append(f"**{label}:**\n{_format_bullets(symptoms[:3])}")

        treatment = info.get("treatment") or []
        if treatment:
            label = "सुझाया गया अगला कदम" if used_lang == "hi" else "Recommended next step"
            parts.append(f"**{label}:** {treatment[0]}")

        if used_lang == "hi":
            parts.append("आप मुझसे इसके लक्षण, उपचार, सावधानियां, कारण या अन्य संभावनाओं के बारे में पूछ सकते हैं।")
        else:
            parts.append("Ask me anything about symptoms, treatment steps, precautions, root cause, or alternative matches.")

        return "\n\n".join(parts), "diagnosis_summary"

    matched_intent_list: List[str] = []

    if "severity" in specific_intents:
        matched_intent_list.append("severity")
        tw = info.get("treatment_window") or diseases.get_treatment_window(info, used_lang)
        if used_lang == "hi":
            parts.append(f"**गंभीरता और कार्रवाई स्तर ({crop} — {disease}):** {sev} (विश्वसनीयता {score_pct}%).")
            if tw:
                parts.append(f"**उपचार की समय-सीमा ({tw['days_label']}):** {tw['warning']} {tw.get('spread_note', '')}".strip())
            if info.get("agent"):
                parts.append(info["agent"])
        else:
            parts.append(f"**Severity & urgency ({crop} — {disease}):** {sev} ({score_pct}% confidence).")
            if tw:
                parts.append(f"**Treat within {tw['days_label']}:** {tw['warning']} {tw.get('spread_note', '')}".strip())
            if info.get("agent"):
                parts.append(info["agent"])

    if "cause" in specific_intents:
        matched_intent_list.append("cause")
        cause_text = info.get("cause") or info.get("agent") or ""
        if cause_text:
            label = f"संभावित कारण ({disease})" if used_lang == "hi" else f"Likely cause ({disease})"
            parts.append(f"**{label}:**\n{cause_text}")

    if "symptoms" in specific_intents:
        matched_intent_list.append("symptoms")
        symptoms = info.get("symptoms") or []
        if symptoms:
            label = f"मुख्य लक्षण ({crop} — {disease})" if used_lang == "hi" else f"Symptoms to check ({crop} — {disease})"
            parts.append(f"**{label}:**\n{_format_bullets(symptoms)}")

    if "precautions" in specific_intents:
        matched_intent_list.append("precautions")
        precautions = info.get("precautions") or []
        if precautions:
            label = f"रोकथाम और सावधानियां ({crop})" if used_lang == "hi" else f"Precautions ({crop})"
            parts.append(f"**{label}:**\n{_format_bullets(precautions)}")

    if "treatment" in specific_intents:
        matched_intent_list.append("treatment")
        tw = info.get("treatment_window") or diseases.get_treatment_window(info, used_lang)
        if tw and not healthy:
            tw_label = f"उपचार की समय-सीमा ({tw['days_label']})" if used_lang == "hi" else f"Treat within {tw['days_label']}"
            parts.append(f"**{tw_label}:** {tw['warning']}".strip())
        treatment = info.get("treatment") or []
        if treatment:
            label = f"उपचार योजना ({disease})" if used_lang == "hi" else f"Treatment plan ({disease})"
            parts.append(f"**{label}:**\n{_format_bullets(treatment)}")
        if low_conf and not is_fresh_upload and not healthy:
            if used_lang == "hi":
                parts.append("सुझाव: इस स्कैन की विश्वसनीयता कम थी, इसलिए किसी दवा के छिड़काव से पहले स्पष्ट फोटो या कृषि विशेषज्ञ से पुष्टि जरूर करें।")
            else:
                parts.append("Reminder: This scan had low confidence, so confirm with a clearer daylight photo or local agronomist before spraying.")

    if "alternatives" in specific_intents:
        matched_intent_list.append("alternatives")
        ranked = ctx.get("ranked") or []
        lines: List[str] = []
        for idx, cand in enumerate(ranked, start=1):
            c_info = cand["info"]
            c_pct = round(float(cand["score"]) * 100, 1)
            lines.append(f"{idx}. {c_info.get('crop')} — {c_info.get('disease')} ({c_pct}% • {cand['severity_label']})")
        label = "शीर्ष मॉडल अनुमान" if used_lang == "hi" else "Top model predictions"
        parts.append(f"**{label}:**\n" + "\n".join(lines))

    return "\n\n".join(parts), "+".join(matched_intent_list)


def generate_diagnosis_reply(
    diagnosis: Dict[str, Any],
    message: str = "",
    lang: str = "en",
) -> Dict[str, Any]:
    used_lang = diseases.normalize_lang(lang)
    ctx = _normalize_scan_context(diagnosis, used_lang)
    if not ctx:
        raise ValueError("Invalid diagnosis payload")

    intents = _detect_intents(message) if message.strip() else set()
    reply, intent = _build_scan_reply(ctx, intents, used_lang, is_fresh_upload=True)
    healthy = bool(ctx["top"]["info"].get("healthy"))
    return {
        "reply": reply,
        "intent": intent,
        "suggested_questions": _suggested_questions(True, healthy, used_lang),
    }


def generate_chat_reply(
    message: str,
    lang: str = "en",
    scan_context: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    used_lang = diseases.normalize_lang(lang)
    cleaned = message.strip()
    intents = _detect_intents(cleaned)
    ctx = _normalize_scan_context(scan_context, used_lang)

    if "crops" in intents:
        if used_lang == "hi":
            reply = (
                "CropGuard **14 फसलों की 38 स्थितियों** की पहचान कर सकता है:\n"
                + ", ".join(_SUPPORTED_CROPS_HI)
                + "\n\nकिसी भी पत्ते की जांच के लिए नीचे **फोटो अपलोड या कैमरा** बटन से तस्वीर भेजें।"
            )
        else:
            reply = (
                "CropGuard supports **38 PlantVillage classes across 14 crops**:\n"
                + ", ".join(_SUPPORTED_CROPS_EN)
                + "\n\nAttach a leaf photo below or ask about any of these crops to get started."
            )
        return {
            "lang": used_lang,
            "reply": reply,
            "intent": "supported_crops",
            "matched_guides": [],
            "suggested_questions": _suggested_questions(
                bool(ctx), bool(ctx["top"]["info"].get("healthy")) if ctx else False, used_lang
            ),
        }

    if "photo_tips" in intents and not ctx:
        if used_lang == "hi":
            reply = (
                "**बेहतर पत्ते की फोटो लेने के सुझाव:**\n"
                "• फ्रेम में केवल एक प्रभावित पत्ता रखें जिस पर धब्बे, मुड़ाव या फफूंदी साफ दिखे।\n"
                "• दिन की प्राकृतिक समान रोशनी का उपयोग करें और तेज़ छाया से बचें।\n"
                "• मिट्टी या हाथ की भीड़ वाली पृष्ठभूमि से दूर रखें और फोकस साफ रखें।"
            )
        else:
            reply = (
                "**Tips for an accurate leaf scan:**\n"
                "• Fill the frame with one representative leaf showing spots, curl, or mold.\n"
                "• Shoot in even natural daylight and avoid harsh shadows.\n"
                "• Keep cluttered soil or background foliage out of focus."
            )
        return {
            "lang": used_lang,
            "reply": reply,
            "intent": "photo_tips",
            "matched_guides": [],
            "suggested_questions": _suggested_questions(False, False, used_lang),
        }

    # Check if the message explicitly searches for a crop/disease
    matched_guides = _search_guides(cleaned, used_lang, limit=3)

    if ctx:
        active_crop = ctx["top"]["info"].get("crop", "").lower()
        active_disease = ctx["top"]["info"].get("disease", "").lower()
        active_en = diseases.describe(ctx["top"].get("label", ""), "en")
        active_terms = {active_crop, active_disease, active_en.get("crop", "").lower(), active_en.get("disease", "").lower()}

        # Only pivot away from the active leaf scan if the user explicitly names a different crop/disease
        explicitly_other_condition = False
        if matched_guides and not (intents & {"symptoms", "treatment", "precautions", "cause", "severity", "alternatives"}):
            top_match_info = matched_guides[0]["info"]
            m_crop = top_match_info.get("crop", "").lower()
            m_disease = top_match_info.get("disease", "").lower()
            if m_crop not in active_terms and m_disease not in active_terms and matched_guides[0]["score"] >= 8:
                explicitly_other_condition = True

        if not explicitly_other_condition:
            if "greeting" in intents and not (intents - {"greeting"}):
                crop = ctx["top"]["info"].get("crop", "")
                disease = ctx["top"]["info"].get("disease", "")
                if used_lang == "hi":
                    reply = (
                        f"नमस्ते! अभी हम **{crop} — {disease}** के पत्ते पर बात कर रहे हैं। "
                        "आप इसके लक्षण, कारण, सावधानियां, उपचार या अन्य संभावित रोगों के बारे में पूछ सकते हैं, या नया पत्ता अपलोड कर सकते हैं।"
                    )
                else:
                    reply = (
                        f"Hi! We currently have **{crop} — {disease}** loaded in this chat. "
                        "Ask me about its symptoms, cause, precautions, treatment plan, or alternative matches — or attach a new leaf photo anytime."
                    )
                return {
                    "lang": used_lang,
                    "reply": reply,
                    "intent": "greeting_with_context",
                    "matched_guides": [],
                    "suggested_questions": _suggested_questions(
                        True, bool(ctx["top"]["info"].get("healthy")), used_lang
                    ),
                }

            reply, intent = _build_scan_reply(ctx, intents, used_lang, is_fresh_upload=False)
            return {
                "lang": used_lang,
                "reply": reply,
                "intent": intent,
                "matched_guides": [],
                "suggested_questions": _suggested_questions(
                    True, bool(ctx["top"]["info"].get("healthy")), used_lang
                ),
            }

    # No active leaf scan (or user asked about a specific crop/disease)
    if matched_guides:
        top_match = matched_guides[0]
        info = top_match["info"]
        sev = top_match["severity_label"]
        crop = info.get("crop", "")
        disease = info.get("disease", "")

        sections: List[str] = []
        if used_lang == "hi":
            sections.append(f"आपके विवरण के आधार पर सबसे करीबी मिलान **{crop} — {disease}** (स्तर: **{sev}**) है।")
        else:
            sections.append(f"Based on your description, the closest PlantVillage match is **{crop} — {disease}** (action level: **{sev}**).")

        if info.get("agent"):
            sections.append(info["agent"])

        if "cause" in intents and info.get("cause"):
            lbl = "कारण" if used_lang == "hi" else "Likely cause"
            sections.append(f"**{lbl}:** {info['cause']}")

        if ("symptoms" in intents or not (intents & {"treatment", "precautions", "cause"})) and info.get("symptoms"):
            lbl = "मुख्य लक्षण" if used_lang == "hi" else "Key symptoms"
            sections.append(f"**{lbl}:**\n{_format_bullets(info['symptoms'][:3])}")

        if "precautions" in intents and info.get("precautions"):
            lbl = "सावधानियां" if used_lang == "hi" else "Precautions"
            sections.append(f"**{lbl}:**\n{_format_bullets(info['precautions'])}")

        if ("treatment" in intents or not (intents & {"symptoms", "precautions", "cause"})) and info.get("treatment"):
            lbl = "उपचार सुझाव" if used_lang == "hi" else "Treatment guidance"
            sections.append(f"**{lbl}:**\n{_format_bullets(info['treatment'][:2])}")

        if len(matched_guides) > 1:
            others = ", ".join(
                f"{g['info'].get('crop')} — {g['info'].get('disease')}" for g in matched_guides[1:]
            )
            lbl = "अन्य संभावित मिलान" if used_lang == "hi" else "Other possible matches"
            sections.append(f"**{lbl}:** {others}")

        if used_lang == "hi":
            sections.append("सटीक CNN पहचान के लिए कृपया इस पत्ते की एक स्पष्ट फोटो चैट में अपलोड करें।")
        else:
            sections.append("For visual CNN confirmation, attach a clear photo of the leaf directly in this chat.")

        return {
            "lang": used_lang,
            "reply": "\n\n".join(sections),
            "intent": "knowledge_match",
            "matched_guides": matched_guides,
            "suggested_questions": _suggested_questions(False, False, used_lang),
        }

    if "greeting" in intents:
        if used_lang == "hi":
            reply = (
                "नमस्ते! मैं **CropGuard पत्ता सहायक** हूँ।\n\n"
                "• तुरंत रोग पहचान और परिणाम पाने के लिए नीचे **फोटो चुनें / कैमरा** से पत्ते की तस्वीर भेजें।\n"
                "• या अपनी फसल और पत्ते के लक्षण लिखें (जैसे: *\"टमाटर के पत्ते पर काले धब्बे हैं\"*)।"
            )
        else:
            reply = (
                "Hello! I'm the **CropGuard Leaf Assistant**.\n\n"
                "• Attach or capture a leaf photo below to run an instant CNN diagnosis and see the full result here.\n"
                "• Or describe your crop and leaf symptoms (for example: *\"My tomato leaf has yellow curling leaves\"*)."
            )
        return {
            "lang": used_lang,
            "reply": reply,
            "intent": "greeting",
            "matched_guides": [],
            "suggested_questions": _suggested_questions(False, False, used_lang),
        }

    if used_lang == "hi":
        reply = (
            "सटीक परिणाम देने के लिए कृपया **पत्ते की एक स्पष्ट फोटो** चैट में अपलोड करें, "
            "या फसल का नाम और लक्षण बताएं (जैसे: टमाटर, आलू, सेब, अंगूर और धब्बे/फफूंदी/मुड़ाव)।"
        )
    else:
        reply = (
            "To give you an accurate result, please **attach a clear leaf photo** using the upload or camera button below, "
            "or tell me the crop name and visible symptoms (spots, mold, curling, or yellowing)."
        )
    return {
        "lang": used_lang,
        "reply": reply,
        "intent": "prompt_for_leaf",
        "matched_guides": [],
        "suggested_questions": _suggested_questions(False, False, used_lang),
    }
