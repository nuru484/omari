import { isErrorCode } from "@omari/core";
import { notFound } from "next/navigation";

import { PayView } from "@/components/pay-view";
import { readPay } from "@/lib/pay-api";

/** How often the waiting page asks again, with or without scripts. */
const REFRESH_SECONDS = 3;

export default async function PaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const [{ token }, { error }] = await Promise.all([params, searchParams]);
  const view = await readPay(token);
  if (!view) notFound();
  return (
    <>
      {view.state === "WAITING" ? (
        <meta
          httpEquiv="refresh"
          content={`${String(REFRESH_SECONDS)};url=/pay/${token}`}
        />
      ) : null}
      <PayView
        token={token}
        view={view}
        error={isErrorCode(error) ? error : null}
      />
    </>
  );
}
