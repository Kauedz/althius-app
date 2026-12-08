"""Offline checks of the voice server's protocol, with fake engines: no model is downloaded or run.

    pip install -r requirements.txt httpx && python -m unittest discover -s infra/voice
"""

import unittest

from fastapi.testclient import TestClient

import server


class FakeSpeech:
    def __init__(self, rate=24000):
        self.calls = []
        self.rate = rate

    def speak(self, text, voice):
        self.calls.append((text, voice))
        return [0.0, 0.25, -0.25, 0.0] * 600, self.rate


class FakeTranscription:
    def __init__(self):
        self.calls = []

    def transcribe(self, audio, language):
        self.calls.append((len(audio), language))
        return "Olá, tudo bem?"


class VoiceServerTest(unittest.TestCase):
    def setUp(self):
        self.kokoro = FakeSpeech(24000)
        self.piper = FakeSpeech(22050)
        self.supertonic = FakeSpeech(44100)
        self.speech = server.CompositeSpeechEngine(
            kokoro=self.kokoro, piper=self.piper, supertonic=self.supertonic
        )
        self.transcription = FakeTranscription()
        self.client = TestClient(server.create_app(server.Engines(self.speech, self.transcription)))

    def test_lists_kokoro_and_piper_portuguese_voices(self):
        body = self.client.get("/v1/audio/voices").json()
        self.assertEqual(
            [voice["id"] for voice in body["voices"]],
            [
                "supertonic",
                "pf_dora",
                "pm_alex",
                "pm_santa",
                "pt_BR-faber-medium",
                "pt_BR-cadu-medium",
                "pt_BR-jeff-medium",
                "pt_BR-edresson-low",
            ],
        )
        for voice in body["voices"]:
            self.assertIn("Brazilian Portuguese", voice["description"])

    def test_speaks_mp3_with_kokoro_and_piper(self):
        res_kokoro = self.client.post(
            "/v1/audio/speech", json={"model": "kokoro", "voice": "pf_dora", "input": "Olá!"}
        )
        self.assertEqual(res_kokoro.status_code, 200)
        self.assertEqual(res_kokoro.headers["content-type"], "audio/mpeg")
        self.assertGreater(len(res_kokoro.content), 100)
        self.assertEqual(self.kokoro.calls, [("Olá!", "pf_dora")])
        self.assertEqual(self.piper.calls, [])

        res_piper = self.client.post(
            "/v1/audio/speech",
            json={"model": "kokoro", "voice": "pt_BR-faber-medium", "input": "Bom dia!"},
        )
        self.assertEqual(res_piper.status_code, 200)
        self.assertEqual(res_piper.headers["content-type"], "audio/mpeg")
        self.assertGreater(len(res_piper.content), 100)
        self.assertEqual(self.piper.calls, [("Bom dia!", "pt_BR-faber-medium")])

    def test_speaks_mp3_with_supertonic(self):
        res = self.client.post(
            "/v1/audio/speech", json={"model": "supertonic", "voice": "supertonic", "input": "Olá, tudo bem?"}
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers["content-type"], "audio/mpeg")
        self.assertGreater(len(res.content), 100)
        self.assertEqual(self.supertonic.calls, [("Olá, tudo bem?", "supertonic")])
        self.assertEqual(self.kokoro.calls, [])

    def test_supertonic_hashes_are_pinned_sha256(self):
        for name, sha256 in server.SUPERTONIC_FILES.items():
            self.assertEqual(len(sha256), 64, name)

    def test_piper_hashes_are_pinned_sha256(self):
        for voice_id, spec in server.PIPER_VOICES.items():
            self.assertEqual(len(spec.model_sha256), 64, voice_id)
            self.assertEqual(len(spec.config_sha256), 64, voice_id)

    def test_refuses_a_voice_it_does_not_have_and_empty_or_huge_text(self):
        speak = lambda **body: self.client.post("/v1/audio/speech", json=body)  # noqa: E731
        self.assertEqual(speak(voice="af_heart", input="Hello").status_code, 400)
        self.assertEqual(speak(voice="pf_dora", input="   ").status_code, 400)
        self.assertEqual(speak(voice="pt_BR-faber-medium", input="   ").status_code, 400)
        self.assertEqual(speak(voice="pf_dora", input="a" * (server.MAX_TEXT_CHARS + 1)).status_code, 413)
        self.assertEqual(self.kokoro.calls, [])
        self.assertEqual(self.piper.calls, [])

    def test_transcribes_with_the_language_without_its_region(self):
        res = self.client.post(
            "/v1/audio/transcriptions",
            data={"model": "whisper-small", "language": "pt-BR", "response_format": "json"},
            files={"file": ("voice.webm", b"not-really-audio", "audio/webm")},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"text": "Olá, tudo bem?"})
        self.assertEqual(self.transcription.calls, [(len(b"not-really-audio"), "pt")])

    def test_refuses_an_empty_recording(self):
        res = self.client.post("/v1/audio/transcriptions", files={"file": ("voice.webm", b"", "audio/webm")})
        self.assertEqual(res.status_code, 400)

    def test_answers_health_and_models_for_the_app_to_verify_the_connection(self):
        self.assertEqual(self.client.get("/health").json(), {"ok": True})
        models = [entry["id"] for entry in self.client.get("/v1/models").json()["data"]]
        self.assertIn("supertonic", models)
        self.assertIn("kokoro", models)
        self.assertIn("piper", models)


if __name__ == "__main__":
    unittest.main()
