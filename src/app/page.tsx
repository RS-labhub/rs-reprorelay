import { withAuth } from "@workos-inc/authkit-nextjs";
import { AppMark } from "@/components/ui/app-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Icon } from "@/components/ui/icon";
import { authConfigured } from "@/lib/config";
import Walkthrough from "./walkthrough";
import s from "./home.module.css";

export const metadata = {
  title: "R's ReproRelay | Reproduce UI bugs together",
  description: "Turn a bug report into a reviewed browser replay and compare the results after a fix.",
};

function Brand() {
  return <a className={s.brand} href="#intro" aria-label="R's ReproRelay"><AppMark size={36} />&apos;s ReproRelay</a>;
}

export default async function Home() {
  const signedIn = authConfigured() && Boolean((await withAuth()).user);
  const entry = <a className={s.primary} href={signedIn ? "/app" : "/sign-in"}>{signedIn ? "Open workspace" : "Sign in"}</a>;
  const join = <a className={s.secondary} href="/join">Join a team</a>;
  const signup = !signedIn && <a className={s.secondary} href="/sign-up">Sign up</a>;
  return <main className={s.home} id="intro">
    <header><div className={s.bar}>
      <Brand />
      <nav><a href="#flow">How it works</a><a href="#team">For teams</a><a href="#evidence">Evidence</a><a href="#verify">Verification</a></nav>
      <ThemeToggle />{join}{signup}{entry}
    </div></header>
    <section className={s.hero}>
      <h1>Report the bug.<br/><span>Replay it together.</span></h1>
      <p>Turn a UI bug into steps your team can review. Replay them in a browser, see which check failed, and test the fix against the same steps.</p>
      <div className={s.actions}>{entry}{signup}<a className={s.secondary} href="#flow">See how it works <Icon name="chevronDown" /></a></div>
    </section>
    <Walkthrough />
    <section className={s.end}><h2>Bring your team into the replay.</h2><div className={s.actions}>{entry}{join}</div></section>
    <footer><Brand /><a href="#intro">Back to top ↑</a></footer>
  </main>;
}
