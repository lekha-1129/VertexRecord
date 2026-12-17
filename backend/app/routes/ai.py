from array import array
import base64
from concurrent.futures import ThreadPoolExecutor
import io
import json
import logging
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import wave
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..config import settings

router = APIRouter(prefix="/api/ai", tags=["ai"])

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
TTS_SAMPLE_RATE = 24000
TEXT_FALLBACK_MODELS = [
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-flash-lite-latest",
]
TTS_FALLBACK_MODELS = [
    "gemini-3.1-flash-tts-preview",
    "gemini-3.8-flash-tts",
    "gemini-3.8-flash-lite-tts",
]


def _redact_api_key(text: str, key: str) -> str:
    cleaned = re.sub(r"([?&]key=)[^&\s\"']+", r"\1[REDACTED]", str(text or ""))
    if key:
        cleaned = cleaned.replace(key, "[REDACTED]")
    return cleaned


class FrameSample(BaseModel):
    time: float = Field(ge=0)
    dataUrl: str


class ScriptBeat(BaseModel):
    id: str
    startTime: float = Field(ge=0)
    endTime: float = Field(gt=0)
    narration: str
    caption: str = ""


class AnalyzeRequest(BaseModel):
    duration: float = Field(gt=0)
    title: str = "Screen Recording"
    tone: str = "clear, concise tutorial"
    transcriptHint: str = ""
    frames: list[FrameSample] = Field(default_factory=list)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    duration: float = Field(gt=0)
    title: str = "Screen Recording"
    beats: list[ScriptBeat] = Field(default_factory=list)
    messages: list[ChatMessage] = Field(default_factory=list)
    userPrompt: str = Field(min_length=1)


class VoiceoverRequest(BaseModel):
    beats: list[ScriptBeat] = Field(min_length=1)
    voiceName: str = "Kore"
    paceMode: Literal["fit", "extend"] = "fit"


def _require_gemini_key() -> str:
    key = (settings.GEMINI_API_KEY or "").strip()
    if not key:
        raise HTTPException(
            status_code=503,
            detail="GEMINI_API_KEY is not configured on the backend.",
        )
    return key


def _call_gemini(model: str, payload: dict, timeout: int = 90, max_retries: int = 2) -> dict:
    key = _require_gemini_key()
    url = f"{GEMINI_BASE}/{model}:generateContent?key={key}"
    body = json.dumps(payload).encode("utf-8")

    for attempt in range(max_retries + 1):
        req = urllib.request.Request(
            url,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            try:
                detail = json.loads(err_body).get("error", {}).get("message", err_body)
            except Exception:
                detail = err_body or str(exc)

            if exc.code == 429 and attempt < max_retries:
                is_daily = "per day" in detail.lower() or "perday" in detail.lower()
                if not is_daily:
                    match = re.search(r"retry in (\d+(?:\.\d+)?)s", detail, re.IGNORECASE)
                    delay = float(match.group(1)) + 0.5 if match else 5.0 * (attempt + 1)
                    if delay <= 25.0:
                        time.sleep(delay)
                        continue
            elif exc.code in (500, 502, 503, 504) and attempt < max_retries:
                time.sleep(1.5 * (attempt + 1))
                continue

            status_out = 429 if exc.code == 429 else (503 if exc.code == 503 else 502)
            raise HTTPException(
                status_code=status_out,
                detail=f"Gemini API error: {_redact_api_key(detail, key)}",
            )
        except Exception as exc:
            if attempt < max_retries:
                time.sleep(1.0)
                continue
            raise HTTPException(
                status_code=502,
                detail=f"Gemini request failed: {_redact_api_key(str(exc), key)}",
            )


def _call_gemini_with_fallback(
    models: list[str],
    payload: dict,
    timeout: int = 90,
    validate_resp=None,
):
    """Try primary Gemini model, falling back automatically on 503/429 high-demand spikes."""
    seen: list[str] = []
    for m in models:
        clean = (m or "").strip()
        if clean and clean not in seen:
            seen.append(clean)

    last_exc: HTTPException | None = None
    for idx, model_name in enumerate(seen):
        try:
            retries = 1 if idx < len(seen) - 1 else 2
            resp = _call_gemini(model_name, payload, timeout=timeout, max_retries=retries)
            return validate_resp(resp) if validate_resp is not None else resp
        except HTTPException as exc:
            last_exc = exc
            if exc.status_code in (429, 502, 503) and idx < len(seen) - 1:
                logging.getLogger(__name__).warning(
                    "Model %s unavailable (%s); trying fallback model", model_name, exc.status_code
                )
                continue
            raise
    if last_exc is not None:
        raise last_exc
    raise HTTPException(status_code=503, detail="No Gemini models configured.")


def _extract_json_text(resp: dict) -> dict:
    candidates = resp.get("candidates") or []
    if not candidates:
        raise HTTPException(status_code=502, detail="Gemini returned no candidates.")
    parts = candidates[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise HTTPException(status_code=502, detail="Gemini returned an empty response.")
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:].strip()
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=502, detail=f"Failed to parse AI JSON: {exc}")
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=502, detail="AI response JSON must be an object.")
    return parsed


