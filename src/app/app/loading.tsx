import { WorkspaceScreen } from "@/components/workspace/workspace-screen";

export default function WorkspaceLoading() {
  return <WorkspaceScreen state={{ kind: "loading" }} />;
}
