import { Mastra } from "@mastra/core/mastra";
import { reproductionWorkflow } from "./workflows/reproduction";

export const mastra = new Mastra({ workflows: { reproductionWorkflow } });