def _normalize_beats(raw_beats: list, duration: float) -> list[dict]:
    out = []
    if not isinstance(raw_beats, list):
        return out
    for idx, b in enumerate(raw_beats):
        if not isinstance(b, dict):
            continue
        narration = str(b.get("narration") or "").strip()
        if not narration:
            continue
        try:
            raw_start = float(b.get("startTime", 0))
        except (TypeError, ValueError):
            raw_start = 0.0
        try:
            raw_end = float(b.get("endTime", raw_start + 3.0))
        except (TypeError, ValueError):
            raw_end = raw_start + 3.0
        start = max(0.0, min(duration - 0.2, raw_start))
        end = max(min(duration, start + 0.3), min(duration, raw_end))
        out.append(
            {
                "id": str(b.get("id") or f"beat-{idx + 1}"),
                "startTime": round(start, 2),
                "endTime": round(end, 2),
                "narration": narration,
                "caption": str(b.get("caption") or "").strip(),
            }
        )
    out.sort(key=lambda x: x["startTime"])
    return out


def _data_url_to_inline_part(frame: FrameSample) -> dict | None:
    if "," not in frame.dataUrl:
        return None
    header, b64 = frame.dataUrl.split(",", 1)
    mime = "image/jpeg"
    if "image/png" in header:
        mime = "image/png"
    elif "image/webp" in header:
        mime = "image/webp"
    return {"inlineData": {"mimeType": mime, "data": b64}}


@router.post("/analyze")
def analyze_video(req: AnalyzeRequest):
    parts = []
    target_beats = "2 to 3" if req.duration < 25 else "3 to 5"
    prompt = (
        f"You are an expert product/demo voiceover scriptwriter analyzing a {req.duration:.1f}-second screen recording.\n"
        f"Video title (reference only — rely on what is actually visible in the frames): '{req.title}'.\n"
        f"Requested tone: {req.tone}.\n\n"
        "Carefully inspect the text, UI, URLs, code, menus, charts, and visual changes across ALL sampled frames "
        "(each labeled with its exact video timestamp).\n"
        "CRITICAL RULES:\n"
        "1. Narrate the ACTUAL subject, screens, websites, apps, code, or actions shown in the video — NOT generic filler "
        "about 'this screen recording' or 'the recording controls'.\n"
        "2. If the very first or very last frame briefly shows the screen-recorder app starting/stopping while the rest of "
        "the frames show a different app, website, or task, focus your script on the main content shown on screen.\n"
        "3. Name specific visible elements (headings, tabs, buttons, pages, tools, or workflows) accurately.\n"
        f"4. Break the script into {target_beats} cohesive timestamped beats covering 0s to {req.duration:.1f}s, "
        "aligning each beat's startTime to the timestamp where that screen/step appears.\n"
        "5. Keep each beat's narration natural, spoken-style, and short enough to fit inside its [startTime, endTime] window.\n\n"
        "Return ONLY valid JSON matching:\n"
        '{"summary": "1-2 sentence overview of what is shown on screen", '
        '"beats": [{"id": "beat-1", "startTime": 0, "endTime": 4.5, '
        '"narration": "Specific spoken voiceover line about what is happening on screen", '
        '"caption": "Short on-screen topic label"}]}'
    )
    if req.transcriptHint.strip():
        prompt += f"\nCreator context hint: {req.transcriptHint.strip()}"
    parts.append({"text": prompt})

    for frame in req.frames[:16]:
        parts.append({"text": f"Frame at {frame.time:.2f}s:"})
        inline = _data_url_to_inline_part(frame)
        if inline:
            parts.append(inline)

    def _parse_and_validate_analyze(resp: dict) -> dict:
        parsed = _extract_json_text(resp)
        beats = _normalize_beats(parsed.get("beats"), req.duration)
        if not beats:
            raise HTTPException(
                status_code=502,
                detail="AI returned an empty or incomplete script. Please try again.",
            )
        summary = str(parsed.get("summary") or "").strip()
        if not summary:
            summary = beats[0]["caption"] or beats[0]["narration"]
        return {"summary": summary, "beats": beats}

    return _call_gemini_with_fallback(
        [settings.GEMINI_MODEL, *TEXT_FALLBACK_MODELS],
        {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.4},
        },
        validate_resp=_parse_and_validate_analyze,
    )


