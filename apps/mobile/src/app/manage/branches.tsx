import { router } from "expo-router";

import { manage } from "../../lib/runtime";
import { Button, Loading, Row, Screen, Group } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/** UI-SPEC 4.1 item 32: where the business sells from. */
export default function Branches() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(() => manage.branches(id), id, {
    keep: "branches",
  });

  return (
    <Screen
      title="Branches"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      footer={
        <Button
          label="Add a branch"
          onPress={() => {
            router.push("/manage/branch");
          }}
        />
      }
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your branches" />
        )
      ) : (
        <Group>
          {data.map((branch) => (
            <Row
              key={branch.id}
              title={branch.name}
              {...(branch.location ? { detail: branch.location } : {})}
              {...(branch.status === "CLOSED" ? { endNote: "Closed" } : {})}
              onPress={() => {
                router.push(`/manage/branch?id=${branch.id}`);
              }}
            />
          ))}
        </Group>
      )}
    </Screen>
  );
}
