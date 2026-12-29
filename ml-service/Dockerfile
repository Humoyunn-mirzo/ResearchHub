FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/root/.cache/huggingface

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --default-timeout=120 --retries=10 \
    "torch>=2.3.0" --index-url https://download.pytorch.org/whl/cpu

RUN --mount=type=cache,target=/root/.cache/pip \
    grep -vE "^torch([<>=!~ ]|$)" requirements.txt > /tmp/req-no-torch.txt \
    && pip install --default-timeout=120 --retries=10 -r /tmp/req-no-torch.txt \
    && rm /tmp/req-no-torch.txt

COPY app/ ./app/
COPY data/ ./data/

EXPOSE 8001

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]

