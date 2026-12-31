"use client";

import { useEffect, useRef, useState } from "react";

// Only the most recent clipboard request can publish feedback in this tab.
let dismiss: (() => void) | undefined;

export function useCopyFeedback<Key extends string = "value">() {
  const [result, setResult] = useState<{ copied?: Key; failed?: Key }>({});
  const active = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => active.current?.(), []);

  async function copy(value: string, key: Key) {
    dismiss?.();
    let timer: number | undefined;
    function clear() {
      window.clearTimeout(timer);
      setResult({});
      dismiss = active.current = undefined;
    }
    dismiss = active.current = clear;
    try {
      await navigator.clipboard.writeText(value);
      if (dismiss !== clear) return;
      setResult({ copied: key });
      timer = window.setTimeout(clear, 2000);
    } catch {
      if (dismiss === clear) setResult({ failed: key });
    }
  }
  return { ...result, copy, reset: () => active.current?.() };
}
