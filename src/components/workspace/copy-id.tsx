"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icon";

export function CopyTeamId({ value }: { value: string }) {
  const [feedback, setFeedback] = useState("");
  const [copying, setCopying] = useState(false);
  async function copy() {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Team ID copied.");
    } catch {
      setFeedback("Clipboard unavailable. Select the team ID above and copy it manually.");
    } finally {
      setCopying(false);
    }
  }
  return (
    <div className="identifier-block">
      <code className="technical-value">{value}</code>
      <button type="button" className="button button-secondary button-compact" onClick={copy} disabled={copying}>
        <Icon name={feedback === "Team ID copied." ? "check" : "copy"} />{copying ? "Copying team ID…" : "Copy team ID"}
      </button>
      <span role="status" className="copy-feedback">{feedback}</span>
    </div>
  );
}
