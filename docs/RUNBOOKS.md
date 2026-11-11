# Runbooks: Omari

What to do when something goes wrong (design 13.3). Each one says how you find out, what to do first, what to do next, and what to write down. The console is the web app under `/console`; "Settings", "Exceptions" and the rest are its pages. Commands run in `apps/api` unless they say otherwise.

Three rules hold in every one of them:

1. Omari never holds money. A payment is either with the customer, with the provider, or paid out to the business's wallet. Finding out which comes before anything else.
2. Nothing in a sale, a payment or the audit trail is edited by hand. A wrong record is corrected by a new one (a return, a refund, a resolved exception), so the history stays true.
3. Every action in the console asks for a reason. Write the incident's reference in it, so the trail can be read later.

Items marked **(9.0)** depend on the real hosts and accounts and are finished when the project deploys.

| Runbook | Rehearsed |
|---|---|
| 1. Provider outage | 11 Nov 2026, locally (`payments/pause.test.ts`) |
| 2. Unresolved payment | |
| 3. Wrong wallet paid | 11 Nov 2026, locally (`payments/settlement.test.ts`) |
| 4. Webhook backlog | |
| 5. SMS outage | |
| 6. Stolen device | |
| 7. Account takeover | |
| 8. Data breach | |
| 9. Database restore | 11 Nov 2026, locally (timings below) |
| 10. Forced app update | |
| 11. Merchant suspension | |

---

## 1. Provider outage

**You find out by:** the alerts "provider failing on a network" or "payments unanswered past 15 minutes", merchants reporting that customers get no prompt, or the provider's own status page.

**First:**

1. Confirm it is the provider and not Omari: `/ready` answers 200, and the API log shows "provider did not answer" on new payments.
2. If payments are failing on every network, pause mobile money: console, Settings, `pay.provider_paused`, set to 1. New payments stop within half a minute, on the phone, the payment page, the shop QR and USSD, each saying mobile money is unavailable. Cash and credit sales keep working. Payments already started run to their end.
3. If one network is failing, do not pause. Tell the affected merchants to take that network's customers by cash or another network.

**Then:**

4. Tell merchants by the agreed channel that mobile money is paused and cash and credit still work. Do not promise a time.
5. Payments started before the pause stay "Waiting" or "Checking". The worker keeps asking the provider about each one. Do not mark anything paid by hand, and tell merchants not to hand over goods for a payment that does not show Paid.
6. When the provider is back, set `pay.provider_paused` to 0. Watch the first payments complete.
7. Run a reconciliation (console, Reconciliation, Run now) and work the Exceptions queue: payments the provider took during the outage arrive as "Paid late" for the merchant to decide, or "Payment not answered" for an operator.

**Write down:** when it started and ended, when the pause went on and off, how many payments were waiting, and how each exception was closed.

## 2. Unresolved payment

**You find out by:** the alert "payments unanswered past 15 minutes", an exception titled "Payment not answered" (raised after `recon.unresolved_hours`, 24 by default), or a merchant asking whether a customer paid.

**First:**

1. Open the exception in the console. It shows the attempt, its reference at the provider, and everything the provider has said about it.
2. Look the reference up on the provider's dashboard. That is the truth about where the money is.

**Then, by what the provider shows:**

- **Succeeded:** the event was lost. The worker's next status check, or the next reconciliation, completes the sale by itself. If the sale has already run out of time it becomes "Paid late" and the merchant chooses: take it as payment, or refund the customer.
- **Failed or not found:** nothing was taken. Close the exception as "Checked: nothing to put right". The customer may pay again.
- **Still pending after a day:** ask the provider's support with the reference. Leave the exception open.

3. Never complete a sale by hand, and never tell a merchant a payment succeeded until the app shows Paid.

**Write down:** the provider's answer and the reference of any support ticket, in the exception's resolution note.

## 3. Wrong wallet paid

