import { AccountPage, type AccountProps } from "../auth/account-page";

export const metadata = { title: "Create account | R's ReproRelay" };

export default function SignUp(props: AccountProps) {
  return <AccountPage {...props} mode="sign-up" />;
}
