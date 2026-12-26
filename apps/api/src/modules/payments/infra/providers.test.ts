import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { hubtelProvider } from "./hubtel-provider";
import { paystackProvider } from "./paystack-provider";
import { type Fetcher, fromWire, toWire } from "./wire";

const REFERENCE = "omr_01a2aecc-d064-7515-aa95-0b34eb4a6976";
const WIRE = "01a2aeccd0647515aa950b34eb4a6976";
const SECRET = "sk_test_0123456789abcdef";

/** A provider that gives these answers in turn, keeping what it was asked. */
function answering(...answers: { body?: unknown; status?: number }[]) {
  const asked: { body: unknown; init: RequestInit; url: string }[] = [];
  const fetcher: Fetcher = (url, init) => {
    asked.push({
      body: typeof init.body === "string" ? JSON.parse(init.body) : null,
      init,
      url,
    });
    const next = answers.shift() ?? { status: 500 };
    const status = next.status ?? 200;
    return Promise.resolve({
      ok: status < 300,
      status,
      text: () =>
        Promise.resolve(
          next.body === undefined ? "<html>" : JSON.stringify(next.body),
        ),
    });
  };
  return { asked, fetcher };
}
const charge = {
  amountMinor: 4550n,
  description: "Ama's Provisions, sale K7-000123",
  msisdn: "+233244123456",
  network: "MTN" as const,
  notifyUrl: "https://api.example.com/v1/webhooks/pay/t",
  payeeCode: "ACCT_shop",
  platformFeeMinor: 46n,
  reference: REFERENCE,
};
const paystack = (data: object, message = "ok") => ({
  body: { data: { reference: WIRE, ...data }, message, status: true },
});

describe("the reference a provider carries", () => {
  it("is 32 letters and digits, and comes back as ours", () => {
    expect(toWire(REFERENCE)).toBe(WIRE);
    expect(fromWire(WIRE)).toBe(REFERENCE);
    expect(fromWire("someone-elses-order")).toBe("someone-elses-order");
  });
});

