import type { BranchView } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../lib/auth-form";
import { changeBranch, manage, useDevice } from "../lib/runtime";
import { Banner, Body, Group, Loading, Row, Screen } from "../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../ui/manage";
import { toast } from "../ui/toast";

/**
 * Where the person is selling now (design 7.3). Any branch they work in may
 * be picked, at any time: what they sell from then on is that branch's.
 */
export default function ChangeBranch() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const [moving, setMoving] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const { data, problem, reload } = useRemote(() => manage.branches(id), id);
  const open = (data ?? []).filter(({ status }) => status === "OPEN");

  const move = (branch: BranchView) => {
    if (branch.id === device?.branchId) {
      router.back();
      return;
    }
    setMoving(branch.name);
    setFailure(undefined);
    changeBranch(id, branch.id)
      .then(
        () => {
          toast(`You are selling at ${branch.name}`);
          router.back();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setMoving(undefined);
      });
  };

  if (moving) return <Loading label={`Opening ${moving}`} />;
  return (
    <Screen
      ground="grey"
      title="Change branch"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body muted>What you sell is recorded at the branch you choose.</Body>
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your branches" />
        )
      ) : (
        <Group>
          {open.map((branch) => (
            <Row
              key={branch.id}
              title={branch.name}
              {...(branch.location ? { detail: branch.location } : {})}
              {...(branch.id === device?.branchId ? { end: "Now" } : {})}
              onPress={() => {
                move(branch);
              }}
            />
          ))}
        </Group>
      )}
    </Screen>
  );
}
