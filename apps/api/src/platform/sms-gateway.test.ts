import { describe, expect, it, vi } from "vitest";

import {
  assertSmsMessage,
  createArkeselSmsGateway,
  createFailoverSmsGateway,
  createFrogSmsGateway,
  createHubtelSmsGateway,
  createLogSmsGateway,
  createNoopSmsGateway,
  frogDeliveryOutcome,
  GatewayError,
  type SmsGateway,
} from "./sms-gateway";

type FetchLike = typeof fetch;

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status,
  });

const fetchReturning = (response: Response) => {
  return vi.fn<FetchLike>(async () => Promise.resolve(response));
};

const fetchFailing = () => {
  return vi.fn<FetchLike>(async () =>
    Promise.reject(new Error("socket hang up")),
  );
};

const message = { body: "Omari code: 123456", to: "+233241234567" };

describe("assertSmsMessage", () => {
  it("accepts a Ghanaian E.164 number", () => {
    expect(() => {
      assertSmsMessage("frog", message, { ghanaOnly: true });
    }).not.toThrow();
  });

  it.each(["0241234567", "+23324123456", "+441234567890", "233241234567", ""])(
    "rejects %s where only Ghana is served",
    (to) => {
      expect(() => {
        assertSmsMessage("frog", { ...message, to }, { ghanaOnly: true });
      }).toThrow(GatewayError);
      try {
        assertSmsMessage("frog", { ...message, to }, { ghanaOnly: true });
      } catch (error) {
        expect((error as GatewayError).code).toBe("INVALID_MESSAGE");
      }
    },
  );

  it("accepts any E.164 number elsewhere", () => {
    expect(() => {
      assertSmsMessage("log", { ...message, to: "+441234567890" });
    }).not.toThrow();
  });

  it("refuses a body longer than six texts", () => {
    expect(() => {
      assertSmsMessage("log", { ...message, body: "A".repeat(919) });
    }).toThrow(/six|6/);
  });

  it("rejects an empty body", () => {
    expect(() => {
      assertSmsMessage("frog", { ...message, body: "  " });
    }).toThrow(/body/i);
  });
});

