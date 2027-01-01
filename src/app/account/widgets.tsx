"use client";

import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { WorkOsWidgets, UserProfile, UserSecurity, UserSessions } from "@workos-inc/widgets";
import { createAccountWidgetClient } from "@/lib/ui/account-widget-client";
import { ProfilePictureEditor } from "@/components/account-avatar";
import "@radix-ui/themes/styles.css";
import "@workos-inc/widgets/styles.css";
import "./widgets.css";

const sections = { Profile: UserProfile, Security: UserSecurity, Sessions: UserSessions };

export function AccountWidget({ section, authorize, appearance }: { section: keyof typeof sections; authorize: () => Promise<string>; appearance: "light" | "dark" }) {
  const [queryClient] = useState(createAccountWidgetClient);
  useEffect(() => () => { queryClient.clear(); }, [queryClient]);
  const Widget = sections[section];
  return <>{section === "Profile" && <ProfilePictureEditor />}<QueryClientProvider client={queryClient}><WorkOsWidgets queryClient={queryClient} theme={{ appearance, accentColor: "gray", grayColor: "gray", fontFamily: "var(--font-body)" }} elements={{ primaryButton: { highContrast: true } }}>
    <Widget authToken={authorize} />
  </WorkOsWidgets></QueryClientProvider></>;
}