describe("Paystack", () => {
  it("charges a wallet for a shop's subaccount, Omari's fee aside", async () => {
    const { asked, fetcher } = answering(
      paystack({ id: 7, status: "pay_offline" }),
    );
    const answer = await paystackProvider(SECRET, {}, fetcher).charge(charge);
    expect(answer).toEqual({ providerReference: "7", status: "pending" });
    expect(asked[0]?.url).toBe("https://api.paystack.co/charge");
    expect(asked[0]?.body).toMatchObject({
      amount: 4550,
      bearer: "subaccount",
      currency: "GHS",
      mobile_money: { phone: "0244123456", provider: "mtn" },
      reference: WIRE,
      subaccount: "ACCT_shop",
      transaction_charge: 46,
    });
  });

  it("names no subaccount on a shop's own account, nor for what is paid to Omari", async () => {
    for (const [own, payeeCode] of [
      [true, "own_account"],
      [false, "omari_platform"],
    ] as const) {
      const { asked, fetcher } = answering(paystack({ status: "pending" }));
      await paystackProvider(SECRET, { own }, fetcher).charge({
        ...charge,
        payeeCode,
      });
      expect(asked[0]?.body).not.toHaveProperty("subaccount");
      expect(asked[0]?.body).not.toHaveProperty("transaction_charge");
    }
  });

  it("asks for the customer's code where the network wants one, and sends it on", async () => {
    const { asked, fetcher } = answering(
      paystack({ display_text: "Enter the code", status: "send_otp" }),
      { body: { message: "Invalid code", status: false }, status: 400 },
      paystack({ status: "pay_offline" }),
    );
    const provider = paystackProvider(SECRET, {}, fetcher);
    expect((await provider.charge(charge)).status).toBe("code");
    expect((await provider.submitCode?.(REFERENCE, "000000"))?.status).toBe(
      "code",
    );
    expect((await provider.submitCode?.(REFERENCE, "123456"))?.status).toBe(
      "pending",
    );
    expect(asked[2]?.body).toEqual({ otp: "123456", reference: WIRE });
  });

  it("tells a refusal from no answer, which may have moved money", async () => {
    const refused = answering({
      body: { message: "Invalid phone", status: false },
      status: 400,
    });
    expect(
      (await paystackProvider(SECRET, {}, refused.fetcher).charge(charge))
        .status,
    ).toBe("refused");
    const twice = answering({
      body: { message: "Duplicate Transaction Reference", status: false },
      status: 400,
    });
    expect(
      (await paystackProvider(SECRET, {}, twice.fetcher).charge(charge)).status,
    ).toBe("unknown");
    const down = answering({ status: 502 });
    await expect(
      paystackProvider(SECRET, {}, down.fetcher).charge(charge),
    ).rejects.toThrow();
  });

  it("reads how a payment stands", async () => {
    const now = new Date().toISOString();
    const stands = async (data: object) =>
      paystackProvider(
        SECRET,
        {},
        answering(paystack(data)).fetcher,
      ).fetchStatus(REFERENCE);
    expect(
      await stands({
        amount: 4550,
        currency: "GHS",
        fees: 89,
        id: 7,
        status: "success",
      }),
    ).toEqual({
      amountMinor: 4550n,
      feeMinor: 89n,
      providerReference: "7",
      status: "succeeded",
    });
    expect(await stands({ created_at: now, status: "abandoned" })).toEqual({
      status: "pending",
    });
    expect(
      await stands({ created_at: "2026-01-01T00:00:00Z", status: "abandoned" }),
    ).toEqual({ code: "ABANDONED", status: "failed" });
    // Money in another currency is never read as cedis.
    await expect(
      stands({ amount: 4550, currency: "NGN", status: "success" }),
    ).rejects.toThrow();
    const { fetcher } = answering({
      body: { message: "Transaction reference not found", status: false },
      status: 404,
    });
    expect(
      await paystackProvider(SECRET, {}, fetcher).fetchStatus(REFERENCE),
    ).toEqual({ status: "not_found" });
  });

  it("takes only events signed with the account's own key", () => {
    const provider = paystackProvider(SECRET);
    const body = Buffer.from(
      JSON.stringify({
        data: {
          amount: 4550,
          currency: "GHS",
          fees: 89,
          id: 7,
          reference: WIRE,
          status: "success",
        },
        event: "charge.success",
      }),
    );
    const sign = (key: string) => ({
      "x-paystack-signature": createHmac("sha512", key)
        .update(body)
        .digest("hex"),
    });
    expect(provider.verifyEvent(body, sign(SECRET))).toBe(true);
    expect(provider.verifyEvent(body, sign("sk_test_other"))).toBe(false);
    expect(provider.verifyEvent(body, {})).toBe(false);
    expect(provider.parseEvent(body)).toEqual({
      amountMinor: 4550n,
      currency: "GHS",
      eventId: "charge.success:7",
      feeMinor: 89n,
      kind: "charge.success",
      providerReference: "7",
      reference: REFERENCE,
    });
    expect(
      provider.parseEvent(Buffer.from('{"event":"transfer.success"}')),
    ).toBeNull();
  });

  it("refuses keys it cannot use, saying why", async () => {
    const check = (answer: { body?: unknown; status?: number }) =>
      paystackProvider(
        SECRET,
        { own: true },
        answering(answer).fetcher,
      ).checkCredential?.();
    await expect(
      check({ body: { message: "Invalid key", status: false }, status: 401 }),
    ).rejects.toMatchObject({ code: "PAYMENT_KEYS_REFUSED" });
    await expect(
      check({ body: { data: [{ currency: "NGN" }], status: true } }),
    ).rejects.toMatchObject({ code: "PAYMENT_ACCOUNT_NOT_CEDIS" });
    await expect(
      check({ body: { data: [{ currency: "GHS" }], status: true } }),
    ).resolves.toBeUndefined();
  });

  it("lists what was paid out, only once it has gone, with the payments in it", async () => {
    const { asked, fetcher } = answering(
      {
        body: {
          data: [
            {
              effective_amount: 4400,
              id: 9,
              settlement_date: "2026-12-26T00:00:00Z",
              status: "success",
            },
            { effective_amount: 10, id: 10, status: "pending" },
          ],
          status: true,
        },
      },
      {
        body: { data: [{ reference: WIRE, status: "success" }], status: true },
      },
    );
    const range = { from: new Date(0), to: new Date() };
    const found = [];
    for await (const one of paystackProvider(
      SECRET,
      {},
      fetcher,
    ).listSettlements(range, ["ACCT_shop"]))
      found.push(one);
    expect(found).toEqual([
      {
        amountMinor: 4400n,
        at: new Date("2026-12-26T00:00:00Z"),
        id: "ps_9",
        payeeCode: "ACCT_shop",
        references: [REFERENCE],
      },
    ]);
    expect(asked[0]?.url).toContain("subaccount=ACCT_shop");
  });
});

