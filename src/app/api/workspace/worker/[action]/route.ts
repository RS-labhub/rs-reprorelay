import { guardWorkerRequest, handleWorkerBrowser, workerErrorResponse } from "../../../../../lib/factory/worker-http";
import { currentWorkerSession, localWorkerBroker } from "../../../../../lib/integrations/worker-server";

export const runtime = "nodejs";

async function handle(request: Request): Promise<Response> {
  try {
    guardWorkerRequest(request, "browser");
    const action = new URL(request.url).pathname.split("/").at(-1) ?? "";
    return await handleWorkerBrowser(request, action, localWorkerBroker(), currentWorkerSession);
  } catch (error) { return workerErrorResponse(error); }
}

export const GET = handle;
export const POST = handle;
