import { httpRouter } from "convex/server";
import { handle } from "./artifactHttp";

const http = httpRouter();
for (const operation of ["context", "upload", "status"]) http.route({ path: `/worker-artifacts/${operation}`, method: "POST", handler: handle });
export default http;
