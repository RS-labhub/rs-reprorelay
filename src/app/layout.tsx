import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./workspace.css";
import { themeBootstrap } from "@/lib/ui/theme";

export const metadata: Metadata = {
  title: "Workspace | R's ReproRelay",
  description: "A precise, evidence-first workspace for controlled bug reproduction.",
  robots: { index: false, follow: false },
  icons: { icon: { url: "/reprorelay-mark.svg", type: "image/svg+xml" } },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head><body>{children}</body></html>;
}
