import { local, session, sync } from "../lib/runtime";
import { countQueued } from "../lib/sales";
import { confirm } from "./confirm";

/**
 * Signing out is refused while anything waits on this phone (design 7.10):
 * a sale the cashier saw complete must reach the server first.
 */
export async function signOut() {
  await sync();
  const waiting = await local(countQueued);
  if (waiting > 0) {
    await confirm({
      title: "Sync before you sign out",
      body: `${String(waiting)} ${waiting === 1 ? "sale is" : "sales are"} still only on this phone. Connect to the internet first.`,
      confirm: "OK",
      cancel: "Close",
    });
    return;
  }
  const sure = await confirm({
    title: "Sign out of Omari?",
    body: "You will need your phone number and password to sign in again.",
    confirm: "Sign out",
    cancel: "Stay signed in",
  });
  if (sure) await session.signOut();
}
