import type {
  HistoryPeriod,
  ReportName,
  Reports,
  StatementFile,
  StatementFileFormat,
  StatementPeriod,
  StatementRow,
  StatementView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Reports", "Statements"],
});

export interface ReportQuery {
  branchId?: string;
  businessId: string;
  from: string;
  name: ReportName;
  to: string;
}

export const reportsApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    /** Stops waiting for a phone that is not coming back. */
    losePhone: build.mutation<null, { businessId: string; deviceId: string }>({
      invalidatesTags: ["Reports"],
      query: ({ businessId, deviceId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/devices/${deviceId}/lost`,
      }),
    }),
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
    statements: build.query<{ statements: StatementRow[] }, string>({
      providesTags: ["Statements"],
      query: (businessId) => `/businesses/${businessId}/statements`,
    }),
    statement: build.query<StatementView, { businessId: string; id: string }>({
      query: ({ businessId, id }) =>
        `/businesses/${businessId}/statements/${id}`,
    }),
    makeStatement: build.mutation<
      StatementView,
      StatementPeriod & { businessId: string }
    >({
      invalidatesTags: ["Statements"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/statements`,
      }),
    }),
    /** Asks for a statement's file: made already, or put in the worker's queue. */
    askStatementFile: build.mutation<
      StatementFile,
      { businessId: string; format: StatementFileFormat; id: string }
    >({
      query: ({ businessId, format, id }) => ({
        body: { format },
        method: "POST",
        url: `/businesses/${businessId}/statements/${id}/files`,
      }),
    }),
    /** How a file is getting on. */
    statementFile: build.query<
      StatementFile,
      { businessId: string; fileId: string; id: string }
    >({
      keepUnusedDataFor: 0,
      query: ({ businessId, fileId, id }) =>
        `/businesses/${businessId}/statements/${id}/files/${fileId}`,
    }),
    report: build.query<Reports[ReportName], ReportQuery>({
      // Figures move as sales arrive: a report is read again each time it is opened.
      keepUnusedDataFor: 0,
      providesTags: ["Reports"],
      query: ({ businessId, name, ...period }) => {
        const params = new URLSearchParams(period).toString();
        return `/businesses/${businessId}/reports/${name}?${params}`;
      },
    }),
  }),
});

export const {
  useAskStatementFileMutation,
  useLazyStatementFileQuery,
  useLosePhoneMutation,
  useMakeStatementMutation,
  useRecordReportExportMutation,
  useReportQuery,
  useSalesHistoryMutation,
  useStatementQuery,
  useStatementsQuery,
} = reportsApi;
