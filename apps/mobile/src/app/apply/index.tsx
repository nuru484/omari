import {
  type InvitationView,
  localPhone,
  ONBOARDING_STEPS,
  type OnboardingStep,
  type OnboardingView,
} from "@omari/core";
import { type Href, router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { failureText } from "../../lib/auth-form";
import { roleWord } from "../../lib/manage";
import { placeFor, stepSummary, stepTitle } from "../../lib/onboarding";
import {
  manage,
  onboarding,
  refreshApplication,
  refreshMemberships,
  session,
  useApplication,
  useMemberships,
  usePerson,
} from "../../lib/runtime";
import { useSave } from "../../ui/apply";
import { LoadProblem, useRemote } from "../../ui/manage";
import { StartShop } from "./start";
import { confirm } from "../../ui/confirm";
import { Circle, CircleCheck, LogOut } from "../../ui/icons";
import {
  Banner,
  Body,
  Button,
  Loading,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { space } from "../../ui/theme";

const ROUTES: Record<OnboardingStep, Href> = {
  BRANCH: "/apply/branch",
  DETAILS: "/apply/details",
  DOCUMENTS: "/apply/documents",
  GHANA_CARD: "/apply/ghana-card",
  SELFIE: "/apply/selfie",
};

async function signOut() {
  const sure = await confirm({
    title: "Sign out of Omari?",
    body: "Your answers are saved. Sign in again to carry on.",
    confirm: "Sign out",
    cancel: "Stay signed in",
  });
  if (sure) await session.signOut();
}

function Account() {
  const person = usePerson();
  return (
    <>
      <SectionTitle>Account</SectionTitle>
      {person ? (
        <Body muted>{`Signed in as ${localPhone(person.phone)}`}</Body>
      ) : null}
      <Row
        title="Help"
        detail="How Omari works, and whom to call"
        onPress={() => {
          router.push("/help");
        }}
      />
      <Row
        title="Close or delete"
        detail="Close your business, or delete your account"
        onPress={() => {
          router.push("/account");
        }}
      />
      <Row
        icon={LogOut}
        title="Sign out"
        onPress={() => {
          void signOut();
        }}
      />
    </>
  );
}

/**
 * The offers of work made to the signed-in person's number (UI-SPEC 4.1
 * item 31): accepting one makes them a member, and the app moves on to
 * their PIN and this phone.
 */
function Invitations() {
  const [offers, setOffers] = useState<InvitationView[]>([]);
  const [failure, setFailure] = useState<string>();
  const [accepting, setAccepting] = useState<null | string>(null);
  useEffect(() => {
    // Offline or failing, there is simply nothing to show yet.
    manage.myInvitations().then(setOffers, () => undefined);
  }, []);
  if (offers.length === 0) return null;
  return (
    <>
      <SectionTitle>You have been invited</SectionTitle>
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {offers.map((offer) => (
        <View key={offer.id} style={{ gap: space.sm }}>
          <Body>{`${offer.businessName} invites you to work with them as a ${roleWord(offer.role).toLowerCase()}.`}</Body>
          <Button
            label={`Join ${offer.businessName}`}
            busy={accepting === offer.id}
            onPress={() => {
              setAccepting(offer.id);
              setFailure(undefined);
              manage
                .acceptInvitation(offer)
                .then(refreshMemberships)
                .catch((error: unknown) => {
                  setFailure(failureText(error));
                })
                .finally(() => {
                  setAccepting(null);
                });
            }}
          />
        </View>
      ))}
      <SectionTitle>Or start your own shop</SectionTitle>
    </>
  );
}

/** The steps not yet sent, or the ones a reviewer reopened, and the way to send them. */
function Steps({ view }: { view: OnboardingView }) {
  const { busy, failure, save } = useSave();
  // Sending names the terms in force, agreed to when the shop was started
  // (design 11.4).
  const terms = useRemote(
    async () => ({ version: (await onboarding.legal("TERMS"))?.version }),
    "terms",
  );
  const version = terms.data?.version;
  const asked = view.business.status === "NEEDS_INFO";
  const done = ONBOARDING_STEPS.length - view.missing.length;
  const blocked =
    view.missing.length > 0
      ? "Finish every step first."
      : version
        ? undefined
        : "Omari cannot be reached yet. Try again shortly.";
  return (
    <>
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {asked ? (
        <Banner
          tone="warning"
          text={view.reviewNote ?? "We need a little more from you."}
        />
      ) : (
        <Body>
          {`${String(done)} of ${String(ONBOARDING_STEPS.length)} steps done. Have your Ghana Card with you. Your answers are saved as you go, so you can finish later.`}
        </Body>
      )}
      {view.editable.map((step) => (
        <Row
          key={step}
          icon={view.missing.includes(step) ? Circle : CircleCheck}
          title={stepTitle(step)}
          detail={stepSummary(step, view) ?? "Not done yet"}
          onPress={() => {
            router.push(ROUTES[step]);
          }}
        />
      ))}
      {asked ? (
        <Body muted>The rest of your details stay as you sent them.</Body>
      ) : null}
      {terms.problem ? (
        <LoadProblem text={terms.problem} onRetry={() => void terms.reload()} />
      ) : null}
      <Button
        label={asked ? "Send again" : "Send for verification"}
        busy={busy}
        disabledReason={blocked}
        onPress={() => {
          if (!version) return;
          void save(
            () => onboarding.submit(view.business.id, version),
            () => undefined,
          ).finally(() => {
            void terms.reload();
          });
        }}
      />
    </>
  );
}

/**
 * Starting a shop, then its verification (UI-SPEC 4.1, items 21 to 24):
 * the steps while they can be changed, then where Omari's check stands.
 * The counter is open meanwhile; it shuts only if the details are not sent
 * by their day, and opens again by itself when they are.
 */
export default function Application() {
  const memberships = useMemberships();
  const view = useApplication();
  const { businessId, place } = placeFor(memberships ?? []);
  const [problem, setProblem] = useState<string>();
  // Reached from the counter, this is one screen among many: it has a way
  // back, and the account is managed from the counter.
  const visiting = place === "HOME";
  const back = visiting
    ? {
        onBack: () => {
          router.back();
        },
      }
    : {};

  const reload = useCallback(
    () =>
      refreshMemberships()
        .then(refreshApplication)
        .then(
          () => {
            setProblem(undefined);
          },
          (error: unknown) => {
            setProblem(failureText(error));
          },
        ),
    [],
  );
  useEffect(() => {
    void reload();
  }, [businessId, reload]);

  if (businessId === null)
    return <StartShop above={<Invitations />} below={<Account />} />;

  if (view?.business.id !== businessId)
    return problem ? (
      <Screen title="Verify your business" onRefresh={reload} {...back}>
        <Banner
          tone="danger"
          text={problem}
          actionLabel="Try again"
          onAction={() => {
            void reload();
          }}
        />
        {visiting ? null : <Account />}
      </Screen>
    ) : (
      <Loading label="Opening your details" />
    );

  const { status } = view.business;
  return (
    <Screen
      title={view.business.name}
      subtitle="Verify your business"
      onRefresh={reload}
      {...back}
    >
      {problem ? <Banner tone="danger" text={problem} /> : null}
      {status === "DRAFT" || status === "NEEDS_INFO" ? (
        <>
          {visiting ? null : (
            <Banner
              tone="warning"
              text="Selling is paused until you send these details. Your sales and records are safe, and selling opens again as soon as you send them."
            />
          )}
          <Steps view={view} />
        </>
      ) : status === "REJECTED" ? (
        <>
          <Banner tone="danger" text="Omari could not verify your business." />
          {view.reviewNote ? <Body>{view.reviewNote}</Body> : null}
          <Body muted>
            Your records are kept. If this can be put right, you can start again
            with the correct details; you will send them before you sell.
          </Body>
          <Button
            label="Start again"
            onPress={() => {
              router.push("/apply/start");
            }}
          />
        </>
      ) : status === "APPROVED" || status === "SUSPENDED" ? (
        <Banner tone="info" text="Omari has verified your business." />
      ) : (
        <>
          <Banner tone="info" text="Omari is checking your details." />
          <Body>
            You can keep selling meanwhile. We aim to decide within one working
            day.
          </Body>
          <Body muted>
            Pull down to check for a decision. You cannot change your answers
            while we check them.
          </Body>
        </>
      )}
      {visiting ? null : <Account />}
    </Screen>
  );
}
