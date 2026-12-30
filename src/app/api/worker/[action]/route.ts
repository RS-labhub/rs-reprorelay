import { guardWorkerRequest, handleWorkerCli, workerErrorResponse } from "../../../../lib/factory/worker-http";
import { localWorkerBroker } from "../../../../lib/integrations/worker-server";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    guardWorkerRequest(request, "cli");
    const action = new URL(request.url).pathname.split("/").at(-1) ?? "";
    return await handleWorkerCli(request, action, localWorkerBroker());
  } catch (error) { return workerErrorResponse(error); }
}
