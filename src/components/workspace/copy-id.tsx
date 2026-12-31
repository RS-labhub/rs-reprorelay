"use client";

import { useCopyFeedback } from "./use-copy-feedback";
import { Icon } from "@/components/ui/icon";

export function CopyTeamId({ value, compact = false }: { value: string; compact?: boolean }) {
  const clipboard = useCopyFeedback();
  const copied = Boolean(clipboard.copied);
  const feedback = copied ? "Team ID copied." : clipboard.failed ? "Clipboard unavailable. Select the team ID and copy it manually." : "";
  const copy = () => clipboard.copy(value, "value");
  return (
    <div className={compact ? "compact-team-id" : "identifier-block"}>
      <button type="button" className={compact ? "copy-value" : "copy-value team-id-action"} onClick={copy} aria-label="Copy team ID" title="Copy team ID" data-copied={copied}>
        <code className={compact ? undefined : "technical-value"}>{value}</code><Icon name={copied ? "check" : "copy"} />
      </button>
      <span role="status" className={copied ? "sr-only" : "copy-feedback"}>{feedback}</span>
    </div>
  );
}
