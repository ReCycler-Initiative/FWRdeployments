import { z } from "zod";
import { apiResponse, ApiError, jsonBody, projectId, requireSameOrigin, type ProjectRoute } from "@/lib/api";
import { activeIteration, continueCycle, transaction } from "@/lib/db";
import { iterationSchema, uuid } from "@/lib/types";

export async function POST(request: Request, context: ProjectRoute) {
  return apiResponse(async () => {
    requireSameOrigin(request);
    const id = await projectId(context);
    const input = await jsonBody(request, z.object({
      candidate_id: uuid,
      expected_iteration_id: uuid,
      replace: z.object({ expected_revision: z.number().int().nonnegative(), expected_delivery_id: uuid.nullable() }).optional(),
      decision_rationale: z.string().trim().min(1).max(5000),
      hypothesis: z.string().trim().min(1).max(5000),
    }));
    const decision = await transaction(async (client) => {
      const project = (await client.query("SELECT status,active_delivery_id FROM projects WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!project) throw new ApiError(404, "Projektia ei löytynyt.");
      if (!["CANDIDATES_READY", "READY_FOR_REVIEW"].includes(project.status)) {
        throw new ApiError(409, "Päätös edellyttää valmiita ja ajantasaisia ratkaisuehdotuksia.");
      }
      let iteration = await activeIteration(client, id);
      if (!iteration && input.replace) {
        const latest = (await client.query(
          "SELECT * FROM ooda_iterations WHERE project_id=$1 ORDER BY iteration_number DESC LIMIT 1", [id],
        )).rows[0];
        if (latest) iteration = iterationSchema.parse(latest);
      }
      if (!iteration || iteration.id !== input.expected_iteration_id) {
        throw new ApiError(409, "Päätöskierros on muuttunut. Päivitä työtila ja tarkista valinta.");
      }
      if (input.replace) {
        if (!iteration.decided_at || iteration.selected_solution_id === input.candidate_id ||
            input.replace.expected_revision !== iteration.decision_history.length ||
            input.replace.expected_delivery_id !== project.active_delivery_id) {
          throw new ApiError(409, "Päätöskierros on muuttunut. Päivitä työtila ja tarkista valinta.");
        }
      } else if (iteration.decided_at) throw new ApiError(409, "Päätös on jo vahvistettu. Valitse Vaihda ratkaisua.");
      const candidate = (await client.query(
        "SELECT id FROM solution_candidates WHERE id=$1 AND project_id=$2 AND iteration_id=$3 AND NOT is_superseded",
        [input.candidate_id, id, iteration.id],
      )).rows[0];
      if (!candidate) throw new ApiError(409, "Valitse tämän kierroksen ajantasainen ratkaisuehdotus.");
      const candidateId = input.replace ? (await continueCycle(client, id, "solution")).get(candidate.id) : candidate.id;
      if (!candidateId) throw new ApiError(409, "Valitse tämän kierroksen ajantasainen ratkaisuehdotus.");
      const updated = await client.query(
        `UPDATE ooda_iterations SET status='ACT',selected_solution_id=$2,decision_rationale=$3,
         hypothesis=$4,decided_at=now() WHERE project_id=$1 AND status <> 'COMPLETED' RETURNING *`,
        [id, candidateId, input.decision_rationale, input.hypothesis],
      );
      await client.query("UPDATE solution_candidates SET is_selected=false WHERE project_id=$1 AND is_selected", [id]);
      await client.query("UPDATE solution_candidates SET is_selected=true WHERE id=$1", [candidateId]);
      await client.query(
        `UPDATE projects SET status='CANDIDATES_READY',active_delivery_id=NULL,
         delivery_mode=NULL,delivery_generation_mode=NULL WHERE id=$1`, [id],
      );
      return iterationSchema.parse(updated.rows[0]);
    });
    return Response.json(decision, { status: 201 });
  });
}