**What it is:** a payout reached a wallet that is not the business's: a number typed wrongly, a wallet change that should not have been approved, or a change made by someone who took over the owner's account.

**You find out by:** the merchant saying a payout did not arrive while the app shows "Paid out", or the notice of a wallet change reaching an owner who did not ask for one.

**First:**

1. Suspend the business (console, Businesses, the business, Suspend, with the reason). That stops new mobile money payments to the wrong wallet. Cash and credit recording stops on the phones too until it is lifted, so tell the owner by phone.
2. If a wallet change is still waiting or cooling (console, Wallet changes), reject it. A change that has not started has redirected nothing.
3. Open the business's audit trail (console, Audit, filter by the business) and find the wallet change: who asked, from which session, when it was approved and by which operator.

**Then:**

4. Work out what went to the wrong wallet. Each payment keeps the wallet it was started for, for good, so the list is exact: the payments made between the wallet starting and the suspension.
5. Call the provider with the payee code of the wrong wallet and ask them to hold any payout not yet sent and to recall what was sent. Whether a sent payout can be recalled is the provider's answer to give (design 8.2), not Omari's.
6. If the owner's account was taken over, follow runbook 7 before anything else is changed.
7. The owner asks for the right wallet again in the app: a fresh code, the code texted to the new number, an operator's review and the cooling period all apply as usual. A wallet is never edited: the right one is a new payee at the provider.
8. Reinstate the business (the same page) once the right wallet is in use.

**Why it cannot be undone inside Omari:** a wallet's payee at the provider is never changed after it is made, and a payment's destination is fixed when it starts. That is what stops a wallet change redirecting money already collected, and it means money already paid out is recovered through the provider and the wallet's holder, not by an edit.

**Write down:** the payments involved and their total, the provider's ticket, what was recovered, and who approved the change. If the change was approved against the checks, that is a finding for runbook 8's review.

## 4. Webhook backlog

**You find out by:** the alerts "provider events are not being processed" (events stored but failing to apply) or "provider events arriving late or not at all" (payments being found by asking the provider and not by its events).

**First:**

1. Decide which it is. Events arriving and failing: the API log has "provider event failed" with the event's id. Events not arriving: the provider's dashboard shows deliveries failing, or shows none sent.
2. Customers are not left waiting in either case: the worker asks the provider about every unfinished payment, from 30 seconds after it starts. Check the worker is running. If it is not, start it: that is the fix that matters most.

**Then:**

- **Arriving and failing:** every event is stored before anything acts on it, so nothing is lost. Fix the cause, and the worker applies the stored events itself, up to ten tries each. An event applied twice changes nothing. After ten tries an event stays stored for a person: once the cause is fixed, a reconciliation run settles what those events were about.
- **Not arriving:** check the webhook address at the provider, and that the API is reachable from outside. Ask the provider to resend. A resend is safe: an event is stored once by its id.
- **Many events with bad signatures** ("provider events with bad signatures"): someone is posting to the webhook address, or the provider's signing secret changed. Unsigned events change nothing. If real events are being refused, the secret in the environment is wrong: correct it and restart the API.

3. Run a reconciliation afterwards and work the Exceptions queue.

**Write down:** how long events were delayed, and how many payments were completed by a status check or by reconciliation.

## 5. SMS outage

**You find out by:** the alerts "sms provider failed over", "text messages failing" or "sms sends were interrupted", or people saying sign-in codes do not arrive.

**What it stops:** codes for sign-up, for a new phone or browser, for a password reset, and for confirming a sensitive action. Receipts, reminders and messages to customers wait or fail. **What it does not stop:** selling. A phone that is already signed in keeps working, and a phone or browser the person has used before signs in with the password alone.

**First:**

