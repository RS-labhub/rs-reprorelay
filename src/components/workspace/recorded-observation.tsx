"use client";

import { useEffect, useState } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { observationMemberSchema, observationSnapshot, observationRecordSnapshot, observationViewSchema, type ObservationView, type ObservationResponse } from "@/lib/domain/recorded-observation";
import { observationLabels } from "@/lib/domain/run-inspection";
import { readRecordedObservation, validateObservationResponse } from "@/lib/ui/recorded-observation";
import type { RunInspectionData, VisibleMembership } from "./types";

const unavailable = "Recorded summary unavailable. The saved run outcome is unchanged. Check your connection and sign-in, then reload.";

export function ConnectedRecordedObservation({ membership, run }: { membership: VisibleMembership; run: RunInspectionData["run"] }) {
  const members = useQuery_experimental({ query: api.teams.members, args: { teamId: membership.team._id }, throwOnError: false });
  const record = useQuery_experimental({ query: api.runs.get, args: { runId: run.runId }, throwOnError: false });
  const parsed = observationViewSchema.safeParse(run);
  const parsedMembers = members.status === "success" ? observationMemberSchema.array().max(100).safeParse(members.data) : undefined;
  if (!parsed.success || parsed.data.teamId !== membership.team._id || !parsedMembers?.success || parsedMembers.data.some(member => member.teamId !== membership.team._id)) return <p className="supporting" role="status">{unavailable}</p>;
  const roster = parsedMembers.data.map(member => ({ id: member._id, createdAt: member._creationTime, subject: member.subject, role: member.role }));
  let recordSource: string;
  try { if (record.status !== "success" || record.data._id !== run.runId || record.data.teamId !== membership.team._id) throw new Error(); recordSource = observationRecordSnapshot(record.data); }
  catch { return <p className="supporting" role="status">{unavailable}</p>; }
  const context = JSON.stringify([observationSnapshot(parsed.data), recordSource, membership.team, membership.role, roster]);
  return <RecordedObservation key={context} view={parsed.data} recordSource={recordSource} role={membership.role} roster={roster} />;
}

function RecordedObservation({ view, recordSource, role, roster }: { view: ObservationView; recordSource: string; role: VisibleMembership["role"]; roster: { id: string; role: string }[] }) {
  const [source] = useState({ view, recordSource, role, roster });
  const [result, setResult] = useState<ObservationResponse | "unavailable">();
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void readRecordedObservation({ teamId: source.view.teamId, runId: source.view.runId }, controller.signal).then(output => {
      const response = validateObservationResponse(source.view, source.recordSource, output);
      if (!source.roster.some(member => member.id === response.membershipId && member.role === source.role)) throw new Error();
      if (active && !controller.signal.aborted) setResult(response);
    }).catch(() => { if (active && !controller.signal.aborted) setResult("unavailable"); });
    return () => { active = false; controller.abort(); };
    // The keyed parent freezes this request's exact record and access context.
  }, [source]);
  return <p className="supporting" role="status">{result === "unavailable" ? unavailable : !result ? "Summarizing recorded observations..." : result.summary.status === "completed" ? `Recorded summary: ${result.summary.passedCount} of ${result.summary.assertionCount} assertions passed; ${result.summary.failedCount} mismatched.` : `Recorded summary: ${observationLabels[result.summary.observation]}. Complete assertion results are unavailable.`}</p>;
}
