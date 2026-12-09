import io
import json
import logging
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

logger = logging.getLogger("cropguard.classifier")

DEFAULT_MODEL_DIR = Path(__file__).resolve().parent / "models" / "plantvillage"

_onnx_runner: Optional[Dict[str, Any]] = None


class ModelUnavailableError(RuntimeError):
    """Raised when the local ONNX model or label metadata is missing or invalid."""


def get_model_dir() -> Path:
    custom = os.environ.get("CROPGUARD_MODEL_DIR", "").strip()
    return Path(custom) if custom else DEFAULT_MODEL_DIR


def reset_runner() -> None:
    """Clear the cached ONNX inference session (used when reloading or testing)."""
    global _onnx_runner
    _onnx_runner = None


def _find_local_onnx(model_dir: Path) -> Optional[Path]:
    for candidate in (
        model_dir / "model.onnx",
        model_dir / "onnx" / "model.onnx",
    ):
        if candidate.is_file():
            return candidate
    return None


def _load_labels(model_dir: Path) -> Dict[int, str]:
    labels_path = model_dir / "labels.json"
    if labels_path.is_file():
        with labels_path.open("r", encoding="utf-8") as f:
            payload = json.load(f)
        if isinstance(payload, dict) and isinstance(payload.get("id2label"), dict):
            return {int(k): str(v) for k, v in payload["id2label"].items()}
        if isinstance(payload, dict) and isinstance(payload.get("labels"), list):
            return {idx: str(name) for idx, name in enumerate(payload["labels"])}
        if isinstance(payload, list):
            return {idx: str(name) for idx, name in enumerate(payload)}

    config_path = model_dir / "config.json"
    if config_path.is_file():
        with config_path.open("r", encoding="utf-8") as f:
            cfg = json.load(f)
        raw_id2label = cfg.get("id2label")
        if isinstance(raw_id2label, dict) and raw_id2label:
            return {int(k): str(v) for k, v in raw_id2label.items()}

    raise ModelUnavailableError(
        f"Disease labels file missing or invalid in {model_dir} (expected labels.json or config.json)."
    )


def load_preprocessor_config(model_dir: Optional[Path] = None) -> Dict[str, Any]:
    target_dir = model_dir or get_model_dir()
    preproc_path = target_dir / "preprocessor_config.json"

    shortest_edge = 256
    crop_height = 224
    crop_width = 224
    mean = [0.5, 0.5, 0.5]
    std = [0.5, 0.5, 0.5]
    rescale_factor = 1.0 / 255.0
    do_resize = True
    do_center_crop = True

    if preproc_path.is_file():
        try:
            with preproc_path.open("r", encoding="utf-8") as f:
                preproc = json.load(f)
            mean = preproc.get("image_mean", mean)
            std = preproc.get("image_std", std)
            rescale_factor = float(preproc.get("rescale_factor", rescale_factor))
            do_resize = bool(preproc.get("do_resize", True))
            do_center_crop = bool(preproc.get("do_center_crop", True))

            cfg_size = preproc.get("size", {})
            if isinstance(cfg_size, dict) and cfg_size.get("shortest_edge"):
                shortest_edge = int(cfg_size["shortest_edge"])
            elif isinstance(cfg_size, dict) and cfg_size.get("height"):
                shortest_edge = int(cfg_size["height"])

            crop_cfg = preproc.get("crop_size", {})
            if isinstance(crop_cfg, dict):
                crop_height = int(crop_cfg.get("height", crop_height))
                crop_width = int(crop_cfg.get("width", crop_width))
        except Exception as exc:
            raise ModelUnavailableError(f"Corrupted preprocessor_config.json: {exc}") from exc

    return {
        "shortest_edge": shortest_edge,
        "crop_height": crop_height,
        "crop_width": crop_width,
        "do_resize": do_resize,
        "do_center_crop": do_center_crop,
        "rescale_factor": rescale_factor,
        "mean": np.array(mean, dtype=np.float32).reshape(1, 3, 1, 1),
        "std": np.array(std, dtype=np.float32).reshape(1, 3, 1, 1),
    }