1. Check which provider is failing in the API and worker logs. With `SMS_PROVIDER=failover` the second provider is already carrying messages: check they arrive, and stop here.
2. With a single provider set, change `SMS_PROVIDER` to the other one and restart the API and the worker **(9.0: both providers' keys in the environment)**.

**Then:**

3. A message that fails gives its SMS credit back to the business in the same step. Nothing is owed to anyone.
4. Messages to customers that were sending stop where they are and can be sent again by the business. If both providers are down for long, tell merchants not to start messages to customers until it is over.
5. If a provider's balance ran out, top it up. The balance is seen on the provider's own account **(9.0)**.

**Write down:** which provider failed and for how long, and how many messages failed.

## 6. Stolen device

**A staff phone, reported by the owner or a manager:**

1. The owner or a manager removes the phone: web, Devices, the phone, Remove. From its next contact the phone can do nothing: its session is ended, and it wipes what it holds.
2. Sales the phone made and had not yet sent arrive as "held" when it next connects. A manager looks at each one (web, Needs attention) and accepts or rejects it. Nothing from a removed phone is applied without a person.
3. Reset the PIN of whoever used the phone (web, Staff, the member, Reset PIN), and have them change their password if they stayed signed in on it.
4. If the phone was the only one at a branch, register another: the member signs in on it and a manager approves it.

**The owner's own phone:**

5. The owner signs in on the web from a computer and removes the phone under Devices. Then, on a replacement phone, they reset their password in the app (Forgot password): the web cannot reset one. A password reset ends every session they have, everywhere.
6. If the SIM went with the phone, the thief can receive the owner's codes. Treat it as runbook 7 now, and have the owner get the number blocked and replaced by the network today.

**What a thief cannot do with the phone alone:** open the app's data without the PIN (the local store is encrypted), change the payout wallet (needs a fresh code, an operator and a cooling period), or see more than the role signed in on it could.

**Write down:** when the phone was lost and when it was removed, and the held sales and what was decided for each.

## 7. Account takeover

**What it is:** someone other than the person is signed in as them. The dangerous case is an owner, because an owner can ask for the payout wallet to change.

**You find out by:** the owner reporting a sign-in they did not make, a notice of a wallet change they did not ask for, a "refresh token reused" entry in the audit trail (a copied session, which Omari ends by itself), or a SIM swap reported by the owner.

**First, within minutes:**

1. Console, Wallet changes: reject any change waiting or cooling for the business. This is the step that protects money.
2. Suspend the business (console, Businesses, Suspend) until the owner is proven. Tell the owner by a channel that is not their Omari number if the SIM may be taken: in person, or a second number on file.
3. If the owner still controls their number: they reset their password in the app (Forgot password). That ends every session, the intruder's included. Then they remove any phone they do not recognise (web, Devices).

**If the intruder controls the number (SIM swap):**

4. The owner cannot win a race of codes. Keep the business suspended. The owner recovers the number from the network first.
5. The intruder's sessions are ended by the technical owner in the database, as `omari_owner`, until the console has an action for it:

   ```sql
   UPDATE device_session SET revoked_at = now(), revoked_reason = 'OPERATOR' WHERE person_id = '<id>' AND revoked_at IS NULL;
   UPDATE web_session SET revoked_at = now() WHERE person_id = '<id>' AND revoked_at IS NULL;
   ```

   This ends sessions and does not stop a new sign-in by someone who holds the number. Only recovering the number does. **Open decision:** a console action that ends a person's sessions and blocks their sign-in until an operator lifts it does not exist. It is the missing tool for this runbook.

**Then:**

6. Read the business's audit trail from the first suspect sign-in: wallet requests, staff added or changed, phones approved, the customer list exported, refunds and returns. Undo each through the app (remove the staff member, remove the phone). If the customer list was exported, it is a data breach: runbook 8.
7. Reinstate the business when the owner is proven and their number is theirs again.

**An operator's account:** another operator with "Manage operators" sets it to inactive (console, Operators). That ends its sessions at the next request. Then read the audit trail for everything it did, and treat it as runbook 8.

**Write down:** the first suspect action, every action undone, and how the owner was proven.

## 8. Data breach

**What it is:** personal data reached someone who should not have it: customers' names and numbers, Ghana Card numbers, verification documents, or anything that identifies a person.

**First, contain it. Which of these applies depends on what leaked:**

| What leaked | Do this |
|---|---|
| A person's or operator's account | Runbook 7 |
| `AUTH_SECRET` | Replace it and restart the API. Everyone is signed out and signs in again |
| The database, or a backup of it | Change the four database roles' passwords (`prisma/roles.sql` sets them). Ghana Card numbers in it are sealed and unreadable without `FIELD_ENCRYPTION_KEY`; phone numbers and names are readable |
| `FIELD_ENCRYPTION_KEY` and the database together | Ghana Card numbers are exposed. There is no tool to re-seal under a new key: it is written when it is needed, by the technical owner |
| The provider's or an SMS provider's keys | Rotate them at the provider, replace them in the environment, restart **(9.0)** |
| The file storage | Rotate its keys **(9.0)** |

**Then:**

1. Establish what was taken, whose, and over what period, from the audit trail (console, Audit: every view of a verification document, every reveal of a Ghana Card number and every export of a customer list is in it) and from the hosts' own access logs **(9.0)**.
2. The client decides on notification with its lawyer. Ghana's Data Protection Act, 2012 requires the data controller to notify the Data Protection Commission and the people affected as soon as reasonably practicable after discovery (LEGAL-VERIFY the current wording and who the controller is for merchants' customer data, design 1.8).
3. For customer data held by a business, the business is told too: they are its customers.