describe("Hubtel", () => {
  const KEYS = {
    clientId: "client",
    clientSecret: "secret-key",
    merchantAccount: "2017254",
  };
  const status = (data: object) => ({
    body: { data, message: "Successful", responseCode: "0000" },
  });

  it("sends the prompt to the customer's wallet, in cedis", async () => {
    const { asked, fetcher } = answering({
      body: { Data: { TransactionId: "h1" }, ResponseCode: "0001" },
    });
    expect(await hubtelProvider(KEYS, fetcher).charge(charge)).toEqual({
      providerReference: "h1",
      status: "pending",
    });
    expect(asked[0]?.url).toBe(
      "https://rmp.hubtel.com/merchantaccount/merchants/2017254/receive/mobilemoney",
    );
    expect(asked[0]?.body).toMatchObject({
      Amount: 45.5,
      Channel: "mtn-gh",
      ClientReference: WIRE,
      CustomerMsisdn: "233244123456",
      PrimaryCallbackUrl: charge.notifyUrl,
    });
    expect(new Headers(asked[0]?.init.headers).get("Authorization")).toBe(
      `Basic ${Buffer.from("client:secret-key").toString("base64")}`,
    );
  });

  it("tells a refusal from no answer", async () => {
    const said = async (answer: { body?: unknown; status?: number }) =>
      (await hubtelProvider(KEYS, answering(answer).fetcher).charge(charge))
        .status;
    expect(await said({ body: { ResponseCode: "4000" }, status: 400 })).toBe(
      "refused",
    );
    expect(await said({ status: 401 })).toBe("refused");
    expect(await said({ status: 503 })).toBe("unknown");
  });

  it("counts a payment only when its status service says so, whatever case it writes in", async () => {
    const stands = (data: object) =>
      hubtelProvider(KEYS, answering(status(data)).fetcher).fetchStatus(
        REFERENCE,
      );
    const paid = {
      amountMinor: 4550n,
      feeMinor: 45n,
      providerReference: "h1",
      status: "succeeded",
    };
    expect(
      await stands({
        amount: 45.5,
        charges: 0.45,
        status: "Paid",
        transactionId: "h1",
      }),
    ).toEqual(paid);
    expect(
      await stands({
        Amount: "45.50",
        Charges: "0.45",
        Status: "Paid",
        TransactionId: "h1",
      }),
    ).toEqual(paid);
    expect(
      await stands({ date: new Date().toISOString(), status: "Unpaid" }),
    ).toEqual({ status: "pending" });
    expect(
      await stands({ date: "2026-01-01T00:00:00Z", status: "Unpaid" }),
    ).toEqual({ code: "NOT_APPROVED", status: "failed" });
  });

  it("is not usable until Hubtel answers this server", async () => {
    const check = (answer: { body?: unknown; status?: number }) =>
      hubtelProvider(KEYS, answering(answer).fetcher).checkCredential?.();
    await expect(check({ status: 401 })).rejects.toMatchObject({
      code: "PAYMENT_KEYS_REFUSED",
    });
    await expect(check({ status: 403 })).rejects.toMatchObject({
      code: "PAYMENT_SERVER_NOT_ALLOWED",
    });
    await expect(
      check({ body: { responseCode: "0000" } }),
    ).resolves.toBeUndefined();
  });

  it("reads its events, and says they prove nothing by themselves", () => {
    const provider = hubtelProvider(KEYS);
    expect(provider.unsigned).toBe(true);
    const event = (ResponseCode: string) =>
      provider.parseEvent(
        Buffer.from(
          JSON.stringify({
            Data: {
              Amount: 45.5,
              Charges: 0.45,
              ClientReference: WIRE,
              TransactionId: "h1",
            },
            ResponseCode,
          }),
        ),
      );
    expect(event("0000")).toMatchObject({
      amountMinor: 4550n,
      kind: "charge.success",
      reference: REFERENCE,
    });
    expect(event("2001")?.kind).toBe("charge.failed");
    expect(event("0001")).toBeNull();
  });
});
