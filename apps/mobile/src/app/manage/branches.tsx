import { router } from "expo-router";

import { manage } from "../../lib/runtime";
import { Button, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/** UI-SPEC 4.1 item 32: where the business sells from. */
export default function Branches() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(() => manage.branches(id), id);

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
        data.map((branch) => (
          <Row
            key={branch.id}
            title={branch.name}
            detail={[
              branch.location,
              branch.status === "CLOSED" ? "Closed" : null,
            ]
              .filter(Boolean)
              .join(". ")}
            onPress={() => {
              router.push(`/manage/branch?id=${branch.id}`);
            }}
          />
        ))
      )}
    </Screen>
  );
}
