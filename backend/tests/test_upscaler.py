"""Automated tests for AI Image & Video Upscaler."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

from app.services.image_upscaler import compute_target_dimensions, inspect_image, process_image_upscale
from app.services.video_upscaler import RESOLUTION_MAP


def test_compute_target_dimensions_preserves_aspect():
    assert compute_target_dimensions(100, 50, "2x") == (200, 100)
    assert compute_target_dimensions(100, 50, "4x") == (400, 200)
    assert compute_target_dimensions(100, 50, "custom", custom_w=300, custom_h=None, preserve_aspect=True) == (300, 150)


def test_image_upscale_2x_and_compression(tmp_path: Path):
    src = tmp_path / "sample.png"
    out = tmp_path / "sample_out.webp"
    Image.new("RGBA", (64, 48), (120, 180, 240, 200)).save(src, format="PNG")

    meta, warnings = process_image_upscale(
        src,
        out,
        scale_mode="2x",
        output_format="webp",
        compression_quality=80,
        enhancement_strength=0.5,
        noise_reduction=0.2,
        sharpening=0.3,
    )
    assert out.exists()
    assert meta.width == 128
    assert meta.height == 96
    assert meta.format == "webp"
    assert meta.size_bytes > 0
    assert isinstance(warnings, list)


def test_image_upscale_custom_dimensions(tmp_path: Path):
    src = tmp_path / "sample.jpg"
    out = tmp_path / "sample_out.png"
    Image.new("RGB", (80, 40), (30, 60, 90)).save(src, format="JPEG")

    meta, _ = process_image_upscale(
        src,
        out,
        scale_mode="custom",
        custom_width=240,
        preserve_aspect=True,
        output_format="png",
    )
    assert meta.width == 240
    assert meta.height == 120
    assert inspect_image(out).format == "png"


def test_video_resolution_map_contains_presets():
    assert RESOLUTION_MAP["720p"] == (1280, 720)
    assert RESOLUTION_MAP["1080p"] == (1920, 1080)
    assert RESOLUTION_MAP["1440p"] == (2560, 1440)
    assert RESOLUTION_MAP["4k"] == (3840, 2160)