def preprocess_pil_image(
    img: Image.Image,
    preproc: Optional[Dict[str, Any]] = None,
) -> Tuple[Image.Image, np.ndarray]:
    """Apply exact MobileNetV2 preprocessing (resize shortest edge, center crop, rescale, normalize).

    Returns (cropped_rgb_pil_image, nchw_float32_tensor).
    """
    cfg = preproc or load_preprocessor_config()
    rgb = img.convert("RGB")

    if cfg["do_resize"]:
        w, h = rgb.size
        shortest = cfg["shortest_edge"]
        if w < h:
            new_w = shortest
            new_h = max(1, int(shortest * h / w))
        else:
            new_h = shortest
            new_w = max(1, int(shortest * w / h))
        rgb = rgb.resize((new_w, new_h), Image.BILINEAR)

    if cfg["do_center_crop"]:
        cw = cfg["crop_width"]
        ch = cfg["crop_height"]
        w, h = rgb.size
        if w < cw or h < ch:
            rgb = rgb.resize((max(w, cw), max(h, ch)), Image.BILINEAR)
            w, h = rgb.size
        left = (w - cw) // 2
        top = (h - ch) // 2
        rgb = rgb.crop((left, top, left + cw, top + ch))

    arr = np.asarray(rgb, dtype=np.float32) * float(cfg["rescale_factor"])
    chw = np.transpose(arr, (2, 0, 1))[None, ...]
    tensor = ((chw - cfg["mean"]) / cfg["std"]).astype(np.float32)
    return rgb, tensor


def preprocess_image_bytes(
    image_bytes: bytes,
    preproc: Optional[Dict[str, Any]] = None,
) -> Tuple[Image.Image, np.ndarray]:
    with Image.open(io.BytesIO(image_bytes)) as img:
        return preprocess_pil_image(img, preproc=preproc)


def _load_onnx_runner(model_dir: Path) -> Dict[str, Any]:
    import onnxruntime as ort

    onnx_path = _find_local_onnx(model_dir)
    if onnx_path is None:
        raise ModelUnavailableError(
            f"Local ONNX model not found at {model_dir / 'model.onnx'}. "
            "Run 'python3 export_onnx.py' to generate the offline model."
        )

    try:
        id2label = _load_labels(model_dir)
        preproc = load_preprocessor_config(model_dir)
        session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
        inputs = session.get_inputs()
        if not inputs:
            raise ModelUnavailableError("ONNX model has no input tensors.")
        input_name = inputs[0].name
    except ModelUnavailableError:
        raise
    except Exception as exc:
        logger.exception("Failed to load local ONNX model from %s", onnx_path)
        raise ModelUnavailableError(f"Failed to load ONNX model: {exc}") from exc

    return {
        "onnx_path": onnx_path,
        "session": session,
        "input_name": input_name,
        "id2label": id2label,
        "preproc": preproc,
    }


def _get_runner() -> Dict[str, Any]:
    global _onnx_runner
    if _onnx_runner is not None:
        return _onnx_runner

    model_dir = get_model_dir()
    _onnx_runner = _load_onnx_runner(model_dir)
    return _onnx_runner


def model_info() -> Dict[str, Any]:
    model_dir = get_model_dir()
    onnx_path = _find_local_onnx(model_dir)
    labels_ok = (model_dir / "labels.json").is_file() or (model_dir / "config.json").is_file()
    return {
        "source": "local_onnx",
        "offline_ready": bool(onnx_path and labels_ok),
        "model": onnx_path.name if onnx_path else "missing",
        "loaded": _onnx_runner is not None,
    }


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits)
    exps = np.exp(shifted)
    return exps / np.sum(exps)


def classify_image_bytes(image_bytes: bytes, top_k: int = 3) -> List[Dict[str, Any]]:
    """Run offline PlantVillage ONNX classification on raw image bytes and return top_k predictions."""
    runner = _get_runner()
    _, tensor = preprocess_image_bytes(image_bytes, preproc=runner["preproc"])
    try:
        outputs = runner["session"].run(None, {runner["input_name"]: tensor})
    except Exception as exc:
        logger.exception("ONNX Runtime inference error")
        raise ModelUnavailableError(f"ONNX inference failed: {exc}") from exc

    logits = np.asarray(outputs[0][0], dtype=np.float32)
    probs = _softmax(logits)
    top_indices = np.argsort(probs)[::-1][:top_k]
    return [
        {
            "index": int(idx),
            "label": runner["id2label"].get(int(idx), f"Class_{idx}"),
            "score": float(probs[int(idx)]),
        }
        for idx in top_indices
    ]
