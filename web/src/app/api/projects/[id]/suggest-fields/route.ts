import { z } from "zod";
import { apiResponse, callWorker, jsonBody, projectId, requireSameOrigin, type ProjectRoute } from "@/lib/api";
import { suggestionField, suggestionsSchema, uuid } from "@/lib/types";

export async function POST(request: Request, context: ProjectRoute) {
  return apiResponse(async () => {
    requireSameOrigin(request);
    const id = await projectId(context);
    const body = await jsonBody(request, z.object({
      fields: z.array(suggestionField).min(1).max(8), candidate_id: uuid.optional(), output_type: z.string().max(40).optional(),
    }).strict());
    const response = await callWorker(id, "suggest-fields", body);
    return Response.json(suggestionsSchema.parse(await response.json()));
  });
}
