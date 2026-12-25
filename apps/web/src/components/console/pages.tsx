"use client";

import { Authenticator } from "./authenticator";
import { AuditBrowser, PlatformSettings } from "./platform";
import { BusinessList, BusinessRecordPage } from "./businesses";
import { ExceptionCase, ExceptionQueue } from "./exceptions";
import { LegalVersions } from "./legal";
import { Operators, Roles } from "./operators";
import { ConsoleGate } from "./shell";
import { VerificationCase, VerificationQueue } from "./verification";
import { ReconciliationRunRecord, ReconciliationRuns } from "./reconciliation";
import { SenderIdQueue } from "./sender-ids";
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
export const SenderIdQueuePage = () => (
  <ConsoleGate>{() => <SenderIdQueue />}</ConsoleGate>
);
export const PlansPage = () => <ConsoleGate>{() => <Plans />}</ConsoleGate>;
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
export const SettingsPage = () => (
  <ConsoleGate>
    {({ operator }) => (
      <div className="grid gap-6">
        <h1 className="sr-only">Settings</h1>
        <Authenticator on={operator.twoFactor} />
        {operator.permissions.includes("settings.manage") ? (
          <PlatformSettings />
        ) : null}
      </div>
    )}
  </ConsoleGate>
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
