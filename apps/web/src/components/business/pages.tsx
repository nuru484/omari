"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useMembershipsQuery } from "@/redux/business-api";

import { Categories } from "@/components/catalogue/categories";
import { ImportProducts } from "@/components/catalogue/import";
import { EditProduct, NewProduct } from "@/components/catalogue/product-form";
import { ProductRecord } from "@/components/catalogue/product-record";
import { ProductRegister } from "@/components/catalogue/product-register";

import { AuditTrail } from "./audit-trail";
import { BranchRegister } from "./branch-register";
import { BusinessShell, tabsFor } from "./business-shell";
import { DeviceRegister } from "./device-register";
import { StaffRegister } from "./staff-register";

const useBusinessId = () => useParams<{ businessId: string }>().businessId;

export function StaffPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <StaffRegister me={me} />}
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

export function DevicesPage() {
  return (
    <BusinessShell businessId={useBusinessId()}>
      {(me) => <DeviceRegister me={me} />}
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
