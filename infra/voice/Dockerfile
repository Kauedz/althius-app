# The voice server: open-source speech (Kokoro) and dictation (Whisper) with no key and no per-use cost.
# Models are downloaded once, on first use, into /models; mount a volume there to keep them.
FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    VOICE_MODELS_DIR=/models \
    HF_HOME=/models/hf

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY server.py .

RUN useradd --create-home --uid 10001 speaker && mkdir /models && chown speaker /models
USER speaker
VOLUME /models
EXPOSE 8890

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8890/health', timeout=4)"

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8890"]
