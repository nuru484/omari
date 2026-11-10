import { session } from "../lib/runtime";
import { PhoneCodePassword } from "../ui/auth";

/** UI-SPEC 4.1 items 7 to 9. Signing up signs the phone in, which opens Home. */
export default function SignUp() {
  return (
    <PhoneCodePassword
      title="Create account"
      purpose="SIGN_UP"
      phoneHelp="We will text a code to this number. You will use the number to sign in."
      finishLabel="Create account"
      finish={(input) => session.signUp(input)}
    />
  );
}
