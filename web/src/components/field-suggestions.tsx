"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { postJson, requestJson } from "@/lib/client-api";
import { suggestionsSchema, type SuggestionField } from "@/lib/types";
import { useI18n } from "./i18n";

export const SuggestionsContext = createContext<{ id: string; enabled: boolean } | null>(null);
type Binding = { field: SuggestionField; value: string; fill: (text: string) => void };

export function FieldSuggestions({ fields, candidateId, outputType, disabled = false }: {
  fields: Binding[]; candidateId?: string; outputType?: string; disabled?: boolean;
}) {
  const { t } = useI18n();
  const context = useContext(SuggestionsContext);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const current = useRef({ fields, disabled });
  useLayoutEffect(() => { current.current = { fields, disabled }; });
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  const empty = fields.filter((item) => !item.value.trim());

  async function generate() {
    if (!context?.enabled || disabled || pending.current || !empty.length) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true); setError(""); setNotice("");
    try {
      const { suggestions } = await requestJson(`/api/projects/${context.id}/suggest-fields`, {
        ...postJson({ fields: empty.map((item) => item.field), candidate_id: candidateId, output_type: outputType }),
        signal: controller.signal,
      }, suggestionsSchema);
      if (controller.signal.aborted || current.current.disabled) return;
      let filled = false;
      for (const { field, text } of suggestions) {
        const binding = current.current.fields.find((item) => item.field === field);
        if (binding && !binding.value.trim() && empty.some((item) => item.field === field)) {
          binding.fill(text); filled = true;
        }
      }
      if (filled) setNotice(t("AI-luonnos lisätty. Tarkista ja muokkaa ennen tallennusta."));
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? t(error.message) : t("AI-ehdotusten haku epäonnistui. Yritä uudelleen."));
    } finally { pending.current = null; if (!controller.signal.aborted) setLoading(false); }
  }
  return <div>
    <button className="button-secondary" type="button" disabled={!context?.enabled || disabled || loading || !empty.length}
      onClick={() => void generate()}>{loading ? t("Haetaan ehdotuksia…") : t("Ehdota tyhjiin kenttiin (AI)")}</button>
    <p className="field-hint">{context?.enabled ? t("Täyttää vain tyhjät kentät. AI-kutsu voi olla maksullinen.") : t("AI-ehdotukset edellyttävät AI-tilaa.")}</p>
    {notice && <p role="status">{notice}</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
  </div>;
}
