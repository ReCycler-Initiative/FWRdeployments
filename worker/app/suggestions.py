from typing import Literal
from uuid import UUID

from pydantic import Field

from app.config import Settings
from app.models import StrictModel
from app.providers import structured

FieldName = Literal["description", "workshop_title", "workshop_focus", "rationale", "hypothesis",
                    "refinement", "tracking", "review"]


class SuggestionRequest(StrictModel):
    fields: list[FieldName] = Field(min_length=1, max_length=8)
    candidate_id: UUID | None = None
    output_type: str = Field(default="", max_length=40)


class Suggestion(StrictModel):
    field: FieldName
    text: str = Field(min_length=1, max_length=1500)


class Suggestions(StrictModel):
    suggestions: list[Suggestion]


async def suggest(settings: Settings, body: SuggestionRequest, context: dict) -> Suggestions:
    result = await structured(settings, Suggestions,
        "Draft concise editable form answers for exactly the requested fields, one per field. "
        "For rationale explain why the selected solution addresses the project goal. For hypothesis propose "
        "one concrete pilot and a measurable success criterion, not a measured result. For workshop_title "
        "and workshop_focus propose a title (max 200 characters), purpose and questions. For description draft "
        "a goal. For refinement scope the chosen output. For tracking and review suggest what to verify next: "
        "never assert that actions, reviews, measurements or learning have occurred. Candidate benefits "
        "are proposals. Do not invent evidence, prices, people, links or dates. Mark assumptions as proposals.",
        {**context, "requested_fields": body.fields, "output_type": body.output_type},
        language=context["project"]["language"])
    if (sorted(item.field for item in result.suggestions) != sorted(body.fields)
            or any(not item.text.strip() or (item.field == "workshop_title" and len(item.text) > 200)
                   for item in result.suggestions)):
        raise ValueError("Invalid suggestion fields or lengths")
    return result
