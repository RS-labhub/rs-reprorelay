import type { ComponentProps } from "react";

// Slide variant adapted from Vengeance UI, MIT. See docs/licenses/VengeanceUI-MIT.txt.
// Plain anchors intentionally avoid prefetching authentication actions.
export function LineHoverLink({ className = "", ...props }: ComponentProps<"a">) {
  return <a className={`line-hover-link ${className}`} {...props} />;
}
