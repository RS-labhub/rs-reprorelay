"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ApprovalQueue, ApprovalQueueUnavailable } from "./approval-queue";
import type { VisibleMembership } from "./types";

class QueueBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <ApprovalQueueUnavailable /> : this.props.children; }
}

export function ConnectedQueue({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  return <QueueBoundary key={`${membership.team._id}:${membership.role}`}><QueueData membership={membership} onNavigationLockChange={onNavigationLockChange} /></QueueBoundary>;
}

function QueueData({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  const result = useQuery_experimental({ query: api.runs.queue, args: { teamId: membership.team._id }, throwOnError: false });
  const approve = useMutation(api.runs.approve);
  const cancel = useMutation(api.runs.cancel);
  if (result.status === "error") return <ApprovalQueueUnavailable />;
  return <ApprovalQueue membership={membership} data={result.status === "success" ? result.data : undefined} onNavigationLockChange={onNavigationLockChange} actions={{ approve: (runId, approveVideo) => approve({ runId, ...(approveVideo ? { approveVideo } : {}) }), cancel: (runId) => cancel({ runId }) }} />;
}
