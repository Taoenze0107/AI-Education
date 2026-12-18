import logging
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


PROJECT_ROOT = Path(__file__).resolve().parents[1]


def make_client(tmp_path: Path) -> TestClient:
    settings = Settings(
        database_path=tmp_path / "test.db",
        knowledge_base_path=PROJECT_ROOT / "app" / "data" / "knowledge_base.json",
        openai_api_key=None,
        openai_model="test-model",
        enable_llm=False,
        llm_timeout_seconds=1,
    )
    return TestClient(create_app(settings))


def test_generates_request_id_and_logs_info(tmp_path: Path, caplog) -> None:
    client = make_client(tmp_path)
    with caplog.at_level(logging.INFO, logger="ai_education.api"):
        resp = client.get("/api/v1/health")

    assert resp.status_code == 200
    request_id = resp.headers.get("X-Request-ID")
    assert request_id
    assert any(
        record.levelno == logging.INFO
        and f"request_id={request_id}" in record.message
        and "status=200" in record.message
        for record in caplog.records
    )


def test_preserves_incoming_request_id(tmp_path: Path, caplog) -> None:
    client = make_client(tmp_path)
    with caplog.at_level(logging.INFO, logger="ai_education.api"):
        resp = client.get("/api/v1/health", headers={"X-Request-ID": "req-demo-123"})

    assert resp.status_code == 200
    assert resp.headers.get("X-Request-ID") == "req-demo-123"
    assert any("request_id=req-demo-123" in record.message for record in caplog.records)


def test_logs_warning_on_error_status(tmp_path: Path, caplog) -> None:
    client = make_client(tmp_path)
    with caplog.at_level(logging.INFO, logger="ai_education.api"):
        resp = client.get("/api/v1/sessions/missing/history")

    assert resp.status_code == 404
    request_id = resp.headers.get("X-Request-ID")
    assert request_id
    assert any(
        record.levelno == logging.WARNING
        and f"request_id={request_id}" in record.message
        and "status=404" in record.message
        for record in caplog.records
    )
