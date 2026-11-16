"""Althius voice server: open-source speech for the app, with no key and no per-use cost.

It speaks the small OpenAI-compatible protocol the app's "self-hosted speech server" already uses:

  GET  /health
  GET  /v1/models
  GET  /v1/audio/voices
  POST /v1/audio/speech          text -> MP3   (Kokoro, Brazilian Portuguese voices)
  POST /v1/audio/transcriptions  audio -> text (Whisper, with punctuation)

Models are downloaded once, on first use, into VOICE_MODELS_DIR and checked against pinned hashes.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import os
import tempfile
import threading
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response

MODELS_DIR = Path(os.environ.get("VOICE_MODELS_DIR", "/models"))
MAX_PARALLEL = max(1, int(os.environ.get("VOICE_MAX_PARALLEL", "2")))
MAX_TEXT_CHARS = 8000
MAX_AUDIO_BYTES = 25 * 1024 * 1024
WHISPER_SIZE = os.environ.get("VOICE_WHISPER_SIZE", "small")
# "1" loads both models at start, "stt" only the dictation one, "0" each on first use.
PRELOAD = os.environ.get("VOICE_PRELOAD", "1")
# Names the brand so the transcript spells it the way the product does.
WHISPER_PROMPT = "Althius, Orbe."

KOKORO_RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
KOKORO_FILES = {
    "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}

# The three Brazilian Portuguese voices the product offers; Kokoro's language code for them is "pt-br".
VOICES = {
    "pf_dora": "Dora",
    "pm_alex": "Alex",
    "pm_santa": "Santa",
}
LANGUAGE = "pt-br"


class SpeechEngine(Protocol):
    def speak(self, text: str, voice: str) -> tuple[object, int]:
        """Mono float samples in [-1, 1] and their sample rate."""


class TranscribeEngine(Protocol):
    def transcribe(self, audio: bytes, language: str | None) -> str: ...


def _download_verified(name: str, sha256: str) -> Path:
    target = MODELS_DIR / name
    if target.exists() and _sha256(target) == sha256:
        return target
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=MODELS_DIR, delete=False) as partial:
        partial_path = Path(partial.name)
        with urllib.request.urlopen(f"{KOKORO_RELEASE}/{name}", timeout=60) as response:  # noqa: S310
            while chunk := response.read(1 << 20):
                partial.write(chunk)
    if _sha256(partial_path) != sha256:
        partial_path.unlink(missing_ok=True)
        raise RuntimeError(f"{name} did not match its pinned hash")
    partial_path.replace(target)
    return target


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


class KokoroEngine:
    """Kokoro-82M through onnxruntime, loaded the first time something is spoken."""

    def __init__(self) -> None:
        self._kokoro = None
        self._lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._kokoro is None:
                from kokoro_onnx import Kokoro

                model = _download_verified("kokoro-v1.0.int8.onnx", KOKORO_FILES["kokoro-v1.0.int8.onnx"])
                voices = _download_verified("voices-v1.0.bin", KOKORO_FILES["voices-v1.0.bin"])
                self._kokoro = Kokoro(str(model), str(voices))
            return self._kokoro

    def speak(self, text: str, voice: str):
        samples, rate = self._load().create(text, voice=voice, speed=1.0, lang=LANGUAGE)
        return samples, rate


class WhisperEngine:
    """Whisper through CTranslate2 (int8 on CPU), loaded the first time something is transcribed."""

    def __init__(self) -> None:
        self._model = None
        self._lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel

                self._model = WhisperModel(
                    WHISPER_SIZE,
                    device="cpu",
                    compute_type="int8",
                    download_root=str(MODELS_DIR / "whisper"),
                )
            return self._model

    def transcribe(self, audio: bytes, language: str | None) -> str:
        segments, _ = self._load().transcribe(
            io.BytesIO(audio),
            language=language,
            initial_prompt=WHISPER_PROMPT,
            vad_filter=True,
            beam_size=3,
        )
        return " ".join(segment.text.strip() for segment in segments).strip()


def to_mp3(samples, rate: int) -> bytes:
    import lameenc
    import numpy as np

    pcm = (np.clip(np.asarray(samples, dtype="float32"), -1.0, 1.0) * 32767).astype("<i2")
    encoder = lameenc.Encoder()
    encoder.set_bit_rate(64)
    encoder.set_in_sample_rate(rate)
    encoder.set_channels(1)
    encoder.set_quality(5)
    return bytes(encoder.encode(pcm.tobytes()) + encoder.flush())


@dataclass
class Engines:
    speech: SpeechEngine
    transcription: TranscribeEngine


def _warm_up(engines: Engines, speech: bool = True) -> None:
    """Downloads and loads the models in the background, so the first person to speak or dictate does not wait.

    With `speech` off, only the dictation model loads: a server that only transcribes never pays for the voice."""
    try:
        if speech:
            engines.speech._load()  # type: ignore[attr-defined]
        engines.transcription._load()  # type: ignore[attr-defined]
    except Exception as error:  # noqa: BLE001 - the first real request reports the failure
        print(f"voice warm-up failed: {error}", flush=True)


def create_app(
    engines: Engines | None = None, max_parallel: int = MAX_PARALLEL, preload: bool = False
) -> FastAPI:
    if engines is None:
        engines = Engines(KokoroEngine(), WhisperEngine())
        if preload:
            threading.Thread(target=_warm_up, args=(engines, PRELOAD != "stt"), daemon=True).start()
    # The one resource that needs a limit: inference runs on the machine's processor, so only a few at once.
    slots = asyncio.Semaphore(max_parallel)
    app = FastAPI(title="Althius voice", docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/health")
    def health():
        return {"ok": True}

    @app.get("/v1/models")
    def models():
        return {
            "data": [
                {"id": "kokoro", "object": "model"},
                {"id": f"whisper-{WHISPER_SIZE}", "object": "model"},
            ]
        }

    @app.get("/v1/audio/voices")
    def voices(model: str | None = None):
        return {"voices": [{"id": key, "name": name} for key, name in VOICES.items()]}

    @app.post("/v1/audio/speech")
    async def speech(body: dict):
        text = body.get("input")
        voice = body.get("voice")
        if not isinstance(text, str) or not text.strip():
            raise HTTPException(status_code=400, detail="Enter the text to speak.")
        if len(text) > MAX_TEXT_CHARS:
            raise HTTPException(status_code=413, detail="That text is too long to speak at once.")
        if voice not in VOICES:
            raise HTTPException(status_code=400, detail=f"Unknown voice. Use one of: {', '.join(VOICES)}.")
        async with slots:
            samples, rate = await asyncio.to_thread(engines.speech.speak, text.strip(), voice)
            audio = await asyncio.to_thread(to_mp3, samples, rate)
        return Response(content=audio, media_type="audio/mpeg")

    @app.post("/v1/audio/transcriptions")
    async def transcriptions(
        file: UploadFile = File(...),
        model: str = Form(""),
        language: str | None = Form(None),
        response_format: str = Form("json"),
    ):
        data = await file.read(MAX_AUDIO_BYTES + 1)
        if not data:
            raise HTTPException(status_code=400, detail="The recording is empty.")
        if len(data) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="That recording is too long.")
        code = (language or "").split("-")[0].lower() or None
        async with slots:
            text = await asyncio.to_thread(engines.transcription.transcribe, data, code)
        return JSONResponse({"text": text})

    return app


app = create_app(preload=PRELOAD != "0")
