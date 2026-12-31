import { AccountPage, type AccountProps } from "../auth/account-page";

export const metadata = { title: "Sign in | R's ReproRelay" };

export default function SignIn(props: AccountProps) {
  return <AccountPage {...props} mode="sign-in" />;
}
