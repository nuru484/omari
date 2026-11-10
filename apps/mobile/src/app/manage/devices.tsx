import type { DeviceView } from "@omari/core";

import { router } from "expo-router";

import { deviceLine } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { Empty, Loading, Row, Screen, SectionTitle } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/** UI-SPEC 4.1 item 34: the business's phones, those waiting for approval on top. */
export default function Devices() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(() => manage.devices(id), id);
  const waiting = data?.filter((device) => device.status === "PENDING") ?? [];
  const rest = data?.filter((device) => device.status !== "PENDING") ?? [];
  const row = (device: DeviceView) => (
    <Row
      key={device.id}
      title={device.name ?? `Phone ${device.code}`}
      detail={deviceLine(device)}
      onPress={() => {
        router.push(`/manage/device?id=${device.id}`);
      }}
    />
  );

  return (
    <Screen
      title="Phones"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your phones" />
        )
      ) : data.length === 0 ? (
        <Empty text="No phone is set up for this business yet." />
      ) : (
        <>
          {waiting.length > 0 ? (
            <SectionTitle>Waiting for approval</SectionTitle>
          ) : null}
          {waiting.map(row)}
          {waiting.length > 0 && rest.length > 0 ? (
            <SectionTitle>All phones</SectionTitle>
          ) : null}
          {rest.map(row)}
        </>
      )}
    </Screen>
  );
}
