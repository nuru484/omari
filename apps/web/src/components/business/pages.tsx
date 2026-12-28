"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useMembershipsQuery } from "@/redux/business-api";

import { Categories } from "@/components/catalogue/categories";
import { StarterProducts } from "@/components/catalogue/starter-products";
import { ImportProducts } from "@/components/catalogue/import";
import { EditProduct, NewProduct } from "@/components/catalogue/product-form";
import { ProductRecord } from "@/components/catalogue/product-record";
import { ProductRegister } from "@/components/catalogue/product-register";

import {
  PaymentIssueRecord,
  PaymentIssues,
} from "@/components/payments/issues";
import { PayoutRecord, Payouts } from "@/components/payments/payouts";
import { NeedsAttention } from "@/components/sales/attention";
import { SaleRecord } from "@/components/sales/record";
import { SalesRegister } from "@/components/sales/register";
import { BatchBuyers, Expiry } from "@/components/stock/batches";
import { Movements } from "@/components/stock/movements";
import { StockOverview } from "@/components/stock/overview";
import {
  ReceiptRecord,
  Receipts,
  ReceiptLines,
} from "@/components/stock/receipts";
import { RecipeRecord, Recipes } from "@/components/catalogue/recipes";
import { CreditBookPage } from "@/components/customers/credit";
import { Customers } from "@/components/customers/customers";
import { ImportCustomers } from "@/components/customers/import";
import { CustomerRecordPage } from "@/components/customers/record";
import { Expenses } from "@/components/expenses/expenses";
import { Home } from "@/components/home/home";
import { CampaignRecord, NewCampaign } from "@/components/messages/campaigns";
import { Texts } from "@/components/messages/texts";
import { NotificationsList } from "@/components/notifications";
import { Messages } from "@/components/messages/messages";
import { TextSettings } from "@/components/messages/sender";
import { ReportsHub } from "@/components/reports/overview";
import { ReportPage as Report } from "@/components/reports/reports";
import { StatementRecord, Statements } from "@/components/reports/statement";
import { TaxSettings } from "@/components/tax/tax";
import { PlanAndBilling } from "./plan";
import { StocktakeRecord, Stocktakes } from "@/components/stock/stocktakes";
import { TransferRecord, Transfers } from "@/components/stock/transfers";

import { AuditTrail } from "./audit-trail";
import { Branding } from "./branding";
import { BranchRegister } from "./branch-register";
import { BusinessShell, tabsFor } from "./business-shell";
import { BusinessRoles } from "./roles";
import { PaymentAccounts } from "./payment-account";
import { ShopQrs } from "./shop-qr";
import { Sell } from "@/components/sales/sell";
import { ReceiveStock } from "@/components/stock/restock";
import { SupplierRecord, Suppliers } from "@/components/stock/suppliers";
import { EditInvoice } from "@/components/invoices/editor";
import { Invoices } from "@/components/invoices/list";
import { InvoiceRecord } from "@/components/invoices/record";
import { PhoneApp } from "./phone-app";
import { Profile } from "./profile";
import { Support } from "./support";
import { WalletSettings } from "./wallet";
import { Help } from "./help";
import { StaffRegister } from "./staff-register";

const useBusinessId = () => useParams<{ businessId: string }>().businessId;

export function StaffPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <StaffRegister me={me} />}
    </BusinessShell>
  );
}

export function PaymentAccountPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <PaymentAccounts me={me} />}
    </BusinessShell>
  );
}

export function ShopQrPage({ branchId }: { branchId: string }) {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ShopQrs key={branchId} first={branchId} me={me} />}
    </BusinessShell>
  );
}

export function RolesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <BusinessRoles me={me} />}
    </BusinessShell>
  );
}

export function BranchesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <BranchRegister me={me} />}
    </BusinessShell>
  );
}

const useProductId = () => useParams<{ productId: string }>().productId;

export function ProductsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ProductRegister me={me} />}
    </BusinessShell>
  );
}

export function NewProductPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <NewProduct me={me} />}
    </BusinessShell>
  );
}

export function ProductPage() {
  const productId = useProductId();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ProductRecord me={me} productId={productId} />}
    </BusinessShell>
  );
}

export function EditProductPage() {
  const productId = useProductId();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <EditProduct me={me} productId={productId} />}
    </BusinessShell>
  );
}

export function StarterProductsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <StarterProducts me={me} />}
    </BusinessShell>
  );
}

export function ImportProductsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ImportProducts me={me} />}
    </BusinessShell>
  );
}

export function CategoriesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Categories me={me} />}
    </BusinessShell>
  );
}

export function SalesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <SalesRegister me={me} />}
    </BusinessShell>
  );
}

export function SellPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Sell me={me} />}
    </BusinessShell>
  );
}

export function PayoutsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Payouts me={me} />}
    </BusinessShell>
  );
}

export function PayoutPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <PayoutRecord me={me} />}
    </BusinessShell>
  );
}

export function PaymentIssuesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <PaymentIssues me={me} />}
    </BusinessShell>
  );
}

export function PaymentIssuePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <PaymentIssueRecord me={me} />}
    </BusinessShell>
  );
}

export function ProfilePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Profile me={me} />}
    </BusinessShell>
  );
}

export function WalletPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <WalletSettings me={me} />}
    </BusinessShell>
  );
}

export function AttentionPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <NeedsAttention me={me} />}
    </BusinessShell>
  );
}

