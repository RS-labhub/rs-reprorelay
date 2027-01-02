import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "../../../convex/_generated/api";
import type { WorkspaceLocation } from "@/lib/domain/workspace-location";
import type { RecordNavigation } from "./record-navigation";

export type Membership = FunctionReturnType<typeof api.teams.mine>[number];
export type VisibleMembership = Membership & { team: NonNullable<Membership["team"]> };
export type WorkspaceSection = WorkspaceLocation["section"];
export type TeamSection = Exclude<WorkspaceSection, "overview" | "factory" | "worker">;
export type FactoryDestination = "targets" | "reports" | "queue" | "worker" | "runs";
export type SettingsSection = Extract<TeamSection, "access" | "targets" | "billing">;
export type SpendingData = FunctionReturnType<typeof api.runs.spending>;
export type SpendingHistoryData = FunctionReturnType<typeof api.runs.spendingHistory>;
export type TeamMembers = FunctionReturnType<typeof api.teams.members>;
export type TeamTargets = FunctionReturnType<typeof api.targets.list>;
export type TeamReports = FunctionReturnType<typeof api.reports.list>;
export type ReportDetailData = FunctionReturnType<typeof api.reports.get>;
export type ApprovalQueueData = FunctionReturnType<typeof api.runs.queue>;
export type ApprovalQueueEntry = ApprovalQueueData["awaiting"][number];
export type RunHistoryData = FunctionReturnType<typeof api.runs.history>;
export type RunInspectionData = FunctionReturnType<typeof api.runs.inspect>;
export type NotificationData = FunctionReturnType<typeof api.notifications.list>;
export type EvidenceListData = FunctionReturnType<typeof api.evidence.list>;
export type EvidenceEntry = EvidenceListData["entries"][number];
export type EvidenceBytes = FunctionReturnType<typeof api.evidence.read>;
export type ProposalListData = FunctionReturnType<typeof api.proposals.forRun>;
export type ProposalDetailData = FunctionReturnType<typeof api.proposals.inspect>;
export type ProposalEntry = ProposalListData["entries"][number];
export type VerificationData = FunctionReturnType<typeof api.verification.context>;
export type ReadState<T> = { kind: "loading" } | { kind: "error" } | { kind: "ready"; data: T };
export type WorkspaceState =
  | { kind: "loading" }
  | { kind: "signed_out" }
  | { kind: "unavailable" }
  | { kind: "error" }
  | { kind: "ready"; memberships: Membership[] };

export type WorkspaceScreenProps = {
  state: WorkspaceState;
  accountName?: string;
  currentSubject?: string;
  initialLocation?: WorkspaceLocation;
  createTeam?: (name: string) => Promise<string>;
  renameTeam?: (args: FunctionArgs<typeof api.teams.rename>) => Promise<unknown>;
  renderSettings?: (membership: VisibleMembership, section: TeamSection, onNavigationLockChange: (locked: boolean) => void) => ReactNode;
  renderOverview?: (membership: VisibleMembership, navigation: RecordNavigation, openTargets: () => void, openBilling: () => void) => ReactNode;
  renderFactory?: (membership: VisibleMembership, navigation: RecordNavigation, openSection: (section: FactoryDestination) => void) => ReactNode;
  renderNotifications?: (membership: VisibleMembership, onNavigationLockChange: (locked: boolean) => void) => ReactNode;
  renderSearch?: (membership: VisibleMembership, query: string, onDone: () => void) => ReactNode;
  initialWorkerRequestId?: string;
  renderWorker?: (memberships: VisibleMembership[], onNavigationLockChange: (locked: boolean) => void) => ReactNode;
};
