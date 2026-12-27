"use client";

import { useParams } from "next/navigation";

import { AuditBrowser, PlatformSettings } from "./platform";
import { BusinessList, BusinessRecordPage } from "./businesses";
import { ExceptionCase, ExceptionQueue } from "./exceptions";
import { AnnouncementList } from "./announcements";
import { LegalVersions } from "./legal";
import { Operators, Roles } from "./operators";
import { OperatorProfile } from "./profile";
import { SupportQueue } from "./support";
import { Website } from "./website";
import { ConsoleGate } from "./shell";
import { VerificationCase, VerificationQueue } from "./verification";
import { ReconciliationRunRecord, ReconciliationRuns } from "./reconciliation";
import { SenderIdQueue } from "./sender-ids";
import { SmsUsage } from "./sms-usage";
import { NotificationsList } from "@/components/notifications";
import { Pricing } from "./pricing";
import { Collection } from "./collection";
import { Plans } from "./plans";
import { PilotMeasures, StalePhones } from "./pilot";
import { PlatformReports } from "./reports";
import { Revenue } from "./revenue";
import { SmsPacks } from "./sms-packs";
import { WalletCase, WalletQueue } from "./wallets";

/*
 * Each console page behind its sign-in. The gate draws the operator's
 * sections; the API decides what each may actually do.
 */
export const QueuePage = () => (
  <ConsoleGate>{() => <VerificationQueue />}</ConsoleGate>
);
export const CasePage = () => (
  <ConsoleGate>{() => <VerificationCase />}</ConsoleGate>
);
export const SmsUsagePage = () => (
  <ConsoleGate>{(session) => <SmsUsage session={session} />}</ConsoleGate>
);
export const SenderIdQueuePage = () => (
  <ConsoleGate>{() => <SenderIdQueue />}</ConsoleGate>
);
export const PricingPage = () => <ConsoleGate>{() => <Pricing />}</ConsoleGate>;
export const ConsoleNotificationsPage = () => (
  <ConsoleGate>
    {() => (
      <NotificationsList
        side={{
          api: "/console",
          list: "/console/notifications",
          pages: "/console",
        }}
      />
    )}
  </ConsoleGate>
);
export const PlansPage = () => <ConsoleGate>{() => <Plans />}</ConsoleGate>;
export const CollectionPage = () => (
  <ConsoleGate>{() => <Collection />}</ConsoleGate>
);
export const RevenuePage = () => <ConsoleGate>{() => <Revenue />}</ConsoleGate>;
export const PlatformReportsPage = () => (
  <ConsoleGate>{() => <PlatformReports />}</ConsoleGate>
);
export const StalePhonesPage = () => (
  <ConsoleGate>{() => <StalePhones />}</ConsoleGate>
);
export const PilotMeasuresPage = () => (
  <ConsoleGate>{() => <PilotMeasures />}</ConsoleGate>
);
export const SmsPacksPage = () => (
  <ConsoleGate>{() => <SmsPacks />}</ConsoleGate>
);
export const WalletQueuePage = () => (
  <ConsoleGate>{() => <WalletQueue />}</ConsoleGate>
);
export const WalletCasePage = () => (
  <ConsoleGate>{() => <WalletCase />}</ConsoleGate>
);
export const ExceptionQueuePage = () => (
  <ConsoleGate>{() => <ExceptionQueue />}</ConsoleGate>
);
export const ExceptionCasePage = () => (
  <ConsoleGate>{() => <ExceptionCase />}</ConsoleGate>
);
export const ReconciliationPage = () => (
  <ConsoleGate>{() => <ReconciliationRuns />}</ConsoleGate>
);
export const ReconciliationRunPage = () => (
  <ConsoleGate>{() => <ReconciliationRunRecord />}</ConsoleGate>
);
export const BusinessesPage = () => (
  <ConsoleGate>{() => <BusinessList />}</ConsoleGate>
);
export const BusinessPage = () => (
  <ConsoleGate>{() => <BusinessRecordPage />}</ConsoleGate>
);
export function SettingsPage() {
  const { group } = useParams<{ group: string }>();
  return <ConsoleGate>{() => <PlatformSettings slug={group} />}</ConsoleGate>;
}
export const SupportPage = () => (
  <ConsoleGate>{() => <SupportQueue />}</ConsoleGate>
);
export const WebsitePage = () => <ConsoleGate>{() => <Website />}</ConsoleGate>;
export const ProfilePage = () => (
  <ConsoleGate>
    {({ operator }) => <OperatorProfile operator={operator} />}
  </ConsoleGate>
);
export const AnnouncementsPage = () => (
  <ConsoleGate>{() => <AnnouncementList />}</ConsoleGate>
);
export const LegalVersionsPage = () => (
  <ConsoleGate>{() => <LegalVersions />}</ConsoleGate>
);
export const AuditPage = () => (
  <ConsoleGate>{() => <AuditBrowser />}</ConsoleGate>
);
export const OperatorsPage = () => (
  <ConsoleGate>
    {(session) => <Operators me={session.operator.id} />}
  </ConsoleGate>
);
export const RolesPage = () => <ConsoleGate>{() => <Roles />}</ConsoleGate>;