export function SalePage() {
  const { saleId } = useParams<{ saleId: string }>();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <SaleRecord me={me} saleId={saleId} />}
    </BusinessShell>
  );
}

export function StockPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <StockOverview me={me} />}
    </BusinessShell>
  );
}

export function MovementsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Movements me={me} />}
    </BusinessShell>
  );
}

export function CustomersPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Customers me={me} />}
    </BusinessShell>
  );
}

export function CustomerPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <CustomerRecordPage me={me} />}
    </BusinessShell>
  );
}

export function CustomerCreditBookPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <CreditBookPage me={me} />}
    </BusinessShell>
  );
}

export function MessagesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Messages me={me} />}
    </BusinessShell>
  );
}

export function SmsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <TextSettings me={me} />}
    </BusinessShell>
  );
}

export function ExpensesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Expenses me={me} />}
    </BusinessShell>
  );
}

export function HomePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Home me={me} />}
    </BusinessShell>
  );
}

export function ReportsHubPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ReportsHub me={me} />}
    </BusinessShell>
  );
}

export function ReportPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Report me={me} />}
    </BusinessShell>
  );
}

export function StatementsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Statements me={me} />}
    </BusinessShell>
  );
}

export function StatementPage() {
  const { statementId } = useParams<{ statementId: string }>();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <StatementRecord me={me} id={statementId} />}
    </BusinessShell>
  );
}

export function HelpPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => (
        <div className="grid gap-6">
          <Support businessId={me.businessId} />
          <Help />
        </div>
      )}
    </BusinessShell>
  );
}

export function TextsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Texts me={me} />}
    </BusinessShell>
  );
}

export function NotificationsPage() {
  const businessId = useBusinessId();
  const pages = `/app/b/${businessId}`;
  return (
    <BusinessShell businessId={businessId}>
      {() => (
        <NotificationsList
          side={{
            api: `/businesses/${businessId}`,
            list: `${pages}/notifications`,
            pages,
          }}
        />
      )}
    </BusinessShell>
  );
}

export function BrandingPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Branding me={me} />}
    </BusinessShell>
  );
}

export function PhoneAppPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <PhoneApp businessId={me.businessId} />}
    </BusinessShell>
  );
}

export function PlanPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <PlanAndBilling me={me} />}
    </BusinessShell>
  );
}

export function TaxPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <TaxSettings me={me} />}
    </BusinessShell>
  );
}

export function NewMessagePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <NewCampaign me={me} />}
    </BusinessShell>
  );
}

export function MessagePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <CampaignRecord me={me} />}
    </BusinessShell>
  );
}

export function CustomerImportPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ImportCustomers me={me} />}
    </BusinessShell>
  );
}

export function RecipesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Recipes me={me} />}
    </BusinessShell>
  );
}

export function RecipePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <RecipeRecord me={me} />}
    </BusinessShell>
  );
}

export function StocktakesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Stocktakes me={me} />}
    </BusinessShell>
  );
}

export function StocktakePage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <StocktakeRecord me={me} />}
    </BusinessShell>
  );
}

export function TransfersPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Transfers me={me} />}
    </BusinessShell>
  );
}

export function TransferPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <TransferRecord me={me} />}
    </BusinessShell>
  );
}

export function ExpiryPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Expiry me={me} />}
    </BusinessShell>
  );
}

export function BatchBuyersPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <BatchBuyers me={me} />}
    </BusinessShell>
  );
}

export function ReceiptsPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Receipts me={me} />}
    </BusinessShell>
  );
}

export function InvoicesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Invoices me={me} />}
    </BusinessShell>
  );
}

export function InvoicePage() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <InvoiceRecord me={me} id={invoiceId} />}
    </BusinessShell>
  );
}

export function EditInvoicePage() {
  const { invoiceId } = useParams<{ invoiceId?: string }>();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => (
        <EditInvoice me={me} {...(invoiceId ? { id: invoiceId } : {})} />
      )}
    </BusinessShell>
  );
}

export function SuppliersPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <Suppliers me={me} />}
    </BusinessShell>
  );
}

export function SupplierPage() {
  const { supplierId } = useParams<{ supplierId: string }>();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <SupplierRecord me={me} supplierId={supplierId} />}
    </BusinessShell>
  );
}

export function ReceiveStockPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => (
        <ReceiveStock
          me={me}
          shown={(receipt) => <ReceiptLines receipt={receipt} />}
        />
      )}
    </BusinessShell>
  );
}

export function ReceiptPage() {
  const { receiptId } = useParams<{ receiptId: string }>();
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <ReceiptRecord me={me} receiptId={receiptId} />}
    </BusinessShell>
  );
}

export function AuditPage() {
  const businessId = useBusinessId();
  return (
    <BusinessShell businessId={businessId}>
      {() => <AuditTrail businessId={businessId} />}
    </BusinessShell>
  );
}

/** A business's own address opens the first page its member may see. */
export function BusinessHome() {
  const businessId = useBusinessId();
  const router = useRouter();
  const memberships = useMembershipsQuery();
  const me = memberships.data?.find((m) => m.businessId === businessId);
  const first = me ? tabsFor(me)[0]?.href : undefined;
  useEffect(() => {
    if (first) router.replace(`/app/b/${businessId}/${first}`);
  }, [businessId, first, router]);
  return <BusinessShell businessId={businessId}>{() => null}</BusinessShell>;
}
