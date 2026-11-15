"""Offline checks of the voice server's protocol, with fake engines: no model is downloaded or run.

    pip install -r requirements.txt httpx && python -m unittest discover -s infra/voice
"""

import unittest

from fastapi.testclient import TestClient

import server


class FakeSpeech:
    def __init__(self):
        self.calls = []

    def speak(self, text, voice):
        self.calls.append((text, voice))
        return [0.0, 0.25, -0.25, 0.0] * 600, 24000


class FakeTranscription:
    def __init__(self):
        self.calls = []

    def transcribe(self, audio, language):
        self.calls.append((len(audio), language))
        return "Olá, tudo bem?"


class VoiceServerTest(unittest.TestCase):
    def setUp(self):
        self.speech = FakeSpeech()
        self.transcription = FakeTranscription()
        self.client = TestClient(server.create_app(server.Engines(self.speech, self.transcription)))

    def test_lists_the_three_portuguese_voices(self):
        body = self.client.get("/v1/audio/voices").json()
        self.assertEqual([voice["id"] for voice in body["voices"]], ["pf_dora", "pm_alex", "pm_santa"])

    def test_speaks_mp3(self):
        res = self.client.post("/v1/audio/speech", json={"model": "kokoro", "voice": "pf_dora", "input": "Olá!"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers["content-type"], "audio/mpeg")
        self.assertGreater(len(res.content), 100)
        self.assertEqual(self.speech.calls, [("Olá!", "pf_dora")])

    def test_refuses_a_voice_it_does_not_have_and_empty_or_huge_text(self):
        speak = lambda **body: self.client.post("/v1/audio/speech", json=body)  # noqa: E731
        self.assertEqual(speak(voice="af_heart", input="Hello").status_code, 400)
        self.assertEqual(speak(voice="pf_dora", input="   ").status_code, 400)
        self.assertEqual(speak(voice="pf_dora", input="a" * (server.MAX_TEXT_CHARS + 1)).status_code, 413)
        self.assertEqual(self.speech.calls, [])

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
        self.assertTrue(self.client.get("/v1/models").json()["data"])


if __name__ == "__main__":
    unittest.main()
