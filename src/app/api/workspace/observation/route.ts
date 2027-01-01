import { recordedObservationResponse } from "../../../../lib/integrations/observation-server";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return recordedObservationResponse(request);
}