describe("createFrogSmsGateway", () => {
  const options = { apiKey: "key", senderId: "Omari", username: "user" };

  it("posts the house payload with the two auth headers and returns the message id", async () => {
    const fetchImpl = fetchReturning(jsonResponse(200, { status: "ACCEPTD" }));
    const gateway = createFrogSmsGateway({ ...options, fetch: fetchImpl });

    const result = await gateway.send(message);

    expect(result.provider).toBe("frog");
    expect(result.providerMessageId).toMatch(/^MSG_/);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://frogapi.wigal.com.gh/api/v3/sms/send");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ "API-KEY": "key", USERNAME: "user" });
    expect(JSON.parse(init?.body as string)).toEqual({
      destinations: [
        { destination: "+233241234567", msgid: result.providerMessageId },
      ],
      message: message.body,
      senderid: "Omari",
      smstype: "text",
    });
  });

  it("maps a provider rejection to PROVIDER_FAILED with the status", async () => {
    const gateway = createFrogSmsGateway({
      ...options,
      fetch: fetchReturning(jsonResponse(401, { status: "INVALID_KEY" })),
    });
    await expect(gateway.send(message)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
      message: expect.stringContaining("INVALID_KEY") as string,
      provider: "frog",
    });
  });

  it("maps a network failure to PROVIDER_FAILED", async () => {
    const gateway = createFrogSmsGateway({ ...options, fetch: fetchFailing() });
    await expect(gateway.send(message)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
      provider: "frog",
    });
  });

  it("refuses an invalid number before calling the provider", async () => {
    const fetchImpl = fetchFailing();
    const gateway = createFrogSmsGateway({ ...options, fetch: fetchImpl });
    await expect(
      gateway.send({ ...message, to: "0241234567" }),
    ).rejects.toMatchObject({ code: "INVALID_MESSAGE" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("checks the credential through the balance endpoint without sending", async () => {
    const fetchImpl = fetchReturning(
      jsonResponse(200, { data: { bundles: { SMS: 120 } }, status: "SUCCESS" }),
    );
    const gateway = createFrogSmsGateway({ ...options, fetch: fetchImpl });
    await expect(gateway.checkCredential?.()).resolves.toMatch(/120/);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://frogapi.wigal.com.gh/api/v3/balance",
    );
  });
});

describe("createArkeselSmsGateway", () => {
  const options = { apiKey: "ark-key", senderId: "Omari" };

  it("posts the v2 payload with the api-key header and returns the message id", async () => {
    const fetchImpl = fetchReturning(
      jsonResponse(200, {
        data: [{ id: "ark-msg-1", recipient: "233241234567" }],
        status: "success",
      }),
    );
    const gateway = createArkeselSmsGateway({ ...options, fetch: fetchImpl });

    const result = await gateway.send(message);

    expect(result).toEqual({
      provider: "arkesel",
      providerMessageId: "ark-msg-1",
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://sms.arkesel.com/api/v2/sms/send");
    expect(init?.headers).toMatchObject({ "api-key": "ark-key" });
    expect(JSON.parse(init?.body as string)).toEqual({
      message: message.body,
      recipients: ["233241234567"],
      sender: "Omari",
    });
  });

  it("asks for delivery reports at the message's own callback", async () => {
    const fetchImpl = fetchReturning(
      jsonResponse(200, { data: { id: "ark-2" }, status: "success" }),
    );
    const gateway = createArkeselSmsGateway({ ...options, fetch: fetchImpl });
    await gateway.send({
      ...message,
      callbackUrl: "https://api.omari.example/v1/webhooks/sms/arkesel/s3",
    });
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(JSON.parse(init?.body as string)).toMatchObject({
      callback_url: "https://api.omari.example/v1/webhooks/sms/arkesel/s3",
    });
  });

  it("maps a provider error body to PROVIDER_FAILED", async () => {
    const gateway = createArkeselSmsGateway({
      ...options,
      fetch: fetchReturning(
        jsonResponse(400, { message: "Insufficient balance", status: "error" }),
      ),
    });
    await expect(gateway.send(message)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
      message: expect.stringContaining("Insufficient balance") as string,
      provider: "arkesel",
    });
  });

  it("maps a network failure to PROVIDER_FAILED", async () => {
    const gateway = createArkeselSmsGateway({
      ...options,
      fetch: fetchFailing(),
    });
    await expect(gateway.send(message)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
    });
  });
});

describe("createFailoverSmsGateway", () => {
  const failing = (
    name: string,
    code: "INVALID_MESSAGE" | "PROVIDER_FAILED",
  ): SmsGateway => {
    return {
      checkCredential: async () => Promise.resolve(`${name} ok`),
      name,
      send: async () =>
        Promise.reject(new GatewayError(name, code, `${name} failed`)),
    };
  };

  it("returns the primary result when the primary succeeds", async () => {
    const secondary = createNoopSmsGateway();
    const primary: SmsGateway = {
      name: "frog",
      send: async () =>
        Promise.resolve({ provider: "frog", providerMessageId: "f-1" }),
    };
    const onFailover = vi.fn();
    const gateway = createFailoverSmsGateway({
      onFailover,
      primary,
      secondary,
    });

    await expect(gateway.send(message)).resolves.toEqual({
      provider: "frog",
      providerMessageId: "f-1",
    });
    expect(secondary.sent).toHaveLength(0);
    expect(onFailover).not.toHaveBeenCalled();
  });

  it("falls back to the secondary on a provider failure and reports it", async () => {
    const secondary = createNoopSmsGateway();
    const onFailover = vi.fn();
    const gateway = createFailoverSmsGateway({
      onFailover,
      primary: failing("frog", "PROVIDER_FAILED"),
      secondary,
    });

    const result = await gateway.send(message);

    expect(result.provider).toBe("noop");
    expect(secondary.sent).toEqual([message]);
    expect(onFailover).toHaveBeenCalledWith(
      expect.objectContaining({ code: "PROVIDER_FAILED", provider: "frog" }),
    );
  });

  it("never fails over on an invalid message", async () => {
    const secondary = createNoopSmsGateway();
    const gateway = createFailoverSmsGateway({
      primary: failing("frog", "INVALID_MESSAGE"),
      secondary,
    });
    await expect(gateway.send(message)).rejects.toMatchObject({
      code: "INVALID_MESSAGE",
    });
    expect(secondary.sent).toHaveLength(0);
  });

  it("surfaces the secondary failure when both providers fail", async () => {
    const gateway = createFailoverSmsGateway({
      primary: failing("frog", "PROVIDER_FAILED"),
      secondary: failing("arkesel", "PROVIDER_FAILED"),
    });
    await expect(gateway.send(message)).rejects.toMatchObject({
      message: expect.stringContaining("arkesel") as string,
      provider: "failover",
    });
  });

  it("checks both credentials", async () => {
    const gateway = createFailoverSmsGateway({
      primary: failing("frog", "PROVIDER_FAILED"),
      secondary: failing("arkesel", "PROVIDER_FAILED"),
    });
    await expect(gateway.checkCredential?.()).resolves.toBe(
      "frog: frog ok; arkesel: arkesel ok",
    );
  });
});

describe("provider error mapping and delivery outcomes", () => {
  it("treats an Arkesel 422 as an invalid message and names the account problems", async () => {
    const invalid = createArkeselSmsGateway({
      apiKey: "k",
      fetch: fetchReturning(
        jsonResponse(422, { message: "Invalid phone number", status: "error" }),
      ),
      senderId: "Omari",
    });
    await expect(invalid.send(message)).rejects.toMatchObject({
      code: "INVALID_MESSAGE",
    });
    for (const [status, reason] of [
      [401, "invalid API key"],
      [403, "sender id not registered"],
      [429, "rate limited"],
    ] as const) {
      const gateway = createArkeselSmsGateway({
        apiKey: "k",
        fetch: fetchReturning(jsonResponse(status, { status: "error" })),
        senderId: "Omari",
      });
      await expect(gateway.send(message)).rejects.toMatchObject({
        code: "PROVIDER_FAILED",
        message: expect.stringContaining(reason) as string,
      });
    }
  });

  it("reads the Arkesel message id whether data is an object or an array", async () => {
    const gateway = createArkeselSmsGateway({
      apiKey: "k",
      fetch: fetchReturning(
        jsonResponse(200, {
          data: { credits_used: 1, id: "msg_1" },
          status: "success",
        }),
      ),
      senderId: "Omari",
    });
    expect((await gateway.send(message)).providerMessageId).toBe("msg_1");
  });

  it("treats a Frog INVALID_REQUEST as an invalid message and other statuses as provider failures", async () => {
    const invalid = createFrogSmsGateway({
      apiKey: "k",
      fetch: fetchReturning(
        jsonResponse(400, {
          message: "message is required",
          status: "INVALID_REQUEST",
        }),
      ),
      senderId: "Omari",
      username: "u",
    });
    await expect(invalid.send(message)).rejects.toMatchObject({
      code: "INVALID_MESSAGE",
    });
    const forbidden = createFrogSmsGateway({
      apiKey: "k",
      fetch: fetchReturning(
        jsonResponse(404, { status: "SENDER_ID_NOT_FOUND" }),
      ),
      senderId: "Omari",
      username: "u",
    });
    await expect(forbidden.send(message)).rejects.toMatchObject({
      code: "PROVIDER_FAILED",
      message: expect.stringContaining("SENDER_ID_NOT_FOUND") as string,
    });
  });

  it("refuses a sender id outside 3 to 11 characters at construction", () => {
    expect(() =>
      createFrogSmsGateway({ apiKey: "k", senderId: "AB", username: "u" }),
    ).toThrow(/Sender id/);
    expect(() =>
      createArkeselSmsGateway({ apiKey: "k", senderId: "TWELVE-CHARS" }),
    ).toThrow(/Sender id/);
  });

  it("maps Frog delivery report statuses to outcomes", () => {
    expect(frogDeliveryOutcome("DELIVRD")).toBe("delivered");
    expect(frogDeliveryOutcome("waiting")).toBe("pending");
    expect(frogDeliveryOutcome("UNDELIV")).toBe("failed");
    expect(frogDeliveryOutcome("EXPIRED")).toBe("failed");
  });
});

describe("the log provider", () => {
  it("writes each message to the log instead of sending it, refusing what a provider would", async () => {
    const log = vi.fn();
    const sms = createLogSmsGateway({ log });
    const result = await sms.send({
      body: "123456 is your code",
      to: "+233244000001",
    });
    expect(result).toEqual({ provider: "log", providerMessageId: "log-1" });
    expect(log).toHaveBeenCalledWith({
      body: "123456 is your code",
      to: "+233244000001",
    });
    await expect(sms.send({ body: "", to: "+233244000001" })).rejects.toThrow();
  });
});

describe("per message sender and status reads", () => {
  it("sends under the message's own sender id where it names one", async () => {
    const fetchImpl = fetchReturning(
      jsonResponse(200, { data: { id: "ark-3" }, status: "success" }),
    );
    const gateway = createArkeselSmsGateway({
      apiKey: "k",
      fetch: fetchImpl,
      senderId: "Docavra",
    });
    await gateway.send({ ...message, senderId: "MENSAH" });
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(JSON.parse(init?.body as string)).toMatchObject({
      sender: "MENSAH",
    });
  });

  it("reads an Arkesel message back by its id", async () => {
    const fetchImpl = fetchReturning(
      jsonResponse(200, { data: { status: "Delivered" }, status: "success" }),
    );
    const gateway = createArkeselSmsGateway({
      apiKey: "k",
      fetch: fetchImpl,
      senderId: "Omari",
    });
    await expect(gateway.fetchStatus!("ark-9")).resolves.toEqual({
      outcome: "delivered",
      raw: "Delivered",
    });
    expect(fetchImpl.mock.calls[0]![0] as string).toMatch(/\/sms\/ark-9$/);
  });

  it("reads a Frog message back by its id", async () => {
    const gateway = createFrogSmsGateway({
      apiKey: "k",
      fetch: fetchReturning(
        jsonResponse(200, { data: { status: "UNDELIV" }, status: "SUCCESS" }),
      ),
      senderId: "Omari",
      username: "u",
    });
    await expect(gateway.fetchStatus!("MSG_1")).resolves.toEqual({
      outcome: "failed",
      raw: "UNDELIV",
    });
  });
});

describe("createHubtelSmsGateway", () => {
  const options = {
    clientId: "client",
    clientSecret: "secret",
    senderId: "Omari",
  };

  it("posts with Basic auth and reads the message id in either letter case", async () => {
    for (const reply of [
      { messageId: "hub-1", rate: 0.03, status: 0 },
      { MessageId: "hub-1", Rate: 1, Status: 0 },
    ]) {
      const fetchImpl = fetchReturning(jsonResponse(201, reply));
      const gateway = createHubtelSmsGateway({ ...options, fetch: fetchImpl });
      expect(await gateway.send({ ...message, senderId: "Ama Shop" })).toEqual({
        provider: "hubtel",
        providerMessageId: "hub-1",
      });
      const [url, init] = fetchImpl.mock.calls[0]!;
      expect(url).toBe("https://smsc.hubtel.com/v1/messages/send");
      expect(init?.headers).toMatchObject({
        Authorization: `Basic ${Buffer.from("client:secret").toString("base64")}`,
      });
      expect(JSON.parse(init?.body as string)).toEqual({
        Content: message.body,
        From: "Ama Shop",
        RegisteredDelivery: true,
        To: "233241234567",
      });
    }
  });

  it("fails on a wrong key, and on a 200 that did not take the message", async () => {
    for (const [status, reply] of [
      [401, {}],
      [200, { status: 7, statusDescription: "No credit" }],
      [200, "not json"],
    ] as const)
      await expect(
        createHubtelSmsGateway({
          ...options,
          fetch: fetchReturning(jsonResponse(status, reply)),
        }).send(message),
      ).rejects.toMatchObject({ code: "PROVIDER_FAILED", provider: "hubtel" });
  });
});

describe("what a provider's account holds", () => {
  it("is read as texts and money, and an Arkesel send with no id is a failure", async () => {
    const frog = createFrogSmsGateway({
      apiKey: "k",
      fetch: fetchReturning(
        jsonResponse(200, {
          data: { bundles: { SMS: 120 }, paidcashbalance: 4.5 },
          status: "SUCCESS",
        }),
      ),
      senderId: "Omari",
      username: "u",
    });
    expect(await frog.readBalance?.()).toEqual({
      cash: "GHS 4.50",
      texts: 120,
    });
    const arkesel = (reply: unknown) =>
      createArkeselSmsGateway({
        apiKey: "k",
        fetch: fetchReturning(jsonResponse(200, reply)),
        senderId: "Omari",
      });
    expect(
      await arkesel({
        data: { main_balance: "GHS 0.025", sms_balance: "36" },
        status: "success",
      }).readBalance?.(),
    ).toEqual({ cash: "GHS 0.025", texts: 36 });
    await expect(
      arkesel({ data: [], status: "success" }).send(message),
    ).rejects.toMatchObject({ code: "PROVIDER_FAILED" });
  });
});
