"use client";

import { createContext, useContext } from "react";
import type { Id } from "../../../convex/_generated/dataModel";

export type RecordNavigation = {
  reportId?: Id<"reports">;
  runId?: Id<"runs">;
  newReport: boolean;
  locked: boolean;
  openReport: (id?: Id<"reports">) => void;
  openNewReport: () => void;
  openRun: (id?: Id<"runs">) => void;
  openQueue: (id?: Id<"runs">) => void;
};

export const RecordNavigationContext = createContext<RecordNavigation | undefined>(undefined);
export const useRecordNavigation = () => useContext(RecordNavigationContext);
