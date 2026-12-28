import { readStatementNumber } from "@omari/core";

import { htmlResponse, statementFormPage } from "@/lib/pay-html";

/** Where the number on a statement is typed, and sent on to what it confirms. */
export function GET(request: Request) {
  const typed = new URL(request.url).searchParams.get("number");
  if (typed === null) return htmlResponse(statementFormPage());
  const number = readStatementNumber(typed.slice(0, 40));
  return number
    ? new Response(null, { headers: { Location: `/s/${number}` }, status: 303 })
    : htmlResponse(statementFormPage(typed.slice(0, 40)), 404);
}
