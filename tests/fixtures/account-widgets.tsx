import { AccountShell } from "../../src/app/account/shell";
import { AccountWidget } from "../../src/app/account/widgets";
import { AccountSessionGuard } from "../../src/components/account-session-guard";
import { readTheme } from "../../src/lib/ui/theme";
import { AccountAvatarProvider } from "../../src/components/account-avatar";

// Unsigned fixture claims only, never accepted by an application backend.
async function authorize() {
  const now = Math.floor(Date.now() / 1000);
  return `e30.${btoa(JSON.stringify({ sid: "synthetic_session_001", sub: "user_synthetic", auth_time: now, exp: now + 3600 }))}.synthetic`;
}

export function AccountWidgetsFixture() {
  return <AccountSessionGuard sessionId="synthetic_session_001">
    <AccountAvatarProvider names={{ firstName: "Synthetic", lastName: "Developer" }} sessionId="synthetic_session_001">
    <AccountShell accountName="Synthetic Developer" memberships={[]}>
      {section => <AccountWidget section={section} appearance={readTheme()} authorize={authorize} />}
    </AccountShell>
    </AccountAvatarProvider>
  </AccountSessionGuard>;
}
