import { withAuth } from "@workos-inc/authkit-nextjs";
import { AppMark } from "@/components/ui/app-mark";
import { Icon } from "@/components/ui/icon";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { SessionBoundary } from "@/components/session-boundary";
import { authConfigured } from "@/lib/config";
import { LineHoverLink } from "@/components/ui/line-hover-link";
import { AccountForm, AccountFormGroup } from "./form";
import { AuthPreview } from "./preview";
import s from "./account.module.css";

export type AccountProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function AccountPage({ mode, searchParams }: AccountProps & { mode: "sign-in" | "sign-up" }) {
  const query = await searchParams;
  const joining = query.from === "join";
  const signup = mode === "sign-up";
  const configured = authConfigured();
  const session = configured ? await withAuth().catch(() => null) : null;
  const user = session?.user;
  const start = `/auth/start?mode=${mode}${joining ? "&from=join" : ""}`;
  const step = query.step;
  const code = step === "verify" || step === "magic" || step === "totp";
  const reset = step === "reset" && !signup;
  const send = step === "send-code";
  const newPassword = step === "password" && !signup;
  const alternate = code || reset || send || newPassword;
  const backToForm = `/${mode}${joining ? "?from=join" : ""}`;
  const action = (method: string) => `${start}&method=${method}`;
  const errors = new Map([
    ["email", "Enter a valid email address."], ["name", "Enter your name."],
    ["password", signup || newPassword ? "Use a password with at least 8 characters." : "Enter your password."],
    ["credentials", signup ? "We couldn’t create your account. Check your details or try signing in." : "We couldn’t sign you in. Check your email and password or reset your password."],
    ["expired", "This request expired. Please start again."], ["code", "We couldn’t verify that code. Check the code or start again."],
    ["callback", "Sign-in didn’t finish. Start again to continue."],
    ["wait", "Wait a minute before requesting another code."],
    ["confirmation", "The passwords did not match. Enter them again."],
    ["reset", "We couldn't reset your password. Try a stronger password, or request a new reset link."],
  ]);
  const error = typeof query.error === "string" ? errors.get(query.error) ?? "We couldn’t complete your request. Please try again." : null;
  return <main className={s.page}>
    {user && <SessionBoundary />}
    <aside className={s.story}>
      <div className={s.brand}><AppMark size={34} /><span><span className="sr-only">R</span>&apos;s ReproRelay</span></div>
      <div className={s.intro}>
        <p>{joining ? "Join your team." : signup ? "Make the bug repeatable." : "Pick up where your team left off."}</p>
        <div className={s.storyDescription}>{signup ? "Write the steps and expected results, get a teammate’s approval, then review the recorded outcomes." : "Continue a report, review a plan, or inspect a recorded result in your workspace."}</div>
        <AuthPreview mode={mode} />
      </div>
      <footer className={s.creator}>Created by <a href="https://rohansrma.me" target="_blank" rel="noopener noreferrer">Rohan Sharma</a></footer>
    </aside>
    <div className={s.actions} role="region" aria-label="Account access">
      <header>
        <LineHoverLink className={s.backLink} href={joining ? "/join" : "/"}><Icon name="arrowLeft" />{joining ? "Back to invitation" : "Back to home"}</LineHoverLink>
        <a className={`${s.brand} ${s.mobileBrand}`} href={joining ? "/join" : "/"} aria-label={joining ? "R's ReproRelay, back to invitation" : "R's ReproRelay, home"}><AppMark size={28} /><span><span className="sr-only">R</span>&apos;s ReproRelay</span></a>
        <ThemeToggle />
      </header>
      <AccountFormGroup>
        <h1>{user ? "You’re signed in" : code ? step === "totp" ? "Two-step verification" : "Check your email" : newPassword ? "Choose a new password" : reset ? "Reset your password" : send ? "Email me a code" : signup ? "Create your account" : "Sign in"}</h1>
        {!session ? <p role="alert">Account access is unavailable. Try again later or contact your administrator.</p> : user ? <>
          <p>{user.email}</p>
          <a className="button button-primary" href={joining ? "/join" : "/app"}>{joining ? "Review invitation" : "Open workspace"}<Icon name="arrow" /></a>
          <AccountForm action="/sign-out" label="Sign out" />
        </> : <>
          <p>{code ? step === "totp" ? "Enter the six-digit code from your authenticator app." : "Enter the six-digit code sent to your email address." : newPassword ? "Use at least 8 characters and choose a password you haven't used before." : reset ? "Enter your email to request a password reset link." : send ? "Enter your email to receive a one-time code." : joining ? "After authentication, reopen your invitation or paste the code to review your role." : signup ? "Start a workspace or join a team by invitation." : "Continue to your team’s reports and replays."}</p>
          {error ? <p role="alert" id="account-error">{error}</p> : query.reset === "complete" ? <p role="status">Your password was reset. Sign in with your new password.</p> : query.resent === "1" ? <p role="status">Another code was requested. Check your inbox and use the latest code.</p> : query.reset === "sent" ? <p role="status">If your account is eligible, check your inbox for a reset link.</p> : query.signedOut === "1" ? <p role="status">You’re signed out on this browser.</p> : query.host === "changed" && <p role="status">Continue here to finish on the correct sign-in address.</p>}
          {alternate ? <>
            <AccountForm action={action(code ? step : newPassword ? "password" : reset ? "reset" : "send-code")} kind={code ? "code" : newPassword ? "new-password" : "address"} label={code ? "Verify code" : newPassword ? "Reset password" : reset ? "Send reset link" : "Send code"} />
            {(step === "verify" || step === "magic") && <div className={s.resend}><p>Didn&apos;t receive it? Allow a minute for delivery.</p><AccountForm action={action("resend")} label="Resend code" /></div>}
            <a className={s.alternate} href={backToForm}>Back to {mode}</a>
          </> : <>
            <div className={s.social}>
              <AccountForm action={action("google")} label="Continue with Google" provider="google" />
              <AccountForm action={action("github")} label="Continue with GitHub" provider="github" />
            </div>
            <div className={s.divider}>or continue with email</div>
            <AccountForm action={action("email")} kind={mode} invalid={query.error === "email"} label={signup ? "Sign up with email" : "Sign in with email"} />
            <div className={s.alternate}>
              <a href={`${backToForm}${joining ? "&" : "?"}step=send-code`}>Use an email code</a>
              {!signup && <a href={`${backToForm}${joining ? "&" : "?"}step=reset`}>Forgot password?</a>}
            </div>
          </>}
        </>}
        {!user && <footer>{signup ? "Already have an account?" : "New here?"} <a href={`/${signup ? "sign-in" : "sign-up"}${joining ? "?from=join" : ""}`}>{signup ? "Sign in" : "Create account"}</a></footer>}
      </AccountFormGroup>
    </div>
  </main>;
}
