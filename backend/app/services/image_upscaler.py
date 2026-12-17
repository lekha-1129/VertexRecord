"""AI Image Upscaling & Smart Compression service."""
from __future__ import annotations

import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from PIL import Image, ImageEnhance, ImageFilter, features

from ..config import settings

logger = logging.getLogger(__name__)

SUPPORTED_IMAGE_FORMATS = {"png", "jpeg", "jpg", "webp", "avif"}


@dataclass
class ImageMetadata:
    width: int
    height: int
    format: str
    has_alpha: bool
    size_bytes: int


def is_avif_supported() -> bool:
    try:
        return bool(features.check("avif"))
    except Exception:
        return False


def is_realesrgan_available() -> bool:
    return shutil.which(settings.REALESRGAN_BIN) is not None


def inspect_image(path: Path) -> ImageMetadata:
    size_bytes = path.stat().st_size
    with Image.open(path) as img:
        img.verify()
    with Image.open(path) as img:
        fmt = (img.format or path.suffix.lstrip(".")).lower()
        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
        return ImageMetadata(
            width=img.width,
            height=img.height,
            format=fmt,
            has_alpha=has_alpha,
            size_bytes=size_bytes,
        )


def compute_target_dimensions(
    src_w: int,
    src_h: int,
    scale_mode: str,
    custom_w: int | None = None,
    custom_h: int | None = None,
    preserve_aspect: bool = True,
) -> tuple[int, int]:
    if scale_mode == "2x":
        return src_w * 2, src_h * 2
    if scale_mode == "4x":
        return src_w * 4, src_h * 4
    if scale_mode == "custom":
        if not custom_w and not custom_h:
            return src_w * 2, src_h * 2
        if preserve_aspect:
            if custom_w and not custom_h:
                ratio = custom_w / src_w
                return max(1, custom_w), max(1, round(src_h * ratio))
            if custom_h and not custom_w:
                ratio = custom_h / src_h
                return max(1, round(src_w * ratio)), max(1, custom_h)
            # Both provided: fit inside box while preserving aspect ratio
            ratio = min(custom_w / src_w, custom_h / src_h)
            return max(1, round(src_w * ratio)), max(1, round(src_h * ratio))
        return max(1, custom_w or src_w), max(1, custom_h or src_h)
    return src_w * 2, src_h * 2


def process_image_upscale(
    input_path: Path,
    output_path: Path,
    *,
    scale_mode: str = "2x",
    custom_width: int | None = None,
    custom_height: int | None = None,
    preserve_aspect: bool = True,
    output_format: str = "webp",
    enhancement_strength: float = 0.5,
    noise_reduction: float = 0.25,
    sharpening: float = 0.35,
    face_enhancement: bool = False,
    compression_quality: int = 82,
    progress_cb: Callable[[str, int, str], None] | None = None,
) -> tuple[ImageMetadata, list[str]]:
    """Run two-stage image enhancement/upscaling and smart compression."""
    warnings: list[str] = []
    meta = inspect_image(input_path)
    target_w, target_h = compute_target_dimensions(
        meta.width, meta.height, scale_mode, custom_width, custom_height, preserve_aspect
    )

    fmt = output_format.lower().strip()
    if fmt == "jpg":
        fmt = "jpeg"
    if fmt == "avif" and not is_avif_supported():
        warnings.append("AVIF encoding is not supported in this environment; fell back to WebP.")
        fmt = "webp"
    if fmt not in ("png", "jpeg", "webp", "avif"):
        fmt = "webp"

    if face_enhancement:
        warnings.append("Face enhancement enabled: AI may generate inaccurate facial details.")

    # Stage 1: Enhancing & Upscaling
    if progress_cb:
        progress_cb("upscaling", 35, "Upscaling and enhancing image details...")

    upscaled_tmp = output_path.with_name(f"_upscaled_{output_path.stem}.png")
    used_realesrgan = False

    if is_realesrgan_available():
        scale_factor = "4" if (target_w / max(1, meta.width)) > 2.5 else "2"
        cmd = [
            settings.REALESRGAN_BIN,
            "-i",
            str(input_path),
            "-o",
            str(upscaled_tmp),
            "-s",
            scale_factor,
            "-n",
            "realesrgan-x4plus",
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=settings.UPSCALER_JOB_TIMEOUT_SEC)
            if proc.returncode == 0 and upscaled_tmp.exists():
                used_realesrgan = True
            else:
                logger.warning("Real-ESRGAN failed (%s), using CPU fallback.", proc.stderr[:200])
        except Exception as exc:
            logger.warning("Real-ESRGAN error (%s), using CPU fallback.", exc)

    if not used_realesrgan:
        if not is_realesrgan_available():
            warnings.append("Real-ESRGAN binary not installed; used CPU Lanczos + enhancement fallback.")
        with Image.open(input_path) as img:
            # Preserve alpha if present
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA" if meta.has_alpha else "RGB")
            resized = img.resize((target_w, target_h), Image.Resampling.LANCZOS)
            resized.save(upscaled_tmp, format="PNG")

    # Apply enhancement, noise reduction, and sharpening
    if progress_cb:
        progress_cb("enhancing", 65, "Applying detail enhancement and noise reduction...")

    with Image.open(upscaled_tmp) as img:
        if img.size != (target_w, target_h):
            img = img.resize((target_w, target_h), Image.Resampling.LANCZOS)

        if noise_reduction > 0:
            # Gentle smoothing before sharpening to avoid amplifying compression noise
            smoothed = img.filter(ImageFilter.SMOOTH)
            img = Image.blend(img, smoothed, alpha=min(0.35, noise_reduction * 0.35))

        if sharpening > 0 or enhancement_strength > 0:
            # UnsharpMask preserves edges without haloing flat areas
            percent = int(45 + sharpening * 110 + enhancement_strength * 55)
            img = img.filter(ImageFilter.UnsharpMask(radius=1.4, percent=percent, threshold=3))
            contrast_factor = 1.0 + (enhancement_strength * 0.06)
            img = ImageEnhance.Contrast(img).enhance(contrast_factor)

        # Stage 2: Smart Compression
        if progress_cb:
            progress_cb("compressing", 85, f"Compressing output as {fmt.upper()}...")

        save_kwargs: dict = {}
        if fmt == "jpeg":
            if img.mode in ("RGBA", "LA", "P"):
                img = img.convert("RGB")
                if meta.has_alpha:
                    warnings.append("JPEG does not support transparency; alpha channel was flattened.")
            save_kwargs = {"quality": max(10, min(98, compression_quality)), "optimize": True}
        elif fmt == "png":
            save_kwargs = {"optimize": True, "compress_level": 9}
        elif fmt == "webp":
            save_kwargs = {
                "quality": max(10, min(98, compression_quality)),
                "method": 4,
            }
        elif fmt == "avif":
            save_kwargs = {"quality": max(10, min(98, compression_quality))}

        # Strip unnecessary metadata by saving clean image without exif
        img.save(output_path, format=fmt.upper(), **save_kwargs)

    if upscaled_tmp.exists():
        upscaled_tmp.unlink(missing_ok=True)

    # Quality validation
    out_meta = inspect_image(output_path)
    if out_meta.size_bytes <= 0:
        raise RuntimeError("Output image is empty after compression.")

    return out_meta, warnings