**Do not:** delete logs or records to tidy up, and do not restore over the live database. Evidence first.

**Write down:** a timeline, what was taken and whose, what was contained and when, who was notified and when. Keep it with the client.

## 9. Database restore

**When:** the database is lost or damaged, or a change destroyed data that cannot be put back by the app.

**What a backup is:** `bash scripts/backup.sh <folder>` writes the whole database, read as the role `omari_backup`, and the private files, each with a checksum. Only `omari_backup` can take one: row-level security is forced on the schema's owner too, so a dump taken as any other role fails or is incomplete. **Without `FIELD_ENCRYPTION_KEY` a restored database cannot show a Ghana Card number: the key is kept apart from the backups, and a restore needs both.** In production the first choice is the host's point-in-time recovery to a moment before the damage, and the nightly dump is the second **(9.0: both set up and each rehearsed there)**.

**To restore:**

1. Stop the API and the worker, so nothing writes while you work. Phones keep selling for cash offline and send their sales when the API is back.
2. Never restore over the damaged database. Restore beside it:

   ```bash
   psql -d postgres -f prisma/roles.sql -v owner_password=... -v app_password=... -v ops_password=... -v backup_password=...   # a new cluster only
   createdb -O omari_owner omari_restored
   pg_restore --dbname=omari_restored --exit-on-error --jobs=4 omari-<stamp>.dump
   ```

3. Prove it before using it: `bash scripts/restore-check.sh omari-<stamp>.dump` does the same restore into a database of its own and checks that every table has its rows, every migration is there, row-level security is still forced, the stock ledger and the credit book add up, and the key opens a sealed field.
4. Put the files back from `omari-files-<stamp>.tar.gz` into the storage folder **(9.0: the bucket keeps its own versions)**.
5. Point the API and worker at the restored database, run `npm run migrate:deploy`, start them, and check `/ready`.
6. What happened after the backup was taken is not in it. Payments are recovered from the provider: run a reconciliation over the missing days (raise `recon.window_days` to cover them first), and it raises each payment Omari has no record of. Phones resend whatever they still hold. Sales made online in the gap, and already sent, are gone: tell the merchants which hours are affected.

**Rehearsed 11 Nov 2026, on the development machine:**

