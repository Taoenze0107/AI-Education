import tomllib
from pathlib import Path

from app import __version__
from app.config import Settings


def test_default_paths_work_outside_package_directory(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    for name in ("DATABASE_PATH", "KNOWLEDGE_BASE_PATH", "OPENAI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    settings = Settings.from_env()
    assert settings.database_path == tmp_path / "data" / "adaptive_tutor.db"
    assert settings.knowledge_base_path.is_file()
    assert settings.knowledge_base_path.parent.name == "data"
    assert settings.knowledge_base_path.parent.parent.name == "app"


def test_env_and_relative_custom_paths_resolve_from_working_directory(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    for name in ("DATABASE_PATH", "KNOWLEDGE_BASE_PATH", "ENABLE_LLM"):
        monkeypatch.delenv(name, raising=False)
    (tmp_path / ".env").write_text(
        "DATABASE_PATH=custom/tutor.db\nKNOWLEDGE_BASE_PATH=custom/knowledge.json\nENABLE_LLM=false\n",
        encoding="utf-8",
    )
    settings = Settings.from_env()
    assert settings.database_path == tmp_path / "custom" / "tutor.db"
    assert settings.knowledge_base_path == tmp_path / "custom" / "knowledge.json"
    assert settings.enable_llm is False


def test_unset_llm_is_off_and_public_gates_follow_environment(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    for name in (
        "ENABLE_LLM", "ENABLE_API_DOCS", "TEACHER_INVITE_CODE", "REQUIRE_TEACHER_INVITE",
        "DATABASE_PATH", "KNOWLEDGE_BASE_PATH", "OPENAI_API_KEY",
    ):
        monkeypatch.delenv(name, raising=False)
    defaults = Settings.from_env()
    assert defaults.enable_llm is False
    assert defaults.enable_api_docs is True
    assert defaults.teacher_invite_code is None
    assert defaults.require_teacher_invite is False
    plain = Settings(database_path=tmp_path / "plain.db", knowledge_base_path=tmp_path / "knowledge.json")
    assert plain.enable_llm is False
    (tmp_path / ".env").write_text(
        "ENABLE_LLM=true\nENABLE_API_DOCS=false\nREQUIRE_TEACHER_INVITE=yes\nTEACHER_INVITE_CODE=  lab-code  \n",
        encoding="utf-8",
    )
    configured = Settings.from_env()
    assert configured.enable_llm is True
    assert configured.enable_api_docs is False
    assert configured.require_teacher_invite is True
    assert configured.teacher_invite_code == "lab-code"


def test_reported_version_matches_project_metadata() -> None:
    project_file = Path(__file__).resolve().parents[1] / "pyproject.toml"
    with project_file.open("rb") as handle:
        project = tomllib.load(handle)
    assert __version__ == project["project"]["version"] == "1.2.0"


def test_production_image_keeps_runtime_assets_and_closes_public_defaults() -> None:
    root = Path(__file__).resolve().parents[1]
    dockerfile = (root / "Dockerfile").read_text(encoding="utf-8")
    for token in (
        "COPY app ./app",
        "COPY models ./models",
        "COPY standards ./standards",
        "COPY anomaly_module/models ./anomaly_module/models",
        "ENABLE_LLM=false",
        "ENABLE_API_DOCS=false",
        "REQUIRE_TEACHER_INVITE=true",
    ):
        assert token in dockerfile
    ignored = (root / ".dockerignore").read_text(encoding="utf-8")
    assert "\ndata\n" not in f"\n{ignored}\n"
    assert "/data\n" in ignored
    assert (root / "models" / "anomaly_classifier.pkl").is_file()
    assert (root / "anomaly_module" / "models" / "ohms_law_rf.joblib").is_file()
    assert (root / "standards" / "ohms_law.json").is_file()
    assert (root / "app" / "data" / "knowledge_base.json").is_file()
    rendered = (root / "render.yaml").read_text(encoding="utf-8")
    assert 'ENABLE_API_DOCS' in rendered and 'REQUIRE_TEACHER_INVITE' in rendered
    assert 'TEACHER_INVITE_CODE' in rendered
