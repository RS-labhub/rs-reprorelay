import { createContext } from "react";

// Reuse the shell's navigation locks and selected membership for report setup.
export const OpenTargetsContext = createContext<(() => void) | undefined>(undefined);
