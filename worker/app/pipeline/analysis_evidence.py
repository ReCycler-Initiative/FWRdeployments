import json
from collections.abc import Awaitable, Callable
from typing import Annotated

from pydantic import Field

from app.config import Settings
from app.models import StrictModel
from app.providers import structured

# UTF-8 bytes upper-bound byte-pair tokens. Leave space for instructions,
# the structured response schema and output in the default 128k context.
INPUT_BYTES = 96_000
ProgressReporter = Callable[[str, int, int, str], Awaitable[None]]


class EvidenceNotes(StrictModel):
    findings: str = Field(max_length=1500)
    passages: list[Annotated[str, Field(min_length=1, max_length=600)]] = Field(max_length=5)


def encoded_size(value: object) -> int:
    return len(json.dumps(value, ensure_ascii=False, default=str).encode())


def chunks(text: str):
    start = 0
    while start < len(text):
        low, high = start + 1, min(start + INPUT_BYTES, len(text))
        while low < high:
            mid = (low + high + 1) // 2
            if encoded_size({"source_text": text[start:mid]}) <= INPUT_BYTES:
                low = mid
            else:
                high = mid - 1
        end = low
        if end < len(text):
            # Prefer a complete VTT cue, then a line, then a word.
            for separator in ("\n\n", "\n", " "):
                boundary = text.rfind(separator, (start + end) // 2, end)
                if boundary >= 0:
                    end = boundary + len(separator)
                    break
        yield text[start:end]
        start = end


async def analysis_input(settings: Settings, context: dict, transcript: str, signals: dict,
                         active_parts: list[dict] | None, progress: ProgressReporter | None = None) -> dict:
    direct = {**context, "transcript_vtt": transcript, "signal_fusion": signals}
    if encoded_size(direct) <= INPUT_BYTES:
        return direct

    sources = [{"kind": "current transcript", "id": part["id"], "title": part["title"], "text": part["content"]}
               for part in active_parts or []]
    if not sources:
        sources.append({"kind": "current transcript", "text": transcript})
    for doc in context["documents"]:
        sources.append({"kind": "document", "title": doc["filename"], "text": doc["content_text"] or ""})
    for workshop in context.get("previous_workshops", []):
        prior = {"kind": "previous workshop", "title": workshop["title"]}
        if workshop.get("transcripts"):
            sources.extend({**prior, "id": part["id"], "source": part["title"], "text": part["content"]}
                           for part in workshop["transcripts"])
        elif workshop.get("transcript_vtt") and workshop.get("analysis_mode") != "mock":
            sources.append({**prior, "text": workshop["transcript_vtt"]})

    data = {"project": context["project"], "analysis_transcripts": context.get("analysis_transcripts", []),
            "signal_fusion": signals, "sources": sources}
    for source in sorted(sources, key=lambda source: encoded_size(source["text"]), reverse=True):
        if encoded_size(data) <= INPUT_BYTES:
            break
        notes = []
        segments = list(chunks(source.pop("text")))
        for index, chunk in enumerate(segments):
            if progress:
                await progress("segments", index, len(segments), source.get("source") or source.get("title") or "")
            result = await structured(
                settings, EvidenceNotes,
                "Summarize process steps, problems, exceptions and uncertainties in this source segment. "
                "Keep up to five short verbatim passages (include original timestamp lines for VTT). "
                "Copy each passage exactly, including whitespace. Do not invent evidence or timestamps.",
                {"source_text": chunk}, language=context["project"].get("language", "fi"),
            )
            if any(not passage.strip() or passage not in chunk for passage in result.passages):
                raise ValueError("The analysis returned a quotation not found in the source segment")
            notes.append(result.model_dump())
        source["segment_notes"] = notes
    if encoded_size(data) > INPUT_BYTES:
        raise ValueError("Aineisto ei mahdu analyysiin edes osissa. Rajaa työpajan tai projektin tausta-aineistoa.")
    return data
