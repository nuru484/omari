import { router } from "expo-router";

import { session } from "../lib/runtime";
import { PhoneCodePassword } from "../ui/auth";
import { toast } from "../ui/toast";

/**
 * UI-SPEC 4.1 item 11. A reset signs the person out everywhere, so it ends
 * on Sign in with the new password.
 */
export default function ResetPassword() {
  return (
    <PhoneCodePassword
      title="Reset password"
      purpose="PASSWORD_RESET"
      phoneHelp="We will text a code to this number if it has an Omari account."
      finishLabel="Change password"
      finish={async (input) => {
        await session.resetPassword(input);
        toast("Password changed. Sign in with your new password.");
        router.replace("/sign-in");
      }}
    />
  );
}
