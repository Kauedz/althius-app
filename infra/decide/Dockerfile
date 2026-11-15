# The decision server: Laya, an open-source model that decides (choose, yes/no, score) in one pass, with no key
# and no per-use cost. It answers the same /v1/systemone protocol as TypeSafe's hosted Jev, so the app's Auto approval
# can use it with ALTHIUS_AUTO_REVIEW_PROVIDER=laya. Models download on first start into /models.
FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models/hf \
    LAYA_HOST=0.0.0.0 \
    LAYA_PORT=8000 \
    LAYA_DEVICE=cpu \
    LAYA_MODELS=multilingual \
    LAYA_DEFAULT_MODEL=multilingual \
    LAYA_PRELOAD=1

RUN pip install "torch==2.15.0" --index-url https://download.pytorch.org/whl/cpu \
    && pip install "laya[serve]==0.4.32"

RUN useradd --create-home --uid 10002 decider && mkdir /models && chown decider /models
USER decider
VOLUME /models
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"

CMD ["laya-serve"]
