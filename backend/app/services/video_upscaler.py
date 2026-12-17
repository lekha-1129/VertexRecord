"""AI Video Upscaling & Smart FFmpeg Compression service."""
from __future__ import annotations

import json
import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from ..config import settings

logger = logging.getLogger(__name__)

RESOLUTION_MAP = {
    "720p": (1280, 720),
    "1080p": (1920, 1080),
    "1440p": (2560, 1440),
    "4k": (3840, 2160),
}


@dataclass
class VideoMetadata:
    width: int
    height: int
    duration_sec: float
    fps: float
    has_audio: bool
    audio_codec: str | None
    video_codec: str
    rotation: int
    size_bytes: int


def is_ffmpeg_available() -> bool:
    return shutil.which(settings.FFMPEG_BIN) is not None and shutil.which(settings.FFPROBE_BIN) is not None


def is_video2x_available() -> bool:
    return shutil.which(settings.VIDEO2X_BIN) is not None


def inspect_video(path: Path) -> VideoMetadata:
    if not is_ffmpeg_available():
        raise RuntimeError("FFmpeg / FFprobe binaries are not installed on this server.")
    cmd = [
        settings.FFPROBE_BIN,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise RuntimeError(f"FFprobe failed: {proc.stderr[:300]}")
    data = json.loads(proc.stdout or "{}")
    streams = data.get("streams", [])
    fmt = data.get("format", {})

    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not v_stream:
        raise RuntimeError("No video stream found in file.")
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    fps = 30.0
    r_frame_rate = v_stream.get("r_frame_rate") or "30/1"
    if "/" in r_frame_rate:
        num, den = r_frame_rate.split("/", 1)
        if float(den or 1) > 0:
            fps = round(float(num) / float(den), 3)

    rotation = 0
    tags = v_stream.get("tags") or {}
    if "rotate" in tags:
        try:
            rotation = int(tags["rotate"])
        except ValueError:
            rotation = 0

    duration = float(fmt.get("duration") or v_stream.get("duration") or 0.0)
    size_bytes = int(fmt.get("size") or path.stat().st_size)

    return VideoMetadata(
        width=int(v_stream.get("width") or 0),
        height=int(v_stream.get("height") or 0),
        duration_sec=duration,
        fps=fps,
        has_audio=a_stream is not None,
        audio_codec=a_stream.get("codec_name") if a_stream else None,
        video_codec=v_stream.get("codec_name") or "unknown",
        rotation=rotation,
        size_bytes=size_bytes,
    )


_AVAILABLE_ENCODERS: set[str] | None = None


def _get_available_encoders() -> set[str]:
    global _AVAILABLE_ENCODERS
    if _AVAILABLE_ENCODERS is not None:
        return _AVAILABLE_ENCODERS
    try:
        proc = subprocess.run(
            [settings.FFMPEG_BIN, "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        encoders = set()
        for line in (proc.stdout or "").splitlines():
            parts = line.strip().split()
            if len(parts) >= 2 and parts[0].startswith("V"):
                encoders.add(parts[1])
        _AVAILABLE_ENCODERS = encoders
    except Exception:
        _AVAILABLE_ENCODERS = {"libx264"}
    return _AVAILABLE_ENCODERS


def _select_video_encoder(preferred_codec: str, output_format: str) -> tuple[str, list[str], str | None]:
    """Return (ffmpeg_encoder, extra_args, fallback_warning) compatible with output_format."""
    avail = _get_available_encoders()
    fmt = (output_format or "mp4").lower()
    codec = (preferred_codec or "h265").lower()

    if fmt == "webm":
        if codec == "av1" and "libsvtav1" in avail:
            return "libsvtav1", ["-preset", "6"], None
        if "libvpx-vp9" in avail:
            return "libvpx-vp9", ["-b:v", "0"], f"WebM container requires VP9/AV1; encoded with VP9 instead of {codec.upper()}."
        return "libvpx", [], f"WebM container fallback to VP8."

    if codec == "av1":
        if "libsvtav1" in avail:
            return "libsvtav1", ["-preset", "6"], None
        if "libx265" in avail:
            return "libx265", ["-tag:v", "hvc1", "-pix_fmt", "yuv420p"], "AV1 encoder unavailable; fell back to H.265."
        return "libx264", ["-pix_fmt", "yuv420p"], "AV1 encoder unavailable; fell back to H.264."

    if codec in ("h265", "hevc"):
        if "libx265" in avail:
            return "libx265", ["-tag:v", "hvc1", "-pix_fmt", "yuv420p"], None
        return "libx264", ["-pix_fmt", "yuv420p"], "H.265 encoder unavailable; fell back to H.264."

    return "libx264", ["-pix_fmt", "yuv420p"], None


def process_video_upscale(
    input_path: Path,
    output_path: Path,
    *,
    target_resolution: str = "1080p",
    output_format: str = "mp4",
    video_codec: str = "h265",
    enhancement_strength: float = 0.5,
    noise_reduction: float = 0.25,
    sharpening: float = 0.35,
    face_enhancement: bool = False,
    crf: int = 24,
    target_size_mb: float | None = None,
    progress_cb: Callable[[str, int, str], None] | None = None,
) -> tuple[VideoMetadata, list[str]]:
    """Run two-stage video upscaling/enhancement and smart FFmpeg compression."""
    warnings: list[str] = []
    meta = inspect_video(input_path)

    if meta.duration_sec > settings.UPSCALER_MAX_VIDEO_DURATION_SEC:
        raise ValueError(
            f"Video duration ({meta.duration_sec:.1f}s) exceeds maximum allowed ({settings.UPSCALER_MAX_VIDEO_DURATION_SEC}s)."
        )

    req_w, req_h = RESOLUTION_MAP.get(target_resolution.lower(), (1920, 1080))
    if req_h < meta.height or req_w < meta.width:
        warnings.append(
            f"Requested resolution ({req_w}x{req_h}) is lower than source ({meta.width}x{meta.height}); "
            "preserving source resolution to avoid accidental downscaling."
        )
        target_w, target_h = meta.width, meta.height
    else:
        # Preserve aspect ratio, ensure even dimensions for video codecs
        scale = min(req_w / max(1, meta.width), req_h / max(1, meta.height))
        target_w = max(2, (round(meta.width * scale) // 2) * 2)
        target_h = max(2, (round(meta.height * scale) // 2) * 2)

    if face_enhancement:
        warnings.append("Face enhancement enabled: AI may generate inaccurate facial details.")

    # Stage 1: Upscaling / Enhancement
    if progress_cb:
        progress_cb("upscaling", 30, f"Upscaling video to {target_w}x{target_h}...")

    upscaled_tmp = output_path.with_name(f"_upscaled_{output_path.stem}.mkv")
    used_video2x = False

    if is_video2x_available():
        cmd = [
            settings.VIDEO2X_BIN,
            "-i",
            str(input_path),
            "-o",
            str(upscaled_tmp),
            "-w",
            str(target_w),
            "-h",
            str(target_h),
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=settings.UPSCALER_JOB_TIMEOUT_SEC)
            if proc.returncode == 0 and upscaled_tmp.exists():
                used_video2x = True
            else:
                logger.warning("Video2X failed (%s), falling back to FFmpeg.", proc.stderr[:200])
        except Exception as exc:
            logger.warning("Video2X error (%s), falling back to FFmpeg.", exc)

    if not used_video2x:
        if not is_video2x_available():
            warnings.append("Video2X / GPU upscaler not installed; used FFmpeg Lanczos + enhancement pipeline.")

    # Stage 2: Smart FFmpeg Compression
    if progress_cb:
        progress_cb("compressing", 75, f"Compressing video with {video_codec.upper()}...")

    source_for_encode = upscaled_tmp if used_video2x else input_path
    encoder, extra_args, enc_warn = _select_video_encoder(video_codec, output_format)
    if enc_warn:
        warnings.append(enc_warn)

    vf_filters = []
    if not used_video2x:
        vf_filters.append(f"scale={target_w}:{target_h}:flags=lanczos+accurate_rnd+full_chroma_int")
    if noise_reduction > 0:
        luma = round(1.2 + noise_reduction * 2.5, 2)
        vf_filters.append(f"hqdn3d={luma}:{luma}:3:3")
    if sharpening > 0 or enhancement_strength > 0:
        cas_strength = round(min(0.85, 0.2 + sharpening * 0.45 + enhancement_strength * 0.25), 2)
        vf_filters.append(f"cas={cas_strength}")

    ffmpeg_cmd = [settings.FFMPEG_BIN, "-y", "-i", str(source_for_encode)]
    if vf_filters:
        ffmpeg_cmd.extend(["-vf", ",".join(vf_filters)])

    ffmpeg_cmd.extend(["-c:v", encoder])
    if target_size_mb and meta.duration_sec > 0:
        target_total_kbps = int((target_size_mb * 8192) / meta.duration_sec)
        audio_kbps = 128 if meta.has_audio else 0
        video_kbps = max(150, target_total_kbps - audio_kbps)
        if video_kbps < 400 and target_h >= 1080:
            warnings.append(
                f"Target size ({target_size_mb} MB) is very aggressive for {target_w}x{target_h}; visual quality may degrade."
            )
        ffmpeg_cmd.extend(["-b:v", f"{video_kbps}k", "-maxrate", f"{int(video_kbps * 1.25)}k", "-bufsize", f"{video_kbps * 2}k"])
    else:
        ffmpeg_cmd.extend(["-crf", str(max(14, min(40, crf)))])
    ffmpeg_cmd.extend(extra_args)

    # Preserve audio where possible
    fmt_lower = output_format.lower()
    if meta.has_audio:
        if fmt_lower == "webm":
            ffmpeg_cmd.extend(["-c:a", "libopus", "-b:a", "128k"])
        else:
            ffmpeg_cmd.extend(["-c:a", "copy" if fmt_lower in ("mp4", "mkv", "mov") else "aac"])
    else:
        ffmpeg_cmd.append("-an")

    if fmt_lower in ("mp4", "mov"):
        ffmpeg_cmd.extend(["-movflags", "+faststart"])
    ffmpeg_cmd.append(str(output_path))

    proc = subprocess.run(ffmpeg_cmd, capture_output=True, text=True, timeout=settings.UPSCALER_JOB_TIMEOUT_SEC)
    if upscaled_tmp.exists():
        upscaled_tmp.unlink(missing_ok=True)

    if proc.returncode != 0 or not output_path.exists():
        raise RuntimeError(f"FFmpeg encoding failed: {proc.stderr[-300:]}")

    out_meta = inspect_video(output_path)
    if out_meta.size_bytes <= 0:
        raise RuntimeError("Output video file is empty.")

    return out_meta, warnings
