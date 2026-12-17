"""Shared Hindsight Memory Bank service for Executor and Reflector."""

from __future__ import annotations

import asyncio
import atexit
import json
import re
import threading
import uuid
import weakref
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from backend.config import settings
from backend.schemas import HindsightActivityEntry, MemoryReference, utc_now_iso

try:
    from hindsight_client import Hindsight  # type: ignore
except Exception:  # pragma: no cover - optional if SDK not installed
    Hindsight = None  # type: ignore


class HindsightService:
    """Single shared memory bank interface supporting Hindsight Cloud/OSS and transparent local sandbox fallback."""

    def __init__(
        self,
        bank_id: Optional[str] = None,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        mode: Optional[str] = None,
        sandbox_path: Optional[Path] = None,
    ) -> None:
        self.bank_id = bank_id or settings.hindsight_bank_id
        self.base_url = base_url or settings.hindsight_base_url
        self.api_key = api_key if api_key is not None else settings.hindsight_api_key
        self.mode = mode or settings.hindsight_mode
        self.sandbox_path = sandbox_path or settings.sandbox_memory_path
        self.simulate_outage = False
        self.activity_log: List[HindsightActivityEntry] = []
        self.latest_synthesis: Optional[str] = None
        self._client: Any = None
        self._cloud_loop: Optional[asyncio.AbstractEventLoop] = None
        self._cloud_thread: Optional[threading.Thread] = None
        self._closed = False

        if self._should_use_cloud() and Hindsight is not None:
            try:
                self._client = Hindsight(base_url=self.base_url, api_key=self.api_key)
                self._ensure_bank()
                self_ref = weakref.ref(self)
                atexit.register(lambda ref=self_ref: ref() and ref().close())
            except Exception as exc:
                self._log(
                    "ERROR",
                    f"Failed to initialize Hindsight Cloud client ({exc}).",
                    mode_override="UNAVAILABLE",
                )
                self._client = None

    def _ensure_cloud_loop(self) -> asyncio.AbstractEventLoop:
        if self._cloud_loop is None:
            ready = threading.Event()
            created: Dict[str, asyncio.AbstractEventLoop] = {}

            def _runner() -> None:
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                created["loop"] = loop
                ready.set()
                loop.run_forever()
                loop.close()

            t = threading.Thread(target=_runner, daemon=True, name="hindsight-cloud-loop")
            t.start()
            ready.wait(timeout=5.0)
            self._cloud_thread = t
            self._cloud_loop = created["loop"]
        return self._cloud_loop

    def close(self) -> None:
        """Close the async Hindsight client and stop the background event loop cleanly."""
        if self._closed:
            return
        self._closed = True
        client = self._client
        loop = self._cloud_loop
        thread = self._cloud_thread
        if loop is not None and not loop.is_closed():
            if Hindsight is not None and isinstance(client, Hindsight) and hasattr(client, "aclose"):
                try:
                    asyncio.run_coroutine_threadsafe(client.aclose(), loop).result(timeout=5.0)
                except Exception:
                    pass
            try:
                loop.call_soon_threadsafe(loop.stop)
            except Exception:
                pass
            if thread is not None and thread.is_alive():
                thread.join(timeout=2.0)
        self._cloud_loop = None
        self._cloud_thread = None

    def _call_cloud(self, async_method: str, sync_method: str, **kwargs: Any) -> Any:
        """Run Hindsight async methods on one dedicated event loop so aiohttp sessions stay valid across threads."""
        client = self._client
        if Hindsight is not None and isinstance(client, Hindsight) and hasattr(client, async_method):
            loop = self._ensure_cloud_loop()
            coro = getattr(client, async_method)(**kwargs)
            return asyncio.run_coroutine_threadsafe(coro, loop).result(timeout=35.0)
        return getattr(client, sync_method)(**kwargs)

    def _ensure_bank(self) -> None:
        """Create or update the shared Hindsight bank so empty-bank recalls never 404."""
        if self._client is None or self.simulate_outage:
            return
        try:
            self._call_cloud(
                "acreate_bank",
                "create_bank",
                bank_id=self.bank_id,
                name="FactorySight Operations Bank",
                mission=(
                    "Retain, recall, and synthesize industrial incident contexts, decisions, "
                    "expected vs actual outcomes, delayed side effects across quality/inventory/production, "
                    "and conditional operational lessons."
                ),
            )
        except Exception as exc:
            self._log(
                "ERROR",
                f"Hindsight bank initialization failed ({exc}).",
                mode_override="UNAVAILABLE",
            )

    def _should_use_cloud(self) -> bool:
        if self.mode == "local_sandbox":
            return False
        if self.mode == "cloud":
            return True
        return bool(self.api_key and self.api_key.strip())

    def active_mode_label(self) -> str:
        if self.simulate_outage:
            return "UNAVAILABLE"
        if self._should_use_cloud() and self._client is not None:
            return "HINDSIGHT_CLOUD"
        return "LOCAL_SANDBOX_FALLBACK"

    def _load_sandbox(self) -> List[Dict[str, Any]]:
        if not self.sandbox_path.exists():
            return []
        try:
            data = json.loads(self.sandbox_path.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except Exception:
            return []

    def _save_sandbox(self, records: List[Dict[str, Any]]) -> None:
        self.sandbox_path.write_text(
            json.dumps(records, indent=2), encoding="utf-8"
        )

    def reset_shift_state(self) -> None:
        """Reset per-shift UI activity log without deleting persistent Hindsight memories."""
        self.activity_log.clear()

    def reset_memory_bank(self) -> None:
        """Explicitly wipe local sandbox memory records, Hindsight Cloud bank, synthesis, and activity log."""
        if self.sandbox_path.exists():
            self.sandbox_path.unlink()
        if self._should_use_cloud() and self._client is not None and not self.simulate_outage:
            try:
                self._call_cloud("adelete_bank", "delete_bank", bank_id=self.bank_id)
            except Exception as exc:
                self._log(
                    "ERROR",
                    f"Hindsight Cloud bank wipe failed ({exc}).",
                    mode_override="UNAVAILABLE",
                )
            self._ensure_bank()
        self.latest_synthesis = None
        self.activity_log.clear()

    def persisted_memory_count(self) -> int:
        """Return locally persisted record count (and retained log entries in cloud mode)."""
        if self._should_use_cloud() and self._client is not None:
            return sum(1 for entry in self.activity_log if entry.operation == "RETAIN")
        return len(self._load_sandbox())

    def _log(
        self,
        operation: str,
        summary: str,
        incident_id: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
        mode_override: Optional[str] = None,
    ) -> None:
        self.activity_log.append(
            HindsightActivityEntry(
                operation=operation,
                bank_id=self.bank_id,
                mode=mode_override or self.active_mode_label(),
                incident_id=incident_id,
                summary=summary,
                details=details or {},
            )
        )

    def retain(
        self,
        content: str,
        context: str,
        incident_id: str,
        tags: Optional[List[str]] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Tuple[bool, str]:
        """Retain structured operational experience in Hindsight."""
        if self.simulate_outage:
            self._log(
                "ERROR",
                "Hindsight RETAIN failed: simulated memory service outage.",
                incident_id=incident_id,
                mode_override="UNAVAILABLE",
            )
            return False, "UNAVAILABLE"

        tags = tags or []
        metadata = dict(metadata or {})
        metadata.setdefault("incident_id", incident_id)

        if self._should_use_cloud() and self._client is not None:
            try:
                self._call_cloud(
                    "aretain",
                    "retain",
                    bank_id=self.bank_id,
                    content=content,
                    context=context,
                    tags=tags,
                    metadata={k: str(v) for k, v in metadata.items()} if metadata else None,
                )
                self._log(
                    "RETAIN",
                    f"Retained cross-functional incident lesson for {incident_id} in Hindsight Cloud.",
                    incident_id=incident_id,
                    details={"context": context, "tags": tags, "preview": content[:240]},
                    mode_override="HINDSIGHT_CLOUD",
                )
                return True, "HINDSIGHT_CLOUD"
            except Exception as exc:
                self._log(
                    "ERROR",
                    f"Hindsight Cloud RETAIN failed ({exc}); no memory fabricated.",
                    incident_id=incident_id,
                    mode_override="UNAVAILABLE",
                )
                return False, "UNAVAILABLE"

        records = self._load_sandbox()
        record = {
            "memory_id": f"mem-{uuid.uuid4().hex[:8]}",
            "bank_id": self.bank_id,
            "incident_id": incident_id,
            "timestamp": utc_now_iso(),
            "context": context,
            "tags": tags,
            "content": content,
            "metadata": metadata,
        }
        records.append(record)
        self._save_sandbox(records)
        self._log(
            "RETAIN",
            f"Retained experience & lesson for {incident_id} ({len(records)} memories in bank).",
            incident_id=incident_id,
            details={"memory_id": record["memory_id"], "tags": tags, "lesson": metadata.get("revised_lesson", "")},
            mode_override="LOCAL_SANDBOX_FALLBACK",
        )
        return True, "LOCAL_SANDBOX_FALLBACK"

    def recall(
        self,
        query: str,
        incident_id: Optional[str] = None,
        limit: int = 5,
    ) -> Tuple[List[MemoryReference], str]:
        """Recall relevant prior operational memories without fabricating results on failure."""
        if self.simulate_outage:
            self._log(
                "ERROR",
                "Hindsight RECALL failed: simulated outage. Proceeding without fabricated memories.",
                incident_id=incident_id,
                mode_override="UNAVAILABLE",
            )
            return [], "UNAVAILABLE"

        if self._should_use_cloud() and self._client is not None:
            try:
                res = self._call_cloud("arecall", "recall", bank_id=self.bank_id, query=query)
                raw_items = getattr(res, "results", []) or []
                memories: List[MemoryReference] = []
                for idx, item in enumerate(raw_items[:limit]):
                    text = getattr(item, "text", str(item))
                    mem_type = getattr(item, "type", "experience")
                    raw_meta = getattr(item, "metadata", None)
                    meta: Dict[str, Any] = dict(raw_meta) if isinstance(raw_meta, dict) else {}
                    ctx = getattr(item, "context", None) or ""
                    item_tags = getattr(item, "tags", None) or []

                    parsed_inc_id = meta.get("incident_id")
                    if not parsed_inc_id:
                        m = re.search(r"\b(Incident[-_ ]?\d+|INC[-_]?\d+)\b", f"{ctx} {text}", re.IGNORECASE)
                        if m:
                            parsed_inc_id = m.group(1)

                    score_val: Optional[float] = None
                    scores_obj = getattr(item, "scores", None)
                    if scores_obj is not None:
                        for attr in ("final", "reranker", "semantic", "keyword"):
                            cand = (
                                scores_obj.get(attr)
                                if isinstance(scores_obj, dict)
                                else getattr(scores_obj, attr, None)
                            )
                            if isinstance(cand, (int, float)):
                                score_val = round(float(cand), 3)
                                break
                    if score_val is None:
                        direct_score = getattr(item, "score", None) or getattr(item, "relevance_score", None)
                        if isinstance(direct_score, (int, float)):
                            score_val = round(float(direct_score), 3)

                    tag_note = f" ({', '.join(str(t) for t in item_tags[:4])})" if item_tags else ""
                    memories.append(
                        MemoryReference(
                            memory_id=getattr(item, "id", None) or f"hs-{idx+1}",
                            incident_id=parsed_inc_id,
                            summary=meta.get("short_summary") or text,
                            lesson=meta.get("revised_lesson"),
                            relevance_score=score_val if score_val is not None else 0.0,
                            why_relevant=f"Hindsight {mem_type} match{tag_note or (f' [{ctx}]' if ctx else '')}.",
                            source_mode="HINDSIGHT_CLOUD",
                        )
                    )
                self._log(
                    "RECALL",
                    f"Recalled {len(memories)} memories from Hindsight Cloud for {incident_id or 'query'}.",
                    incident_id=incident_id,
                    details={"query": query, "count": len(memories)},
                    mode_override="HINDSIGHT_CLOUD",
                )
                return memories, "HINDSIGHT_CLOUD"
            except Exception as exc:
                err_str = str(exc)
                if "404" in err_str and "not found" in err_str.lower():
                    self._ensure_bank()
                    self._log(
                        "RECALL",
                        f"Initialized empty bank '{self.bank_id}'; 0 prior memories for {incident_id or 'query'}.",
                        incident_id=incident_id,
                        details={"query": query, "count": 0},
                        mode_override="HINDSIGHT_CLOUD",
                    )
                    return [], "HINDSIGHT_CLOUD"
                self._log(
                    "ERROR",
                    f"Hindsight Cloud RECALL error ({exc}); returning 0 memories (never fabricated).",
                    incident_id=incident_id,
                    mode_override="UNAVAILABLE",
                )
                return [], "UNAVAILABLE"

        records = self._load_sandbox()
        query_tokens = {
            tok.lower()
            for tok in re.findall(r"[a-zA-Z0-9_%.\-]+", query)
            if len(tok) > 2
        }
        scored: List[Tuple[float, Dict[str, Any]]] = []
        for rec in records:
            haystack = (
                f"{rec.get('content', '')} {rec.get('context', '')} {' '.join(rec.get('tags', []))}"
            ).lower()
            overlap = sum(1 for tok in query_tokens if tok in haystack)
            if overlap <= 0:
                continue
            score = round(min(0.99, overlap / max(1, len(query_tokens))), 2)
            scored.append((score, rec))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        memories = []
        for score, rec in scored[:limit]:
            meta = rec.get("metadata", {})
            memories.append(
                MemoryReference(
                    memory_id=rec["memory_id"],
                    incident_id=rec.get("incident_id"),
                    summary=meta.get("short_summary") or rec["content"][:260],
                    lesson=meta.get("revised_lesson"),
                    relevance_score=round(score, 2),
                    why_relevant=f"Matched shared context ({', '.join(rec.get('tags', [])[:4])}).",
                    source_mode="LOCAL_SANDBOX_FALLBACK",
                )
            )
        self._log(
            "RECALL",
            f"Recalled {len(memories)} prior operational memories for {incident_id or 'query'}.",
            incident_id=incident_id,
            details={"query": query, "retrieved_ids": [m.incident_id for m in memories]},
            mode_override="LOCAL_SANDBOX_FALLBACK",
        )
        return memories, "LOCAL_SANDBOX_FALLBACK"

    def reflect(
        self,
        query: str,
        incident_id: Optional[str] = None,
    ) -> Tuple[Optional[str], str]:
        """Synthesize accumulated operational patterns across retained memories."""
        if self.simulate_outage:
            self._log(
                "ERROR",
                "Hindsight REFLECT failed: simulated outage.",
                incident_id=incident_id,
                mode_override="UNAVAILABLE",
            )
            return None, "UNAVAILABLE"

        if self._should_use_cloud() and self._client is not None:
            try:
                response = self._call_cloud("areflect", "reflect", bank_id=self.bank_id, query=query)
                answer = getattr(response, "text", None) or getattr(response, "answer", str(response))
                self.latest_synthesis = str(answer)
                self._log(
                    "REFLECT",
                    f"Hindsight Cloud synthesized pattern reflection for {incident_id or 'bank'}.",
                    incident_id=incident_id,
                    details={"query": query, "synthesis": str(answer)[:280]},
                    mode_override="HINDSIGHT_CLOUD",
                )
                return str(answer), "HINDSIGHT_CLOUD"
            except Exception as exc:
                self._log(
                    "ERROR",
                    f"Hindsight Cloud REFLECT failed ({exc}).",
                    incident_id=incident_id,
                    mode_override="UNAVAILABLE",
                )
                return None, "UNAVAILABLE"

        records = self._load_sandbox()
        if not records:
            synthesis = None
        else:
            lessons = [
                f"{r.get('incident_id')}: {r.get('metadata', {}).get('revised_lesson', r.get('context', ''))}"
                for r in records[-5:]
            ]
            synthesis = (
                f"Synthesized across {len(records)} retained operational incidents: "
                + " | ".join(lessons)
            )
        self.latest_synthesis = synthesis
        self._log(
            "REFLECT",
            f"Synthesized cross-incident lessons ({len(records)} memories analyzed).",
            incident_id=incident_id,
            details={"synthesis": (synthesis or "No prior incidents")[:300]},
            mode_override="LOCAL_SANDBOX_FALLBACK",
        )
        return synthesis, "LOCAL_SANDBOX_FALLBACK"