@router.post("/chat")
def refine_script_chat(req: ChatRequest):
    history_text = "\n".join(f"{m.role.upper()}: {m.content}" for m in req.messages[-8:])
    beats_json = json.dumps([b.model_dump() for b in req.beats], indent=2)
    prompt = (
        f"You are refining a voiceover script for a {req.duration:.1f}-second video titled '{req.title}'.\n"
        f"Current script beats:\n{beats_json}\n\n"
        f"Recent conversation:\n{history_text}\n\n"
        f"User instruction: {req.userPrompt}\n\n"
        "Update the script beats according to the user's request while keeping timestamps within [0, "
        f"{req.duration:.2f}] and preserving unchanged beats where appropriate.\n"
        "Return ONLY valid JSON matching:\n"
        '{"reply": "Brief explanation of changes", "beats": [{"id": "beat-1", "startTime": 0, "endTime": 4.5, "narration": "...", "caption": "..."}]}'
    )

    def _parse_and_validate_chat(resp: dict) -> dict:
        parsed = _extract_json_text(resp)
        beats = _normalize_beats(parsed.get("beats"), req.duration)
        if not beats:
            raise HTTPException(
                status_code=502,
                detail="AI returned an empty or incomplete script update.",
            )
        reply = str(parsed.get("reply") or "").strip()
        if not reply:
            raise HTTPException(
                status_code=502,
                detail="AI returned an incomplete chat reply.",
            )
        return {"reply": reply, "beats": beats}

    return _call_gemini_with_fallback(
        [settings.GEMINI_MODEL, *TEXT_FALLBACK_MODELS],
        {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.4},
        },
        validate_resp=_parse_and_validate_chat,
    )


_gemini_tts_blocked_until: float = 0.0


def _synthesize_gemini_tts_pcm(text: str, voice_name: str) -> bytes:
    payload = {
        "contents": [{"role": "user", "parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice_name or "Kore"}
                }
            },
        },
    }
    def _extract_audio_bytes(resp: dict) -> bytes:
        candidates = resp.get("candidates") or []
        for cand in candidates:
            for part in cand.get("content", {}).get("parts", []):
                inline = part.get("inlineData") or {}
                b64 = inline.get("data")
                if b64:
                    raw = base64.b64decode(b64)
                    if raw:
                        return raw
        raise HTTPException(status_code=502, detail="Gemini TTS did not return audio data.")

    return _call_gemini_with_fallback(
        [settings.GEMINI_TTS_MODEL, *TTS_FALLBACK_MODELS],
        payload,
        timeout=90,
        validate_resp=_extract_audio_bytes,
    )


def _synthesize_system_tts_pcm(text: str, voice_name: str) -> bytes:
    """Synthesize 24kHz 16-bit mono PCM via Windows SpeechSynthesizer fallback."""
    if sys.platform != "win32":
        raise HTTPException(
            status_code=503,
            detail="Gemini TTS quota exceeded and no local system TTS fallback is available on this OS.",
        )

    preferred_voice = (
        "Microsoft David Desktop"
        if (voice_name or "") in {"Puck", "Charon", "Fenrir"}
        else "Microsoft Zira Desktop"
    )
    fd, tmp_path = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "try { $s.SelectVoice($env:TTS_VOICE) } catch {}; "
        "$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo("
        "24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, "
        "[System.Speech.AudioFormat.AudioChannel]::Mono); "
        "$s.SetOutputToWaveFile($env:TTS_OUT, $fmt); "
        "$s.Speak($env:TTS_TEXT); "
        "$s.Dispose()"
    )
    env = os.environ.copy()
    env["TTS_OUT"] = tmp_path
    env["TTS_TEXT"] = text
    env["TTS_VOICE"] = preferred_voice
    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
            env=env,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            timeout=30,
        )
        with wave.open(tmp_path, "rb") as wf:
            return wf.readframes(wf.getnframes())
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Local TTS synthesis failed: {exc}")
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


