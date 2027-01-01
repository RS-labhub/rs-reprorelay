import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("expire private screenshots", { minutes: 15 }, internal.evidenceRetention.purge, {});
crons.interval("expire owned screenshot files", { minutes: 15 }, internal.evidenceRetention.purgeFiles, {});
export default crons;
