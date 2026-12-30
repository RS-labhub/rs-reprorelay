"use client";

import { WorkspaceScreen } from "@/components/workspace/workspace-screen";

export default function WorkspaceError() {
  return <WorkspaceScreen state={{ kind: "error" }} />;
}
