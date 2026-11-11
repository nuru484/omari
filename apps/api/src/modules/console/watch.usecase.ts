import { opsDb } from "../../platform/db";
import { alert } from "../../platform/logging";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** What the watch found, whether or not any of it was worth an alert. */
export interface Watched {
  /** Payments still unanswered fifteen minutes after they began. */
  agedPayments: number;
  /** Networks on which more than one payment in ten failed at the provider, in ten minutes. */
  failingNetworks: string[];
  /** Events nobody signed, in the last hour. */
  forgedEvents: number;
  /** Payments found paid by asking the provider, in the last hour. */
  lateNotifications: number;
  /** Whether more than one text message in ten failed, in the last hour. */
  smsFailing: boolean;
  /** Phones holding something they have not sent for more than a day. */
  stalePhones: number;
  /** Applications sent more than a day ago and not yet answered. */
  waitingApplications: number;
}

// Fewer than this in the window says nothing about a rate.
const ENOUGH_PAYMENTS = 10;
const ENOUGH_MESSAGES = 20;
// "More than a few" (design 13.2).
const A_FEW_LATE = 3;
const A_FEW_FORGED = 5;

/**
 * The monitors of design 13.2 that no use case raises by itself: each is
 * a count over Omari's own records, and an alert when it is past what the
 * design allows. The others are raised where they happen (a mismatch at
 * reconciliation, a job that failed its last try, an SMS failover, the
 * nightly stock and credit checks, the outbox falling behind).
 *
 * ponytail: the thresholds are fixed here and a waiting application is
 * counted in hours on the clock, weekends included. Make them platform
 * settings once the pilot shows which ones cry wolf.
 */
export async function watch(
  now: Date = new Date(),
  /** One business only: tests share a database, production watches everyone's. */
  scope: { businessId?: string } = {},
): Promise<Watched> {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const only = scope.businessId ? { businessId: scope.businessId } : {};

  const agedPayments = await opsDb.paymentAttempt.count({
    where: {
      ...only,
      initiatedAt: { lt: ago(15 * MINUTE) },
      status: { in: ["PENDING", "UNKNOWN"] },
    },
  });
  if (agedPayments > 0)
    alert("payments unanswered past 15 minutes", { payments: agedPayments });

  const recent = { ...only, initiatedAt: { gte: ago(10 * MINUTE), lte: now } };
  const [started, failed] = [
    await opsDb.paymentAttempt.groupBy({
      _count: true,
      by: ["payerNetwork"],
      where: recent,
    }),
    await opsDb.paymentAttempt.groupBy({
      _count: true,
      by: ["payerNetwork"],
      // A customer who declines is not the provider failing.
      where: {
        ...recent,
        OR: [
          { status: "UNKNOWN" },
          {
            OR: [{ failureCode: null }, { failureCode: { not: "DECLINED" } }],
            status: "FAILED",
          },
        ],
      },
    }),
  ];
  const failingNetworks = started
    .filter(({ _count: all, payerNetwork }) => {
      const bad =
        failed.find((row) => row.payerNetwork === payerNetwork)?._count ?? 0;
      return all >= ENOUGH_PAYMENTS && bad * 10 > all;
    })
    .map(({ payerNetwork }) => payerNetwork)
    .sort();
  for (const network of failingNetworks)
    alert("provider failing on a network", { network });

  const lateNotifications = await opsDb.paymentAttempt.count({
    where: {
      ...only,
      confirmedAt: { gte: ago(HOUR) },
      confirmedVia: "STATUS_QUERY",
      initiatedAt: { gte: ago(2 * HOUR) },
    },
  });
  if (lateNotifications > A_FEW_LATE)
    alert("provider events arriving late or not at all", {
      payments: lateNotifications,
    });

  const forgedEvents = await opsDb.providerEvent.count({
    where: { receivedAt: { gte: ago(HOUR) }, signatureValid: false },
  });
  if (forgedEvents > A_FEW_FORGED)
    alert("provider events with bad signatures", { events: forgedEvents });

  const messages = await opsDb.smsMessage.groupBy({
    _count: true,
    by: ["status"],
    where: {
      ...only,
      createdAt: { gte: ago(HOUR) },
      status: { in: ["DELIVERED", "FAILED", "SENT"] },
    },
  });
  const sent = messages.reduce((sum, row) => sum + row._count, 0);
  const lost = messages.find((row) => row.status === "FAILED")?._count ?? 0;
  const smsFailing = sent >= ENOUGH_MESSAGES && lost * 10 > sent;
  if (smsFailing) alert("text messages failing", { failed: lost, of: sent });

  const stalePhones = await opsDb.device.count({
    where: {
      ...only,
      oldestQueuedAt: { lt: ago(24 * HOUR) },
      status: "ACTIVE",
    },
  });
  if (stalePhones > 0)
    alert("phones holding sales for more than a day", { phones: stalePhones });

  const waitingApplications = await opsDb.verificationCase.count({
    where: {
      ...only,
      business: { status: { in: ["IN_REVIEW", "SUBMITTED"] } },
      submittedAt: { lt: ago(24 * HOUR) },
    },
  });
  if (waitingApplications > 0)
    alert("applications waiting more than a day", {
      applications: waitingApplications,
    });

  return {
    agedPayments,
    failingNetworks,
    forgedEvents,
    lateNotifications,
    smsFailing,
    stalePhones,
    waitingApplications,
  };
}
