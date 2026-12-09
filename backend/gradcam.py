"""Grad-CAM explainable AI visualization for the PlantVillage MobileNetV2 model."""

import base64
import logging
import os
from typing import Any, Dict, Optional

import cv2
import numpy as np
import torch

import classifier

logger = logging.getLogger("cropguard.gradcam")

DEFAULT_MODEL_ID = os.environ.get(
    "CROPGUARD_HF_MODEL_ID",
    "linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification",
)
TARGET_LAYER_NAME = "mobilenet_v2.conv_1x1"

_torch_model: Optional[Any] = None


class GradCAMUnavailableError(RuntimeError):
    """Raised when the PyTorch model weights required for Grad-CAM cannot be loaded offline."""


def reset_model() -> None:
    global _torch_model
    _torch_model = None


def _get_torch_model() -> Any:
    global _torch_model
    if _torch_model is not None:
        return _torch_model

    try:
        from transformers import AutoModelForImageClassification

        model = AutoModelForImageClassification.from_pretrained(
            DEFAULT_MODEL_ID,
            local_files_only=True,
        )
        model.eval()
        _torch_model = model
        return _torch_model
    except Exception as exc:
        logger.warning("Grad-CAM PyTorch model unavailable offline: %s", exc)
        raise GradCAMUnavailableError(
            "PyTorch model weights for Grad-CAM are not available in the local cache."
        ) from exc


def _resolve_target_layer(model: Any) -> Any:
    if hasattr(model, "mobilenet_v2") and hasattr(model.mobilenet_v2, "conv_1x1"):
        return model.mobilenet_v2.conv_1x1
    raise GradCAMUnavailableError(
        f"Expected final convolutional layer '{TARGET_LAYER_NAME}' not found on model."
    )


def _encode_png_data_url(rgb_array: np.ndarray) -> str:
    bgr = cv2.cvtColor(rgb_array, cv2.COLOR_RGB2BGR)
    ok, buf = cv2.imencode(".png", bgr)
    if not ok:
        raise RuntimeError("Failed to encode Grad-CAM PNG image.")
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def generate_gradcam(
    image_bytes: bytes,
    target_class_index: Optional[int] = None,
    target_label: Optional[str] = None,
) -> Dict[str, Any]:
    """Generate Original, Grad-CAM Heatmap, and Overlay PNG data URLs for the predicted class."""
    model = _get_torch_model()
    target_layer = _resolve_target_layer(model)

    preproc_cfg = classifier.load_preprocessor_config()
    cropped_rgb_pil, tensor_np = classifier.preprocess_image_bytes(image_bytes, preproc=preproc_cfg)
    orig_rgb = np.asarray(cropped_rgb_pil, dtype=np.uint8)

    activations: Optional[torch.Tensor] = None
    gradients: Optional[torch.Tensor] = None

    def forward_hook(_module, _inputs, output):
        nonlocal activations
        activations = output

    def backward_hook(_module, _grad_inputs, grad_outputs):
        nonlocal gradients
        gradients = grad_outputs[0]

    fwd_handle = target_layer.register_forward_hook(forward_hook)
    bwd_handle = target_layer.register_full_backward_hook(backward_hook)

    try:
        input_tensor = torch.from_numpy(tensor_np).to(dtype=torch.float32).requires_grad_(True)
        model.zero_grad(set_to_none=True)
        outputs = model(pixel_values=input_tensor)
        logits = outputs.logits

        class_idx = (
            int(target_class_index)
            if target_class_index is not None
            else int(torch.argmax(logits, dim=-1).item())
        )
        score = logits[0, class_idx]
        score.backward()

        if activations is None or gradients is None:
            raise RuntimeError("Grad-CAM hooks did not capture activations or gradients.")

        acts = activations.detach().cpu().numpy()[0]  # (C, H, W)
        grads = gradients.detach().cpu().numpy()[0]   # (C, H, W)
    finally:
        fwd_handle.remove()
        bwd_handle.remove()

    # Global average pooling across spatial dims for channel weights
    weights = np.mean(grads, axis=(1, 2))
    cam = np.zeros(acts.shape[1:], dtype=np.float32)
    for idx, w in enumerate(weights):
        cam += float(w) * acts[idx]

    cam = np.maximum(cam, 0.0)
    max_val = float(np.max(cam))
    if max_val > 1e-8:
        cam = cam / max_val
    else:
        cam = np.zeros_like(cam)

    h, w = orig_rgb.shape[:2]
    cam_resized = cv2.resize(cam, (w, h), interpolation=cv2.INTER_CUBIC)
    cam_resized = np.clip(cam_resized, 0.0, 1.0)
    heatmap_uint8 = np.uint8(255 * cam_resized)

    heatmap_bgr = cv2.applyColorMap(heatmap_uint8, cv2.COLORMAP_JET)
    heatmap_rgb = cv2.cvtColor(heatmap_bgr, cv2.COLOR_BGR2RGB)

    orig_bgr = cv2.cvtColor(orig_rgb, cv2.COLOR_RGB2BGR)
    overlay_bgr = cv2.addWeighted(orig_bgr, 0.58, heatmap_bgr, 0.42, 0)
    overlay_rgb = cv2.cvtColor(overlay_bgr, cv2.COLOR_BGR2RGB)

    return {
        "target_layer": TARGET_LAYER_NAME,
        "target_class_index": class_idx,
        "target_label": target_label,
        "original_image": _encode_png_data_url(orig_rgb),
        "heatmap_image": _encode_png_data_url(heatmap_rgb),
        "overlay_image": _encode_png_data_url(overlay_rgb),
    }
