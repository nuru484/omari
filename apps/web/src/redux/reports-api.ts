import type { HistoryPeriod, ReportName, Reports } from "@omari/core";

import { apiSlice } from "./api-slice";

export interface ReportQuery {
  branchId?: string;
  businessId: string;
  from: string;
  name: ReportName;
  to: string;
}

export const reportsApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    /** Said before a report is taken out, so it is on record. */
    recordReportExport: build.mutation<
      null,
      Omit<ReportQuery, "name"> & { format: "CSV" | "PRINT"; name: ReportName }
    >({
      query: ({ businessId, name, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/reports/${name}/exports`,
      }),
    }),
    /** Where the sales history of these days is downloaded, as an Excel file. */
    salesHistory: build.mutation<
      { path: string },
      HistoryPeriod & { businessId: string }
    >({
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/sales-history`,
      }),
    }),
    report: build.query<Reports[ReportName], ReportQuery>({
      // Figures move as sales arrive: a report is read again each time it is opened.
      keepUnusedDataFor: 0,
      query: ({ businessId, name, ...period }) => {
        const params = new URLSearchParams(period).toString();
        return `/businesses/${businessId}/reports/${name}?${params}`;
      },
    }),
  }),
});

export const {
  useRecordReportExportMutation,
  useReportQuery,
  useSalesHistoryMutation,
} = reportsApi;
