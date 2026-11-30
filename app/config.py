from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


APP_ROOT = Path(__file__).resolve().parent


def _resolve_project_path(value: str) -> Path:
    path = Path(value).expanduser()
    return path if path.is_absolute() else Path.cwd() / path


def _as_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True, slots=True)
class Settings:
    database_path: Path
    knowledge_base_path: Path
    openai_api_key: str | None = None
    openai_model: str = "gpt-5-mini"
    openai_base_url: str | None = None
    enable_llm: bool = False
    llm_timeout_seconds: float = 45.0
    turso_database_url: str | None = None
    turso_auth_token: str | None = None
    require_persistent_database: bool = False
    # Empty code plus require_teacher_invite keeps a public host closed until a code is set.
    # A private computer leaves both unset and can register a teacher directly.
    teacher_invite_code: str | None = None
    require_teacher_invite: bool = False
    enable_api_docs: bool = True
    tutor_daily_limit: int = 30
    enable_tutor: bool = False
    tutor_global_daily_limit: int = 300
    tutor_timeout_seconds: float = 25.0

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(Path.cwd() / ".env")
        api_key = os.getenv("OPENAI_API_KEY", "").strip() or None
        base_url = os.getenv("OPENAI_BASE_URL", "").strip() or None
        return cls(
            database_path=_resolve_project_path(
                os.getenv("DATABASE_PATH", "data/adaptive_tutor.db")
            ),
            knowledge_base_path=_resolve_project_path(
                os.getenv("KNOWLEDGE_BASE_PATH", str(APP_ROOT / "data" / "knowledge_base.json"))
            ),
            openai_api_key=api_key,
            openai_model=os.getenv("OPENAI_MODEL", "gpt-5-mini").strip(),
            openai_base_url=base_url,
            enable_llm=_as_bool(os.getenv("ENABLE_LLM"), False),
            llm_timeout_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "45")),
            turso_database_url=os.getenv("TURSO_DATABASE_URL", "").strip() or None,
            turso_auth_token=os.getenv("TURSO_AUTH_TOKEN", "").strip() or None,
            require_persistent_database=_as_bool(os.getenv("REQUIRE_PERSISTENT_DATABASE"), False),
            teacher_invite_code=os.getenv("TEACHER_INVITE_CODE", "").strip() or None,
            require_teacher_invite=_as_bool(os.getenv("REQUIRE_TEACHER_INVITE"), False),
            enable_api_docs=_as_bool(os.getenv("ENABLE_API_DOCS"), True),
            tutor_daily_limit=max(1, int(os.getenv("TUTOR_DAILY_LIMIT", "30"))),
            enable_tutor=_as_bool(os.getenv("ENABLE_TUTOR"), False),
            tutor_global_daily_limit=max(1, int(os.getenv("TUTOR_GLOBAL_DAILY_LIMIT", "300"))),
            tutor_timeout_seconds=max(1.0, float(os.getenv("TUTOR_TIMEOUT_SECONDS", "25"))),
        )
