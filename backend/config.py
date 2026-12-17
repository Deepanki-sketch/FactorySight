"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"

if ENV_PATH.exists():
    load_dotenv(dotenv_path=ENV_PATH, override=True)


@dataclass(frozen=True)
class Settings:
    """Runtime settings for FactorySight."""

    hindsight_base_url: str = os.getenv(
        "HINDSIGHT_BASE_URL", "https://api.hindsight.vectorize.io"
    ).strip()
    hindsight_api_key: str = os.getenv("HINDSIGHT_API_KEY", "").strip()
    hindsight_bank_id: str = os.getenv(
        "HINDSIGHT_BANK_ID", "factorysight-hyderabad-bank"
    ).strip()
    hindsight_mode: str = os.getenv("HINDSIGHT_MODE", "auto").strip()

    groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
    groq_model: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
    llm_timeout_seconds: float = float(os.getenv("LLM_TIMEOUT_SECONDS", "20"))
    llm_max_retries: int = int(os.getenv("LLM_MAX_RETRIES", "2"))

    backend_host: str = os.getenv("BACKEND_HOST", "127.0.0.1").strip()
    backend_port: int = int(os.getenv("BACKEND_PORT", "8000"))
    sandbox_memory_path: Path = BASE_DIR / "sandbox_memory.json"


settings = Settings()
