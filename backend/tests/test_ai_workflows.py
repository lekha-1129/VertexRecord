import base64
import io
import json
import sys
import unittest
import urllib.error
import wave
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import settings
from app.routes import ai


class _FakeHttpResponse:
    def __init__(self, payload: dict):
        self._raw = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def _http_error(code: int, message: str, url: str = "https://example.invalid?key=SECRET") -> urllib.error.HTTPError:
    body = json.dumps({"error": {"code": code, "message": message}}).encode("utf-8")
    return urllib.error.HTTPError(url, code, message, hdrs={}, fp=io.BytesIO(body))


def _model_from_req(req) -> str:
    # URL shape: https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent?key=...
    part = req.full_url.split("/models/", 1)[1]
    return part.split(":generateContent", 1)[0]


class AiWorkflowAuditTests(unittest.TestCase):
    def setUp(self):
        self._orig_key = settings.GEMINI_API_KEY
        self._orig_model = settings.GEMINI_MODEL
        self._orig_tts = settings.GEMINI_TTS_MODEL
        settings.GEMINI_API_KEY = "test-secret-key-do-not-leak"
        settings.GEMINI_MODEL = "gemini-3.5-flash-lite"
        settings.GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts"
        ai._gemini_tts_blocked_until = 0.0

    def tearDown(self):
        settings.GEMINI_API_KEY = self._orig_key
        settings.GEMINI_MODEL = self._orig_model
        settings.GEMINI_TTS_MODEL = self._orig_tts
        ai._gemini_tts_blocked_until = 0.0

    def _analyze_req(self) -> ai.AnalyzeRequest:
        return ai.AnalyzeRequest(
            duration=40.0,
            title="Analytics Walkthrough",
            tone="concise demo",
            frames=[ai.FrameSample(time=0.0, dataUrl="data:image/jpeg;base64,AAAA")],
        )

    def _chat_req(self) -> ai.ChatRequest:
        return ai.ChatRequest(
            duration=40.0,
            title="Analytics Walkthrough",
            beats=[
                ai.ScriptBeat(
                    id="beat-1",
                    startTime=0.0,
                    endTime=10.0,
                    narration="Open the dashboard.",
                    caption="Dashboard",
                )
            ],
            messages=[ai.ChatMessage(role="user", content="Make it punchier")],
            userPrompt="Make it punchier",
        )

    def test_analyze_primary_success(self):
        called = []

        def fake_urlopen(req, timeout=90):
            called.append(_model_from_req(req))
            return _FakeHttpResponse(
                {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": json.dumps(
                                            {
                                                "summary": "Walkthrough of the analytics dashboard.",
                                                "beats": [
                                                    {
                                                        "id": "beat-1",
                                                        "startTime": 0,
                                                        "endTime": 15,
                                                        "narration": "Review monthly revenue metrics.",
                                                        "caption": "Revenue Metrics",
                                                    },
                                                    {
                                                        "id": "beat-2",
                                                        "startTime": 15,
                                                        "endTime": 40,
                                                        "narration": "Export the CSV report.",
                                                        "caption": "Export CSV",
                                                    },
                                                ],
                                            }
                                        )
                                    }
                                ]
                            }
                        }
                    ]
                }
            )

        with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_urlopen), patch("app.routes.ai.time.sleep"):
            res = ai.analyze_video(self._analyze_req())

        self.assertEqual(called, ["gemini-3.5-flash-lite"])
        self.assertEqual(res["summary"], "Walkthrough of the analytics dashboard.")
        self.assertEqual(len(res["beats"]), 2)
        self.assertEqual(res["beats"][1]["startTime"], 15.0)

    def test_analyze_fallbacks_on_429_503_and_timeout(self):
        for err_kind in ("429", "503", "timeout"):
            with self.subTest(err_kind=err_kind):
                called = []

                def fake_urlopen(req, timeout=90):
                    m = _model_from_req(req)
                    called.append(m)
                    if m == "gemini-3.5-flash-lite":
                        if err_kind == "429":
                            raise _http_error(429, "Quota exceeded, please retry in 1s")
                        if err_kind == "503":
                            raise _http_error(503, "This model is currently experiencing high demand.")
                        raise TimeoutError("timed out")
                    return _FakeHttpResponse(
                        {
                            "candidates": [
                                {
                                    "content": {
                                        "parts": [
                                            {
                                                "text": json.dumps(
                                                    {
                                                        "summary": "Fallback dashboard summary.",
                                                        "beats": [
                                                            {
                                                                "id": "beat-1",
                                                                "startTime": 0,
                                                                "endTime": 20,
                                                                "narration": "Check active users.",
                                                                "caption": "Users",
                                                            }
                                                        ],
                                                    }
                                                )
                                            }
                                        ]
                                    }
                                }
                            ]
                        }
                    )

                with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_urlopen), patch("app.routes.ai.time.sleep"):
                    res = ai.analyze_video(self._analyze_req())

                # Primary retried once (retries=1 for non-last model), then fell back to gemini-3.1-flash-lite
                self.assertEqual(called, ["gemini-3.5-flash-lite", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"])
                self.assertEqual(res["summary"], "Fallback dashboard summary.")
                self.assertEqual(res["beats"][0]["narration"], "Check active users.")

    def test_analyze_rejects_empty_beats_instead_of_silently_fabricating(self):
        called = []

        def fake_urlopen(req, timeout=90):
            called.append(_model_from_req(req))
            return _FakeHttpResponse(
                {"candidates": [{"content": {"parts": [{"text": json.dumps({"summary": "", "beats": []})}]}}]}
            )

        with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_urlopen), patch("app.routes.ai.time.sleep"):
            with self.assertRaises(HTTPException) as ctx:
                ai.analyze_video(self._analyze_req())

        self.assertEqual(ctx.exception.status_code, 502)
        self.assertIn("gemini-3.1-flash-lite", called)
        self.assertIn("gemini-flash-lite-latest", called)

    def test_chat_fallbacks_on_429_503_timeout_and_rejects_empty(self):
        for err_kind in ("429", "503", "timeout"):
            with self.subTest(err_kind=err_kind):
                called = []

                def fake_urlopen(req, timeout=90):
                    m = _model_from_req(req)
                    called.append(m)
                    if m == "gemini-3.5-flash-lite":
                        if err_kind == "429":
                            raise _http_error(429, "Per day limit exceeded")
                        if err_kind == "503":
                            raise _http_error(503, "High demand")
                        raise TimeoutError("read timed out")
                    return _FakeHttpResponse(
                        {
                            "candidates": [
                                {
                                    "content": {
                                        "parts": [
                                            {
                                                "text": json.dumps(
                                                    {
                                                        "reply": "Punchier intro ready.",
                                                        "beats": [
                                                            {
                                                                "id": "beat-1",
                                                                "startTime": 0,
                                                                "endTime": 10,
                                                                "narration": "Jump right into your dashboard!",
                                                                "caption": "Dashboard",
                                                            }
                                                        ],
                                                    }
                                                )
                                            }
                                        ]
                                    }
                                }
                            ]
                        }
                    )

                with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_urlopen), patch("app.routes.ai.time.sleep"):
                    res = ai.refine_script_chat(self._chat_req())

                self.assertIn("gemini-3.1-flash-lite", called)
                self.assertEqual(res["reply"], "Punchier intro ready.")
                self.assertEqual(res["beats"][0]["narration"], "Jump right into your dashboard!")

        # Empty beats from all models must raise 502 rather than echoing unchanged beats
        def fake_empty(req, timeout=90):
            return _FakeHttpResponse(
                {"candidates": [{"content": {"parts": [{"text": json.dumps({"reply": "ok", "beats": []})}]}}]}
            )

        with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_empty), patch("app.routes.ai.time.sleep"):
            with self.assertRaises(HTTPException) as ctx:
                ai.refine_script_chat(self._chat_req())
        self.assertEqual(ctx.exception.status_code, 502)

    def test_api_key_never_leaks_in_errors(self):
        def fake_urlopen(req, timeout=90):
            raise urllib.error.URLError(f"Connection failed for {req.full_url}")

        with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_urlopen), patch("app.routes.ai.time.sleep"):
            with self.assertRaises(HTTPException) as ctx:
                ai.analyze_video(self._analyze_req())

        self.assertNotIn(settings.GEMINI_API_KEY, str(ctx.exception.detail))
        self.assertIn("[REDACTED]", str(ctx.exception.detail))

    def test_voiceover_tts_model_fallback_and_system_fallback_and_alignment(self):
        pcm_1s = b"\x01\x00" * ai.TTS_SAMPLE_RATE
        b64_pcm = base64.b64encode(pcm_1s).decode("ascii")

        # 1. Primary TTS 429/503 -> falls back to gemini-3.1-flash-tts-preview (provider="gemini")
        for err_code in (429, 503):
            with self.subTest(err_code=err_code):
                ai._gemini_tts_blocked_until = 0.0
                called = []

                def fake_tts_urlopen(req, timeout=90):
                    m = _model_from_req(req)
                    called.append(m)
                    if m == "gemini-2.5-flash-preview-tts":
                        raise _http_error(err_code, "TTS busy or quota exceeded")
                    return _FakeHttpResponse(
                        {"candidates": [{"content": {"parts": [{"inlineData": {"data": b64_pcm}}]}}]}
                    )

                vo_req = ai.VoiceoverRequest(
                    beats=[
                        ai.ScriptBeat(id="b1", startTime=0.0, endTime=10.0, narration="First beat."),
                        ai.ScriptBeat(id="b2", startTime=25.0, endTime=40.0, narration="Second beat."),
                    ],
                    voiceName="Kore",
                    paceMode="fit",
                )
                with patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_tts_urlopen), patch("app.routes.ai.time.sleep"):
                    res = ai.generate_voiceover(vo_req)

                self.assertEqual(res["provider"], "gemini")
                self.assertIn("gemini-3.1-flash-tts-preview", called)
                self.assertEqual(res["beatTimings"][0]["startTime"], 0.0)
                self.assertEqual(res["beatTimings"][1]["startTime"], 25.0)
                wav_bytes = base64.b64decode(res["audioBase64"])
                with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
                    self.assertEqual(wf.getframerate(), ai.TTS_SAMPLE_RATE)
                    self.assertEqual(wf.getnchannels(), 1)
                    self.assertEqual(wf.getsampwidth(), 2)

        # 2. All Gemini TTS models fail/timeout -> falls back to system TTS on Windows
        ai._gemini_tts_blocked_until = 0.0

        def fake_all_fail(req, timeout=90):
            raise _http_error(503, "All TTS models overloaded")

        with (
            patch("app.routes.ai.urllib.request.urlopen", side_effect=fake_all_fail),
            patch("app.routes.ai.time.sleep"),
            patch("app.routes.ai._synthesize_system_tts_pcm", return_value=pcm_1s) as mock_sys,
        ):
            res2 = ai.generate_voiceover(
                ai.VoiceoverRequest(
                    beats=[ai.ScriptBeat(id="b1", startTime=0.0, endTime=5.0, narration="Retry voice.")],
                    voiceName="Puck",
                    paceMode="fit",
                )
            )
            self.assertEqual(res2["provider"], "system")
            mock_sys.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
