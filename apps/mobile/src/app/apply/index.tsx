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
import { Agree, useSave } from "../../ui/apply";
import { LoadProblem, useRemote } from "../../ui/manage";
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
  WALLET: "/apply/wallet",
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
        detail="Withdraw your application, or delete your account"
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
      <SectionTitle>Or start your own business</SectionTitle>
    </>
  );
}

/** The steps of a draft, or the ones a reviewer reopened, and the way to send it. */
function Steps({ view }: { view: OnboardingView }) {
  const [agreed, setAgreed] = useState(false);
  const { busy, failure, save } = useSave();
  // The terms in force: agreeing names this version (design 11.4).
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
      : !version
        ? "The terms are not ready to read yet."
        : agreed
          ? undefined
          : "Agree to the terms first.";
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
          {`${String(done)} of ${String(ONBOARDING_STEPS.length)} steps done. Your answers are saved as you go, so you can finish later.`}
        </Body>
      )}
      {view.editable.map((step) => (
        <Row
          key={step}
          icon={view.missing.includes(step) ? Circle : CircleCheck}
          title={stepTitle(step)}
          detail={stepSummary(step, view, localPhone) ?? "Not done yet"}
          onPress={() => {
            router.push(ROUTES[step]);
          }}
        />
      ))}
      {asked ? (
        <Body muted>The rest of your application stays as you sent it.</Body>
      ) : null}
      <SectionTitle>Before you send</SectionTitle>
      {terms.problem ? (
        <LoadProblem text={terms.problem} onRetry={() => void terms.reload()} />
      ) : terms.data && !version ? (
        <Banner
          tone="warning"
          text="Omari's terms have not been published yet. You can send your application once they are."
        />
      ) : null}
      <Row
        title="Read the terms"
        {...(version ? { detail: `Version ${version}` } : {})}
        onPress={() => {
          router.push("/legal?kind=terms");
        }}
      />
      <Row
        title="Read the privacy notice"
        onPress={() => {
          router.push("/legal?kind=privacy");
        }}
      />
      <Agree
        checked={agreed}
        onChange={setAgreed}
        label="I have read and agree to Omari's terms and privacy notice."
      />
      <Button
        label={asked ? "Send again" : "Send for review"}
        busy={busy}
        disabledReason={blocked}
        onPress={() => {
          if (!version) return;
          void save(
            () => onboarding.submit(view.business.id, version),
            () => undefined,
          ).finally(() => {
            // If the terms changed meanwhile, the new ones are read and
            // agreed to afresh.
            setAgreed(false);
            void terms.reload();
          });
        }}
      />
    </>
  );
}

/**
 * The application (UI-SPEC 4.1, items 21 to 24): its steps while it can be
 * changed, then where it stands. Approval opens the counter by itself.
 */
export default function Application() {
  const memberships = useMemberships();
  const view = useApplication();
  const { businessId } = placeFor(memberships ?? []);
  const [problem, setProblem] = useState<string>();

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
    return (
      <Screen
        title="Set up your business"
        footer={
          <Button
            label="Start"
            onPress={() => {
              router.push("/apply/details");
            }}
          />
        }
      >
        <Invitations />
        <Body>
          Before you can sell with Omari, we check who you are and where payouts
          should go. It takes about ten minutes.
        </Body>
        <Body>
          Have your Ghana Card with you, and the phone of your mobile money
          wallet.
        </Body>
        <Account />
      </Screen>
    );

  if (view?.business.id !== businessId)
    return problem ? (
      <Screen title="Your application" onRefresh={reload}>
        <Banner
          tone="danger"
          text={problem}
          actionLabel="Try again"
          onAction={() => {
            void reload();
          }}
        />
        <Account />
      </Screen>
    ) : (
      <Loading label="Opening your application" />
    );

  const { status } = view.business;
  return (
    <Screen
      title={view.business.name}
      subtitle="Your application"
      onRefresh={reload}
    >
      {problem ? <Banner tone="danger" text={problem} /> : null}
      {status === "DRAFT" || status === "NEEDS_INFO" ? (
        <Steps view={view} />
      ) : status === "REJECTED" ? (
        <>
          <Banner tone="danger" text="Your business was not approved." />
          {view.reviewNote ? <Body>{view.reviewNote}</Body> : null}
          <Body muted>
            If this can be put right, you can apply again with the correct
            details.
          </Body>
          <Button
            label="Start a new application"
            onPress={() => {
              router.push("/apply/details?fresh=1");
            }}
          />
        </>
      ) : (
        <>
          <Banner tone="info" text="Your application is being reviewed." />
          <Body>
            We check your details and documents. We aim to decide within one
            working day.
          </Body>
          <Body muted>
            Pull down to check for a decision. You cannot change your answers
            while we review them.
          </Body>
        </>
      )}
      <Account />
    </Screen>
  );
}
