import { rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { apiResponse, ApiError, jsonBody, projectId, requireSameOrigin, type ProjectRoute } from "@/lib/api";
import { continueCycle, getWorkspace, transaction } from "@/lib/db";
import { createProjectSchema, projectSchema } from "@/lib/types";
import { listArtifacts, projectMedia } from "@/lib/media";
import { getAiCapabilities } from "@/lib/ai-capabilities";

export async function GET(_request: Request, context: ProjectRoute) {
  return apiResponse(async () => {
    const id = await projectId(context);
    const workspace = await getWorkspace(id);
    if (!workspace) throw new ApiError(404, "Projektia ei löytynyt.");
    const [artifacts, ai] = await Promise.all([listArtifacts(id), getAiCapabilities()]);
    return Response.json({ ...workspace, artifacts, ai }, {
      headers: { "Cache-Control": "no-store" },
    });
  });
}

export async function PATCH(request: Request, context: ProjectRoute) {
  return apiResponse(async () => {
    requireSameOrigin(request);
    const id = await projectId(context);
    const input = await jsonBody(request, z.union([
      createProjectSchema.extend({ expected: projectSchema.pick({ title: true, description: true, language: true, target_systems: true }) }).strict(),
      createProjectSchema.pick({ description: true }).extend({ expected_description: z.string().nullable() }).strict(),
    ]));
    const updated = await transaction(async (client) => {
      const current = (await client.query("SELECT * FROM projects WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!current) throw new ApiError(404, "Projektia ei löytynyt.");
      const old = projectSchema.parse(current);
      if ("expected" in input ? (input.expected.description !== old.description || input.expected.title !== old.title
        || input.expected.language !== old.language || JSON.stringify(input.expected.target_systems) !== JSON.stringify(old.target_systems))
        : input.expected_description !== old.description) {
        throw new ApiError(409, "Projektin tietoja on muutettu muualla. Peruuta ja avaa tiedot uudelleen.");
      }
      const next = { ...old, ...input };
      const changedGoal = old.description !== next.description || JSON.stringify(old.target_systems) !== JSON.stringify(next.target_systems);
      if (!changedGoal && next.title === old.title && next.language === old.language) return old;
      if (old.status === "BUILDING" || (await client.query("SELECT 1 FROM sessions WHERE project_id=$1 AND pain_points_json->>'status'='running'", [id])).rowCount) {
        throw new ApiError(409, "Aineistoa ei voi lisätä analyysin tai agenttityön aikana.");
      }
      if (changedGoal) await continueCycle(client, id, "goal");
      return projectSchema.parse((await client.query(
        "UPDATE projects SET title=$2,description=$3,language=$4,target_systems=$5::jsonb,updated_at=now() WHERE id=$1 RETURNING *",
        [id, next.title, next.description, next.language, JSON.stringify(next.target_systems)],
      )).rows[0]);
    });
    revalidatePath("/");
    return Response.json(updated);
  });
}

export async function DELETE(request: Request, context: ProjectRoute) {
  return apiResponse(async () => {
    requireSameOrigin(request);
    const id = await projectId(context);
    await jsonBody(request, z.object({
      confirmed: z.literal(true, { error: "Projektin poisto on vahvistettava." }),
    }));
    await transaction(async (client) => {
      const project = await client.query("SELECT status, active_delivery_id FROM projects WHERE id=$1 FOR UPDATE", [id]);
      if (!project.rows[0]) throw new ApiError(404, "Projektia ei löytynyt.");
      const activity = await client.query(
        `SELECT EXISTS (SELECT 1 FROM sessions WHERE project_id=$1 AND pain_points_json->>'status'='running')
          OR EXISTS (SELECT 1 FROM agent_tasks WHERE project_id=$1 AND status IN ('pending','running')) AS active,
          EXISTS (SELECT 1 FROM agent_tasks WHERE project_id=$1 AND status='failed'
            AND delivery_id IS NOT DISTINCT FROM $2::uuid) AS failed`,
        [id, project.rows[0].active_delivery_id],
      );
      if (activity.rows[0].active || (project.rows[0].status === "BUILDING" && !activity.rows[0].failed)) {
        throw new ApiError(409, "Projektia ei voi poistaa analyysin tai agenttityön aikana. Odota työn valmistumista.");
      }
      await client.query("DELETE FROM projects WHERE id=$1", [id]);
      // File errors roll back the database deletion, allowing an explicit retry.
      await rm(path.resolve(projectMedia(id)), { recursive: true, force: true });
    });
    return Response.json({ deleted: true });
  });
}
