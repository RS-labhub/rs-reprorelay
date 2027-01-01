import { Mastra } from "@mastra/core/mastra";
import { reproductionWorkflow } from "./workflows/reproduction";
import { recordedObservationWorkflow } from "./workflows/recorded-observation";

export const mastra = new Mastra({ workflows: { reproductionWorkflow, recordedObservationWorkflow }, logger: false });