| Database | Backup | Restore | Checks |
|---|---|---|---|
| 56 MB, 98 tables, 9,081 sales | 5.2 MB in under a second | 1.7 seconds | All passed |
| 1.46 GB, 772,000 stock movements | 189 MB in 22 seconds | 38 seconds, 24 with four jobs | Rows and schema |

At that rate the design's first year (about 30 GB) restores in roughly a quarter of an hour on one machine; across a network it will be slower, which the rehearsal on the real hosts will measure **(9.0)**.

**Write down:** the moment restored to, the gap, and what reconciliation and the phones brought back.

## 10. Forced app update

**When:** a version of the app must stop being used: it has a fault that loses or corrupts data, or a security fix cannot wait.

**How it works:** the API's `MIN_APP_VERSION` is the oldest version it serves. An app below it shows the update screen and makes no new mobile money sale. It still sends the sales it holds, and still sells for cash, so nobody loses a sale to an update.

**To do it:**

1. Make sure the fixed version is in the stores and can be installed. Forcing an update nobody can get stops every shop's mobile money.
2. Set `MIN_APP_VERSION` to the fixed version and restart the API. Each app learns of it at its next contact.
3. Watch the old version go. Each phone reports its version when it syncs and it is kept on the phone's record (`device.app_version`); no screen shows it yet, so the technical owner reads it from the database.

**A fault in the JavaScript only** can be fixed without the stores, by an over-the-air update to the same app version, and rolled back the same way **(9.0: EAS Update, with the rollback command recorded here once it has been run)**.

**To take it back:** set `MIN_APP_VERSION` to what it was and restart.

## 11. Merchant suspension

**When:** fraud is suspected, the business broke the merchant agreement, a wallet or account is compromised (runbooks 3 and 7), or the client decides it. A business that has not paid its plan is a different thing: that is handled by billing by itself, and keeps cash and credit selling.

**What an operator's suspension does:** the business takes no payment, its phones stop selling at their next contact, and nothing can be changed. Everything stays readable and exportable: a suspension never holds a merchant's records hostage. Sales a phone made before it heard are held for a manager to accept once the business is reinstated.

**To do it:**

1. Console, Businesses, the business, Suspend, with a reason the merchant could be shown. The reason is in the audit trail, which the merchant can read.
2. Tell the owner the same day, by phone, what was done and what they must do.
3. Payments already started run to their end and are paid out as usual: money already collected is the merchant's.

**To lift it:** the same page, Reinstate, with the reason. Phones work again at their next contact.

**Write down:** why, who decided, when the owner was told, and when and why it was lifted.

---

## Rolling back a release

A release goes out API first, then the web, then the app (design 13.1), and each is taken back on its own.

**The rule that makes it safe:** the database is never rolled back. A migration only adds in the release that needs it, and what is no longer used is dropped in a later release (design 3.8). So the API of the release before runs correctly against the database of the release after, and taking a release back is putting the old code back, nothing more. A migration that would break the old code is not a migration to ship.

| Part | Take it back by | State |
|---|---|---|
| API and worker | Start the previous image. Leave the database as it is | The image and deploy script are **(9.0)** |
| Web | Promote the previous deployment | **(9.0)**, with the host |
| App, JavaScript only | Publish the previous update again to the same app version | **(9.0)**, EAS Update |
| App, a new build | It cannot be taken back from phones. Ship a fixed build, then runbook 10 | |

**Before any release:** `npm run gate:all` passes on exactly what is being released, and the release before is still at hand to start.

**The forced update is tested:** the API reports its minimum version without a session (`release/routes.test.ts`), and the app asks for an update below it, keeps asking while offline, never blocks a phone that has not reached the API, and stops asking when the minimum comes back down (`apps/mobile/src/lib/release.test.ts`). An app below the minimum is refused a new mobile money sale and still sends what it holds (`sales/routes.ts`, `sync/routes.ts`). The same on a real phone against staging is **(9.0)**.

