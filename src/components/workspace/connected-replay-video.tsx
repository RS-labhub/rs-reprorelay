"use client";

import { useConvexConnectionState, useMutation, useQuery_experimental } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { ReplayVideoSection } from "./replay-video";
import type { EvidenceAction } from "./evidence-section";
import type { VisibleMembership } from "./types";

export function ConnectedReplayVideo({ membership, runId, action }: { membership: VisibleMembership; runId: Id<"runs">; action: EvidenceAction }) {
  const teamId = membership.team._id;
  const connection = useConvexConnectionState();
  const [checkedAt] = useState(() => Date.now());
  const result = useQuery_experimental({ query: api.replayVideos.forRun, args: { teamId, runId, checkedAt }, throwOnError: false });
  const open = useMutation(api.replayVideos.open);
  const beginReview = useMutation(api.replayVideos.beginReview);
  const share = useMutation(api.replayVideos.reviewAndShare);
  const remove = useMutation(api.replayVideos.remove);
  const videoId = result.status === "success" ? result.data.entry?.videoId : undefined;
  const key = () => { if (!videoId) throw new Error("VIDEO_UNAVAILABLE"); return { teamId, videoId }; };
  return <ReplayVideoSection key={`${teamId}:${membership.role}:${runId}`} membership={membership} runId={runId} action={action} connected={connection.isWebSocketConnected} state={result.status === "success" ? { kind: "ready", data: result.data } : { kind: result.status === "error" ? "error" : "loading" }} actions={{ open: () => open(key()), beginReview: () => beginReview(key()), share: digest => share({ ...key(), digest, reviewedEntireClip: true, reviewedForSensitiveData: true, shareWithTeam: true }), remove: () => remove(key()) }} />;
}
