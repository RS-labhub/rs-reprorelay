import type { ReactNode } from "react";

// Adapted from Watermelon UI Card 8, MIT. See docs/licenses/Watermelon-MIT.txt.
// Keep the plain heading/body composition, without its sky tint or shadow.
export function TextPanel({ id, title, description, children, className = "", focusableHeading = false }: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  focusableHeading?: boolean;
}) {
  return (
    <section aria-labelledby={id} className={`text-panel ${className}`}>
      <header className="panel-heading">
        <h2 id={id} tabIndex={focusableHeading ? -1 : undefined}>{title}</h2>
        {description && <p>{description}</p>}
      </header>
      <div className="panel-content">{children}</div>
    </section>
  );
}
