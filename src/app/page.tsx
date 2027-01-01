import { withAuth } from "@workos-inc/authkit-nextjs";
import { AppMark } from "@/components/ui/app-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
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
    <Walkthrough signedIn={signedIn} />
    <footer><Brand /><a href="#intro">Back to top ↑</a></footer>
  </main>;
}
