FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENABLE_LLM=false \
    ENABLE_API_DOCS=false \
    REQUIRE_TEACHER_INVITE=true \
    DATABASE_PATH=/app/data/adaptive_tutor.db

WORKDIR /app

COPY pyproject.toml requirements.txt README.md ./
COPY app ./app
# Anomaly detection loads these from the repository root at runtime.
# The canonical pickle is preferred; the joblib file is the fallback path.
COPY models ./models
COPY standards ./standards
COPY anomaly_module/models ./anomaly_module/models
RUN pip install --no-cache-dir . \
    && useradd --create-home --uid 10001 tutor \
    && mkdir -p /app/data \
    && chown tutor:tutor /app/data

USER tutor
VOLUME ["/app/data"]
EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
