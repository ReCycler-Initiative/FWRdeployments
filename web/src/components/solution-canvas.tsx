"use client";

import { useI18n } from "@/components/i18n";


import { useEffect, useState } from "react";
import { z } from "zod";
import { postJson, requestJson } from "@/lib/client-api";
import type { Workspace } from "@/lib/types";
import { isWrittenOutput, writtenOutputs } from "@/lib/deliveries";
import { Artifacts } from "./artifacts";
import { implementationLabels, solutionTypeLabels } from "./implementation-tracker";
import { GenerationNotice } from "./ai-notice";
import { FieldSuggestions } from "./field-suggestions";

export function SolutionCanvas({ workspace, refinement, onRefinementChange }: {
  workspace: Workspace; refinement: string; onRefinementChange: (value: string) => void;
}) {
  const { t } = useI18n();

  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [target, setTarget] = useState<"prompt" | "plan">("prompt");
  const [draftRefinement, setDraftRefinement] = useState(refinement);
  const [promptResult, setPromptResult] = useState({ key: "", text: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<"architecture" | "prompt" | "artifacts">("architecture");
  const candidate = workspace.candidates.find((candidate) => candidate.id === candidateId)
    ?? workspace.candidates.find((candidate) => candidate.is_selected) ?? workspace.candidates[0];
  const project = workspace.project;
  const promptKey = `${project.id}/${candidate?.id}/${candidate?.is_selected}/${target}/${workspace.sessions.length}/${workspace.documents.length}/${refinement}`;
  const prompt = promptResult.key === promptKey ? promptResult.text : "";

  useEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    void requestJson(`/api/projects/${project.id}/prompts`,
      { ...postJson({ candidate_id: candidate.id, target, refinement }), signal: controller.signal }, z.object({ prompt: z.string() }))
      .then((result) => { setPromptResult({ key: promptKey, text: result.prompt }); setError(null); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : t("Promptin luonti epäonnistui."));
      });
    return () => controller.abort();
  }, [project.id, candidate, target, promptKey, refinement, t]);

  async function copy() {
    try { await navigator.clipboard.writeText(prompt); setNotice(t("Toteutusprompti on kopioitu.")); }
    catch (error) { setError(error instanceof Error ? error.message : t("Kopiointi epäonnistui. Valitse ja kopioi prompti tekstikentästä.")); }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([prompt], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = target === "plan" ? "frw-implementation-plan.md" : "frw-implementation-prompt.md";
    link.click(); URL.revokeObjectURL(url);
  }

  if (!candidate) return null;
  return <section className="panel solution-canvas">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="eyebrow">{t("Live canvas · Fasilitoitu Forward Deployment")}</p><h2>{t("Ratkaisun katselmointi ja tuotokset")}</h2>
        <p className="subtitle">{t("Elävä ratkaisuluonnos ja syntyvät tuotokset. Koodi ei käynnisty automaattisesti.")}</p></div>
      <span className="system-tag">{project.status === "BUILDING" ? t("● Päivittyy 2 s välein") : project.status === "READY_FOR_REVIEW" ? t("Valmis katselmointiin") : t("Ratkaisuluonnos")}</span>
    </div>
    <label className="mt-5">{t("Katselmoitava kandidaatti")}<select value={candidate.id} onChange={(event) => { setCandidateId(event.target.value); setNotice(null); }}>
      {workspace.candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.title}{candidate.is_selected ? t(" · Hyväksytty") : ""}</option>)}
    </select></label>
    <p className="field-hint">{t("Katseltavan vaihtoehdon vaihtaminen ei muuta hyväksyttyä valintaa. Hyväksy tai vaihda ratkaisu vertailukorteista.")}</p>
    <GenerationNotice mode={candidate.generation_mode} />
    {candidate.is_superseded && <p className="notice">{t("Lähdeaineisto on muuttunut. Tämä on aiempi ratkaisuehdotus; päivitä analyysi ennen uutta hyväksyntää.")}</p>}
    <div className="canvas-board mt-6">
      <article className="canvas-node"><p className="eyebrow">{t("Lähtötilanne")}</p><h3>{project.title}</h3>
        <p className="mt-3 text-sm leading-6 text-slate-500">{project.description}</p>
        <p className="mt-3 text-xs text-slate-500">{workspace.sessions.length}  {t("työpajaa ·")} {workspace.documents.length}  {t("taustalähdettä")}</p>
      </article>
      <article className="canvas-node canvas-focus"><p className="eyebrow">{t("Ratkaisu")}</p><h3>{candidate.title}</h3>
        <p className="mt-2 text-xs text-blue-700">{t(solutionTypeLabels[candidate.solution_type])}</p>
        <p className="mt-3 text-sm leading-6 text-slate-600">{candidate.summary}</p>
        <button className="button-secondary mt-4" onClick={() => setView("architecture")}>{t("Katso ratkaisukuvaus")}</button>
      </article>
      <article className="canvas-node"><p className="eyebrow">{t("Ratkaisupolku")}</p><h3>{candidate.is_selected ? t("Valittu ratkaisu") : t("Odottaa ihmisen hyväksyntää")}</h3>
      {candidate.is_selected && <p className="mt-2 text-sm font-semibold">{t("Ratkaisun tila:")} {t(implementationLabels[candidate.implementation_status])}</p>}
        <p className="mt-3 text-sm leading-6 text-slate-500">{project.delivery_mode === "AGENTS" ? t("Arkkitehti → Koodaus → Data → QA")
          : project.delivery_mode === "PLAN" ? t("Toteutussuunnitelma – ei automaattista koodausta")
            : project.delivery_mode && isWrittenOutput(project.delivery_mode) ? t(writtenOutputs[project.delivery_mode].title)
              : t("Selvitys, toimintamalli tai muu tuotos voi riittää ilman koodausta.")}</p>
        <p className="mt-2 text-xs text-slate-500">{project.delivery_mode === "AGENTS" ? `${workspace.tasks.filter((task) => task.status === "completed").length}/4 ${t("agenttia valmiina")} · ` : ""}{workspace.artifacts.length}  {t("artefaktia")}</p>
        <button className="button-secondary mt-4" onClick={() => setView("artifacts")}>{t("Avaa syntyvät tuotokset")}</button>
      </article>
    </div>
    <div className="mt-5 flex flex-wrap gap-2" aria-label={t("Canvaksen katselmointikohde")}>
      <button className={view === "architecture" ? "button-primary" : "button-secondary"} onClick={() => setView("architecture")}>{t("Ratkaisukuvaus")}</button>
      <button className={view === "prompt" ? "button-primary" : "button-secondary"} onClick={() => setView("prompt")}>{t("Promptit ja toteutussuunnitelma")}</button>
      <button className={view === "artifacts" ? "button-primary" : "button-secondary"} onClick={() => setView("artifacts")}>{t("Syntyneet tuotokset")}</button>
    </div>
    {view === "architecture" && <pre className="agenda mt-5">{candidate.architecture_spec}</pre>}
    {view === "prompt" && <div className="mt-5 space-y-4">
      <p className="notice">{t("Prompti kokoaa fasilitoinnin, työpajahistorian, lähteet ja ratkaisuspeksin. Tarkista salassapito ja työkalun käyttöoikeudet ennen promptin siirtämistä ulkoiseen AI-palveluun.")}</p>
      <p className="field-hint">{t("Paikallinen mallipohja – ei LLM-hienosäätöä tai API-kutsuja. Vienti toimii ilman API-avainta, mutta esimerkkikandidaatin vienti ei muuta sitä aineistopohjaiseksi ratkaisuksi.")}</p>
      <p className="notice">{t("Yksi työkaluriippumaton toteutusprompti toimii Copilotissa, Claudessa tai muussa palvelussa. Ratkaisukokonaisuuden parantaminen ChatGPT API:lla ennen vientiä on jatkokehitystä, ei vielä käytössä. Pelkkä API-avaimen lisääminen ei aktivoi tätä tulevaa toimintoa.")}</p>
      <label>{t("Promptin tai suunnitelman tarkennukset")}<textarea rows={3} maxLength={5000} value={draftRefinement}
        placeholder={t("Esim. rajaa ensimmäinen pilotti ilman integraatioita; käytä nykyistä CRM:ää; keskity prosessimuutokseen.")}
        onChange={(event) => setDraftRefinement(event.target.value)} /></label>
      <FieldSuggestions key={`${candidate.id}/${target}`} candidateId={candidate.id} outputType={target}
        fields={[{ field: "refinement", value: draftRefinement, fill: setDraftRefinement }]} />
      <button className="button-secondary" onClick={() => { onRefinementChange(draftRefinement); setNotice(t("Tarkennettu luonnos on koottu paikallisesti. Tarkennukset tallentuvat myös hyväksyttävään toimitukseen.")); }}>{t("Koosta tarkennettu luonnos")}</button>
      <div className="flex flex-wrap gap-2">
        <button className={target === "prompt" ? "button-primary" : "button-secondary"} onClick={() => { setTarget("prompt"); setNotice(null); }}>{t("Toteutusprompti")}</button>
        <button className={target === "plan" ? "button-primary" : "button-secondary"} onClick={() => { setTarget("plan"); setNotice(null); }}>{t("Toteutussuunnitelma")}</button>
        <button className="button-secondary" disabled={!prompt} onClick={() => void copy()}>{t("Kopioi prompti")}</button>
        <button className="button-secondary" disabled={!prompt} onClick={download}>{target === "plan" ? t("Lataa suunnitelma") : t("Lataa prompti")}</button>
      </div>
      <label>{t("Toteutusprompti")}<textarea value={prompt} readOnly rows={16} aria-label={t("Toteutusprompti")} /></label>
    </div>}
    {view === "artifacts" && <div className="mt-5">{candidate.is_selected
      ? <Artifacts id={project.id} files={workspace.artifacts} activeDeliveryId={project.active_delivery_id}
        awaitingDelivery={workspace.iteration?.status === "ACT" && !project.active_delivery_id} />
      : <p className="notice">{t("Tälle kandidaatille ei ole toteutusartefakteja. Hyväksy se ensin tai valitse jo hyväksytty ratkaisu.")}</p>}</div>}
    {error && <p className="error-message mt-4" role="alert">{error}</p>}
    {notice && <p className="notice mt-4" role="status">{notice}</p>}
  </section>;
}
