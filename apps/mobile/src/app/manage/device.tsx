import type { DeviceView } from "@omari/core";

import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { deviceLine } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Banner, Body, Button, Field, Loading, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

/** UI-SPEC 4.1 item 35: approve, rename or remove one phone. */
export default function Device() {
  const { id: deviceId } = useLocalSearchParams<{ id: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    async () =>
      (await manage.devices(id)).find((device) => device.id === deviceId) ??
      null,
    `${id}/${deviceId}`,
  );
  if (!data)
    return (
      <Screen
        title="Phone"
        onBack={() => {
          router.back();
        }}
      >
        {problem ? (
          <LoadProblem text={problem} onRetry={() => void reload()} />
        ) : (
          <Loading label="Opening" />
        )}
      </Screen>
    );
  return <Editor businessId={id} data={data} reload={reload} />;
}

function Editor({
  businessId: id,
  data,
  reload,
}: {
  businessId: string;
  data: DeviceView;
  reload: () => Promise<void>;
}) {
  const [name, setName] = useState(data.name ?? "");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const back = () => {
    router.back();
  };

  const act = (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(async () => {
        toast(done);
        await reload();
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const title = data.name ?? `Phone ${data.code}`;

  return (
    <Screen title={title} onBack={back}>
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body muted>{deviceLine(data)}</Body>
      {data.status === "REVOKED" ? (
        <Banner
          tone="info"
          text="This phone was removed. It can be set up again from the phone itself."
        />
      ) : (
        <>
          {data.status === "PENDING" ? (
            <Button
              label="Approve this phone"
              busy={busy}
              onPress={() => {
                act(
                  () => manage.approveDevice(id, data.id),
                  `${title} can now sell.`,
                );
              }}
            />
          ) : null}
          <Field
            placeholder="Front counter phone"
            label="Name"
            value={name}
            onChangeText={setName}
            maxLength={60}
          />
          <Button
            label="Save name"
            tone="secondary"
            onPress={() => {
              if (name.trim().length < 2) {
                setFailure("Give the phone a name.");
                return;
              }
              act(
                () => manage.renameDevice(id, data.id, name.trim()),
                "Name saved.",
              );
            }}
          />
          <Button
            label="Remove this phone"
            tone="danger"
            onPress={() => {
              void confirm({
                title: `Remove ${title}?`,
                body: data.thisPhone
                  ? "This is the phone in your hand. It stops selling at once."
                  : "Use this for a lost or stolen phone. It stops working the next time it reaches Omari.",
                confirm: "Remove phone",
                cancel: "Keep it",
                tone: "danger",
              }).then((sure) => {
                if (sure)
                  act(
                    () => manage.revokeDevice(id, data.id),
                    `${title} is removed.`,
                  );
              });
            }}
          />
        </>
      )}
    </Screen>
  );
}
