"use client";

import type { Session } from "@/lib/types";
import { useI18n } from "./i18n";

const labels = {
  transcript: "Luetaan työpajan litterointia",
  signals: "Tarkistetaan käytettävissä olevat signaalit",
  segments: "Analysoidaan aineistoa osissa",
  synthesis: "Kootaan havaintoja ja ratkaisuehdotuksia",
  saving: "Tallennetaan analyysin tuloksia",
};

export function AnalysisProgress({ workshop }: { workshop: Session }) {
  const { t } = useI18n();
  const state = workshop.pain_points_json;
  if (!state || !("status" in state) || state.status !== "running") return null;
  const label = t(state.phase ? labels[state.phase] : "Analyysi on käynnissä");
  const segmented = state.phase === "segments" && state.total !== undefined && state.completed !== undefined;
  return <div className="notice my-3">
    <p role="status">{workshop.title} · {label}{segmented && <> · {state.source && `${state.source} · `}
      {t("Valmiit osat:")} {state.completed}/{state.total}</>}</p>
    <progress className="mt-2 w-full accent-blue-700" aria-label={`${workshop.title}: ${label}`}
      value={segmented ? state.completed : undefined} max={segmented ? state.total : undefined} />
  </div>;
}
