import { readStatementNumber } from "@omari/core";

import { checkStatement } from "@/lib/pay-api";
import {
  htmlResponse,
  statementFormPage,
  statementPage,
  troublePage,
} from "@/lib/pay-html";

/** What Omari holds under a statement's number, for whoever was handed it. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ number: string }> },
) {
  const typed = (await params).number.slice(0, 40);
  const number = readStatementNumber(typed);
  try {
    const found = number && (await checkStatement(request, number));
    return found
      ? htmlResponse(statementPage(found))
      : htmlResponse(statementFormPage(typed), 404);
  } catch {
    return htmlResponse(troublePage(`/s/${number ?? ""}`), 502);
  }
}
