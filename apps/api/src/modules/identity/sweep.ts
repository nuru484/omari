import type { Db } from "../../platform/db";

const DAY = 24 * 3_600_000;

/**
 * Deletes what the retention schedule says to drop (design Appendix B):
 * codes after 24 hours, and sign-in attempts and ended sessions after 12 months.
 */
export async function sweepIdentity(db: Db): Promise<number> {
  const dayAgo = new Date(Date.now() - DAY);
  const yearAgo = new Date(Date.now() - 365 * DAY);
  const deleted = await Promise.all([
    db.otpChallenge.deleteMany({ where: { createdAt: { lt: dayAgo } } }),
    db.loginAttempt.deleteMany({ where: { createdAt: { lt: yearAgo } } }),
    db.deviceSession.deleteMany({ where: { expiresAt: { lt: yearAgo } } }),
    db.webSession.deleteMany({ where: { expiresAt: { lt: yearAgo } } }),
  ]);
  return deleted.reduce((sum, { count }) => sum + count, 0);
}
