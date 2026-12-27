import { opsDb } from "./db";
import { setting } from "./settings";

/**
 * Drops what the retention schedule says is no longer kept (design Appendix
 * B), nightly. How long is a platform setting, so the periods a lawyer
 * confirms are typed into the console. Codes, sign-ins and notifications
 * have sweeps of their own.
 *
 * Sales, payments, stock and the audit trail are kept seven years, and
 * nothing here touches them: none is due before November 2033.
 */
export async function sweepRetention(): Promise<{
  providerEvents: number;
  texts: number;
  ussdSessions: number;
}> {
  const [ussdDays, textMonths, eventYears] = await Promise.all([
    setting("retention.ussd_days"),
    setting("retention.message_text_months"),
    setting("retention.provider_event_years"),
  ]);
  const ussdSessions = await opsDb.$executeRaw`
    DELETE FROM ussd_session
    WHERE created_at < now() - make_interval(days => ${ussdDays}::int)`;
  // The row stays, with whom it went to, when, and what it cost: only the
  // words go. One still to be sent keeps them, however old.
  const messages = await opsDb.$executeRaw`
    UPDATE sms_message SET body = ''
    WHERE created_at < now() - make_interval(months => ${textMonths}::int)
      AND body <> '' AND status NOT IN ('QUEUED', 'SENDING')`;
  const recipients = await opsDb.$executeRaw`
    UPDATE campaign_recipient r SET body = ''
    FROM campaign c
    WHERE c.business_id = r.business_id AND c.id = r.campaign_id
      AND c.finished_at < now() - make_interval(months => ${textMonths}::int)
      AND c.body <> ''`;
  // After its recipients, which are found by its words still being here.
  const campaigns = await opsDb.$executeRaw`
    UPDATE campaign SET body = ''
    WHERE finished_at < now() - make_interval(months => ${textMonths}::int)
      AND body <> ''`;
  const providerEvents = await opsDb.$executeRaw`
    DELETE FROM provider_event
    WHERE received_at < now() - make_interval(years => ${eventYears}::int)`;
  return {
    providerEvents,
    texts: messages + recipients + campaigns,
    ussdSessions,
  };
}
