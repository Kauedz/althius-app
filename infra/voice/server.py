"""Althius voice server: open-source speech for the app, with no key and no per-use cost.

It speaks the small OpenAI-compatible protocol the app's "self-hosted speech server" already uses:

  GET  /health
  GET  /v1/models
  GET  /v1/audio/voices
  POST /v1/audio/speech          text -> MP3   (Supertonic 3, Kokoro and Piper, Brazilian Portuguese voices)
  POST /v1/audio/transcriptions  audio -> text (Whisper, int8 on CPU, with punctuation)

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

PIPER_RELEASE = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0"

# Copied from OpenBot (packages/contracts/src/speech-models.ts): Supertonic 3 int8 converted for sherpa-onnx, pinned to
# one revision with SHA256s. One voice style, 31 languages; spoken here in Portuguese.
SUPERTONIC_RELEASE = (
    "https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/"
    "cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4"
)
SUPERTONIC_FILES = {
    "duration_predictor.int8.onnx": "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
    "text_encoder.int8.onnx": "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
    "vector_estimator.int8.onnx": "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
    "vocoder.int8.onnx": "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152",
    "unicode_indexer.bin": "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30",
    "voice.bin": "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8",
    "tts.json": "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09",
}
SUPERTONIC_VOICE = "supertonic"
SUPERTONIC_LANGUAGE = "pt"
SUPERTONIC_DENOISING_STEPS = 8


@dataclass(frozen=True)
class PiperVoiceSpec:
    name: str
    description: str
    model_path: str
    model_sha256: str
    config_path: str
    config_sha256: str


# Every Brazilian Portuguese voice shipped in rhasspy/piper-voices v1.0.0, with pinned SHA256s.
PIPER_VOICES: dict[str, PiperVoiceSpec] = {
    "pt_BR-faber-medium": PiperVoiceSpec(
        name="Faber",
        description="Brazilian Portuguese, male",
        model_path="pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx",
        model_sha256="858555e3a064209c57088fe6bd70c4c3dc54d03eaa00c45d5ecaf43a33f95aa7",
        config_path="pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx.json",
        config_sha256="7e694de195ae3fc36dd732c445eb04fb49b649854893cb5506b978f0d50a1d6f",
    ),
    "pt_BR-cadu-medium": PiperVoiceSpec(
        name="Cadu",
        description="Brazilian Portuguese, male",
        model_path="pt/pt_BR/cadu/medium/pt_BR-cadu-medium.onnx",
        model_sha256="765f0809a6ea9035d4a6d0d008dbf8876e68b2dd32029312672fa8f405bdb535",
        config_path="pt/pt_BR/cadu/medium/pt_BR-cadu-medium.onnx.json",
        config_sha256="5fe03aa3d4901880554905b12075713cd552598c8a350455a1ec73f8b4e6be19",
    ),
    "pt_BR-jeff-medium": PiperVoiceSpec(
        name="Jeff",
        description="Brazilian Portuguese, male",
        model_path="pt/pt_BR/jeff/medium/pt_BR-jeff-medium.onnx",
        model_sha256="3a6f4c46355813c2b7bbc4d16b6d13d60ed72074b952a393baace82a7d0c94b5",
        config_path="pt/pt_BR/jeff/medium/pt_BR-jeff-medium.onnx.json",
        config_sha256="7bf8145b572b36806f5ce0f1d3322b6711975bc7d0473e8d36fced4a9ec0030d",
    ),
    "pt_BR-edresson-low": PiperVoiceSpec(
        name="Edresson",
        description="Brazilian Portuguese, male",
        model_path="pt/pt_BR/edresson/low/pt_BR-edresson-low.onnx",
        model_sha256="de4cecee38b30bb1a6378a337af605d59f0c377df702c6a6752870db8991cd84",
        config_path="pt/pt_BR/edresson/low/pt_BR-edresson-low.onnx.json",
        config_sha256="f138992d2e777d1e3aa0bbb14c2d324307b0f342c1bcf20978765b3bea506c56",
    ),
}

KOKORO_VOICES: dict[str, tuple[str, str]] = {
    "pf_dora": ("Dora", "Brazilian Portuguese, female"),
    "pm_alex": ("Alex", "Brazilian Portuguese, male"),
    "pm_santa": ("Santa", "Brazilian Portuguese, male"),
}

# Combined Brazilian Portuguese voice catalog served at GET /v1/audio/voices.
VOICES: dict[str, str] = {
    SUPERTONIC_VOICE: "Supertonic",
    **{key: name for key, (name, _desc) in KOKORO_VOICES.items()},
    **{key: spec.name for key, spec in PIPER_VOICES.items()},
}
VOICE_DESCRIPTIONS: dict[str, str] = {
    SUPERTONIC_VOICE: "Brazilian Portuguese, natural",
    **{key: desc for key, (_name, desc) in KOKORO_VOICES.items()},
    **{key: spec.description for key, spec in PIPER_VOICES.items()},
}
LANGUAGE = "pt-br"
DEFAULT_PRELOAD_PIPER_VOICE = "pt_BR-faber-medium"


class SpeechEngine(Protocol):
    def speak(self, text: str, voice: str) -> tuple[object, int]:
        """Mono float samples in [-1, 1] and their sample rate."""


class TranscribeEngine(Protocol):
    def transcribe(self, audio: bytes, language: str | None) -> str: ...


def _download_verified_url(url: str, target: Path, sha256: str) -> Path:
    if target.exists() and _sha256(target) == sha256:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as partial:
        partial_path = Path(partial.name)
        with urllib.request.urlopen(url, timeout=120) as response:  # noqa: S310
            while chunk := response.read(1 << 20):
                partial.write(chunk)
    if _sha256(partial_path) != sha256:
        partial_path.unlink(missing_ok=True)
        raise RuntimeError(f"{target.name} did not match its pinned hash")
    partial_path.replace(target)
    return target


def _download_verified(name: str, sha256: str) -> Path:
    return _download_verified_url(f"{KOKORO_RELEASE}/{name}", MODELS_DIR / name, sha256)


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


class SupertonicEngine:
    """Supertonic 3 through sherpa-onnx (as in OpenBot's voice host), loaded the first time something is spoken."""

    def __init__(self) -> None:
        self._tts = None
        self._lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._tts is None:
                import sherpa_onnx

                directory = MODELS_DIR / "supertonic-3-int8"
                files = {
                    name: str(_download_verified_url(f"{SUPERTONIC_RELEASE}/{name}", directory / name, sha256))
                    for name, sha256 in SUPERTONIC_FILES.items()
                }
                config = sherpa_onnx.OfflineTtsConfig(
                    model=sherpa_onnx.OfflineTtsModelConfig(
                        supertonic=sherpa_onnx.OfflineTtsSupertonicModelConfig(
                            duration_predictor=files["duration_predictor.int8.onnx"],
                            text_encoder=files["text_encoder.int8.onnx"],
                            vector_estimator=files["vector_estimator.int8.onnx"],
                            vocoder=files["vocoder.int8.onnx"],
                            tts_json=files["tts.json"],
                            unicode_indexer=files["unicode_indexer.bin"],
                            voice_style=files["voice.bin"],
                        ),
                        num_threads=max(1, (os.cpu_count() or 2) // MAX_PARALLEL),
                        provider="cpu",
                    ),
                    max_num_sentences=1,
                )
                self._tts = sherpa_onnx.OfflineTts(config)
            return self._tts

    def speak(self, text: str, voice: str):
        import sherpa_onnx

        generation = sherpa_onnx.GenerationConfig()
        generation.sid = 0
        generation.speed = 1.0
        generation.num_steps = SUPERTONIC_DENOISING_STEPS
        generation.extra = {"lang": SUPERTONIC_LANGUAGE}
        audio = self._load().generate(text, generation)
        return audio.samples, int(audio.sample_rate)


class PiperEngine:
    """Piper ONNX voices (rhasspy/piper-voices v1.0.0), downloaded with verified SHA256 on first use."""

    def __init__(self) -> None:
        self._voices: dict[str, object] = {}
        self._lock = threading.Lock()

    def _load_voice(self, voice_id: str):
        with self._lock:
            loaded = self._voices.get(voice_id)
            if loaded is not None:
                return loaded
            spec = PIPER_VOICES[voice_id]
            from piper.voice import PiperVoice

            piper_dir = MODELS_DIR / "piper"
            model_file = _download_verified_url(
                f"{PIPER_RELEASE}/{spec.model_path}",
                piper_dir / Path(spec.model_path).name,
                spec.model_sha256,
            )
            config_file = _download_verified_url(
                f"{PIPER_RELEASE}/{spec.config_path}",
                piper_dir / Path(spec.config_path).name,
                spec.config_sha256,
            )
            loaded = PiperVoice.load(str(model_file), config_path=str(config_file))
            self._voices[voice_id] = loaded
            return loaded

    def _load(self):
        return self._load_voice(DEFAULT_PRELOAD_PIPER_VOICE)

    def speak(self, text: str, voice: str):
        import numpy as np

        piper_voice = self._load_voice(voice)
        chunks = list(piper_voice.synthesize(text))
        if not chunks:
            sample_rate = getattr(getattr(piper_voice, "config", None), "sample_rate", 22050)
            return np.zeros(0, dtype="float32"), int(sample_rate)
        rate = int(chunks[0].sample_rate)
        samples = np.concatenate([chunk.audio_float_array for chunk in chunks])
        return samples, rate


class CompositeSpeechEngine:
    """Dispatches Supertonic, Kokoro and Piper voice ids to their respective ONNX engines."""

    def __init__(
        self,
        kokoro: SpeechEngine | None = None,
        piper: SpeechEngine | None = None,
        supertonic: SpeechEngine | None = None,
    ) -> None:
        self._kokoro = kokoro or KokoroEngine()
        self._piper = piper or PiperEngine()
        self._supertonic = supertonic or SupertonicEngine()

    def _load(self) -> None:
        for engine in (self._supertonic, self._kokoro, self._piper):
            if hasattr(engine, "_load"):
                engine._load()  # type: ignore[attr-defined]

    def speak(self, text: str, voice: str):
        if voice == SUPERTONIC_VOICE:
            return self._supertonic.speak(text, voice)
        if voice in PIPER_VOICES:
            return self._piper.speak(text, voice)
        return self._kokoro.speak(text, voice)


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
        engines = Engines(CompositeSpeechEngine(), WhisperEngine())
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
                {"id": "supertonic", "object": "model"},
                {"id": "kokoro", "object": "model"},
                {"id": "piper", "object": "model"},
                {"id": f"whisper-{WHISPER_SIZE}", "object": "model"},
            ]
        }

    @app.get("/v1/audio/voices")
    def voices(model: str | None = None):
        return {
            "voices": [
                {"id": key, "name": name, "description": VOICE_DESCRIPTIONS[key]}
                for key, name in VOICES.items()
            ]
        }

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
