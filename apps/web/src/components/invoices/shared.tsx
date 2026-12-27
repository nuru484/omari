import {
  INVOICE_STATE_WORDS,
  type InvoiceKind,
  type InvoiceState,
} from "@omari/core";

import { Badge } from "@/components/ui/badge";

const TONES = {
  ACCEPTED: "success",
  DECLINED: "secondary",
  DRAFT: "secondary",
  LAPSED: "secondary",
  OVERDUE: "destructive",
  PAID: "success",
  PART_PAID: "warning",
  SENT: "outline",
  VOID: "secondary",
} as const satisfies Record<InvoiceState, string>;

export const StateBadge = ({ state }: { state: InvoiceState }) => (
  <Badge variant={TONES[state]}>{INVOICE_STATE_WORDS[state]}</Badge>
);

export const kindWord = (kind: InvoiceKind) =>
  kind === "QUOTE" ? "Quote" : "Invoice";