def _synthesize_beats_pcm(beats: list[ScriptBeat], voice_name: str) -> tuple[list[bytes], str]:
    """Synthesize each beat individually so every beat aligns with its video startTime."""
    global _gemini_tts_blocked_until
    texts = [b.narration.strip() for b in beats]
    now = time.time()

    if now < _gemini_tts_blocked_until or not (settings.GEMINI_API_KEY or "").strip():
        return [_synthesize_system_tts_pcm(t, voice_name) for t in texts], "system"

    pcm_results: list[bytes] = []
    used_fallback = False

    def _try_gemini_or_fallback(t: str) -> bytes:
        nonlocal used_fallback
        global _gemini_tts_blocked_until
        if time.time() < _gemini_tts_blocked_until:
            used_fallback = True
            return _synthesize_system_tts_pcm(t, voice_name)
        try:
            return _synthesize_gemini_tts_pcm(t, voice_name)
        except HTTPException as exc:
            if exc.status_code in (429, 502, 503):
                detail_low = str(exc.detail).lower()
                cooldown = 1800.0 if ("per day" in detail_low or "perday" in detail_low) else 60.0
                _gemini_tts_blocked_until = time.time() + cooldown
                logging.getLogger(__name__).warning("Gemini TTS fallback (%s): %s", exc.status_code, exc.detail)
                used_fallback = True
                return _synthesize_system_tts_pcm(t, voice_name)
            raise

    # Probe first beat sequentially so a daily/minute 429 doesn't burst 3 failing calls
    first_pcm = _try_gemini_or_fallback(texts[0])
    pcm_results.append(first_pcm)

    if len(texts) > 1:
        if used_fallback or time.time() < _gemini_tts_blocked_until:
            used_fallback = True
            pcm_results.extend(_synthesize_system_tts_pcm(t, voice_name) for t in texts[1:])
        else:
            with ThreadPoolExecutor(max_workers=min(3, len(texts) - 1)) as pool:
                pcm_results.extend(list(pool.map(_try_gemini_or_fallback, texts[1:])))

    return pcm_results, ("system" if used_fallback else "gemini")


@router.post("/voiceover")
def generate_voiceover(req: VoiceoverRequest):
    non_empty = [b for b in req.beats if b.narration.strip()]
    if not non_empty:
        raise HTTPException(status_code=400, detail="No non-empty narration beats to synthesize.")

    pcm_results, provider = _synthesize_beats_pcm(non_empty, req.voiceName)

    beat_timings = []
    audio_placements = []
    cursor = 0.0
    max_end = 0.0

    for b, pcm in zip(non_empty, pcm_results):
        sample_count = len(pcm) // 2
        dur = sample_count / TTS_SAMPLE_RATE

        # Always start at the beat's video timestamp unless previous speech is still playing
        placed_start = max(b.startTime, cursor)
        placed_end = placed_start + dur
        cursor = placed_end + 0.15
        max_end = max(max_end, placed_end)

        audio_placements.append((placed_start, pcm))
        beat_timings.append(
            {
                "id": b.id,
                "startTime": round(placed_start, 2),
                "endTime": max(round(placed_start + 0.25, 2), round(placed_end, 2)),
                "actualDuration": round(dur, 2),
            }
        )

    total_samples = max(1, int(round((max_end + 0.1) * TTS_SAMPLE_RATE)))
    mix = array("h", [0]) * total_samples

    for placed_start, pcm in audio_placements:
        start_sample = max(0, int(round(placed_start * TTS_SAMPLE_RATE)))
        num_samples = len(pcm) // 2
        samples = array("h")
        samples.frombytes(pcm[: num_samples * 2])
        if sys.byteorder != "little":
            samples.byteswap()
        limit = min(num_samples, total_samples - start_sample)
        for i in range(limit):
            pos = start_sample + i
            merged = mix[pos] + samples[i]
            if merged > 32767:
                mix[pos] = 32767
            elif merged < -32768:
                mix[pos] = -32768
            else:
                mix[pos] = merged

    if sys.byteorder != "little":
        mix.byteswap()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(TTS_SAMPLE_RATE)
        wf.writeframes(mix.tobytes())

    wav_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "audioBase64": wav_b64,
        "mimeType": "audio/wav",
        "totalDuration": round(total_samples / TTS_SAMPLE_RATE, 2),
        "beatTimings": beat_timings,
        "provider": provider,
    }
