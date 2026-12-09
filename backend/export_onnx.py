"""Export the PlantVillage MobileNetV2 classifier to local ONNX + labels.json.

Run from backend/:
    .venv/bin/python3 export_onnx.py
"""

import argparse
import json
import os
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from transformers import AutoConfig, AutoImageProcessor, AutoModelForImageClassification

DEFAULT_MODEL_ID = os.environ.get(
    "CROPGUARD_HF_MODEL_ID",
    "linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification",
)
DEFAULT_OUT_DIR = Path(__file__).resolve().parent / "models" / "plantvillage"


def export_model(
    model_id: str = DEFAULT_MODEL_ID,
    out_dir: Path = DEFAULT_OUT_DIR,
    local_files_only: bool = True,
) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"Loading model '{model_id}' (local_files_only={local_files_only})...")
    try:
        config = AutoConfig.from_pretrained(model_id, local_files_only=local_files_only)
        processor = AutoImageProcessor.from_pretrained(model_id, local_files_only=local_files_only)
        model = AutoModelForImageClassification.from_pretrained(
            model_id, local_files_only=local_files_only
        )
    except OSError:
        if local_files_only:
            print("Local Hugging Face cache not complete; retrying with network download...")
            config = AutoConfig.from_pretrained(model_id, local_files_only=False)
            processor = AutoImageProcessor.from_pretrained(model_id, local_files_only=False)
            model = AutoModelForImageClassification.from_pretrained(
                model_id, local_files_only=False
            )
        else:
            raise

    model.eval()
    crop_size = getattr(processor, "crop_size", None) or {"height": 224, "width": 224}
    height = int(crop_size.get("height", 224))
    width = int(crop_size.get("width", 224))

    dummy_input = torch.randn(1, 3, height, width, dtype=torch.float32)
    onnx_path = out_dir / "model.onnx"

    print(f"Exporting ONNX graph to {onnx_path}...")
    torch.onnx.export(
        model,
        (dummy_input,),
        str(onnx_path),
        export_params=True,
        opset_version=17,
        do_constant_folding=True,
        input_names=["pixel_values"],
        output_names=["logits"],
        dynamic_axes={
            "pixel_values": {0: "batch_size"},
            "logits": {0: "batch_size"},
        },
        dynamo=False,
    )

    # Validate ONNX graph structure
    onnx_model = onnx.load(str(onnx_path))
    onnx.checker.check_model(onnx_model)

    # Verify numerical parity between PyTorch and ONNX Runtime
    with torch.no_grad():
        pt_logits = model(dummy_input).logits.detach().cpu().numpy()

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    ort_logits = session.run(None, {"pixel_values": dummy_input.numpy()})[0]
    max_diff = float(np.max(np.abs(pt_logits - ort_logits)))
    print(f"PyTorch vs ONNX max absolute logit diff: {max_diff:.6e}")
    if max_diff > 1e-3:
        raise RuntimeError(f"ONNX export parity check failed (max_diff={max_diff})")

    # Save config.json, preprocessor_config.json, and explicit labels.json
    config.save_pretrained(str(out_dir))
    processor.save_pretrained(str(out_dir))

    id2label = {str(k): v for k, v in sorted(config.id2label.items(), key=lambda x: int(x[0]))}
    labels_payload = {
        "model_id": model_id,
        "num_labels": len(id2label),
        "id2label": id2label,
        "labels": [id2label[str(i)] for i in range(len(id2label))],
    }
    labels_path = out_dir / "labels.json"
    with labels_path.open("w", encoding="utf-8") as f:
        json.dump(labels_payload, f, indent=2, ensure_ascii=False)

    print(f"Saved labels.json ({len(id2label)} classes) to {labels_path}")
    print("ONNX export complete.")
    return onnx_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Export PlantVillage MobileNetV2 to ONNX")
    parser.add_argument("--model-id", default=DEFAULT_MODEL_ID)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument(
        "--allow-download",
        action="store_true",
        help="Allow downloading from Hugging Face if not present in local cache.",
    )
    args = parser.parse_args()
    export_model(
        model_id=args.model_id,
        out_dir=args.out_dir,
        local_files_only=not args.allow_download,
    )


if __name__ == "__main__":
    main()
