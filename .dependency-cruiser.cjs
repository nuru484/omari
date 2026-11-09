/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "core-is-pure",
      comment:
        "packages/core runs under Hermes on the phone and in Node on the server: no Node built-ins, no app code, and no npm package but zod.",
      severity: "error",
      from: { path: "^packages/core/src/", pathNot: "[.]test[.]ts$" },
      to: {
        dependencyTypesNot: ["local", "type-only"],
        pathNot: "node_modules/zod/",
      },
    },
    {
      name: "core-imports-no-app",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^apps/" },
    },
    {
      name: "api-domain-is-pure",
      comment:
        "Domain code is pure TypeScript: no Prisma, Express, queue or platform infrastructure (design 5.1).",
      severity: "error",
      from: { path: "^apps/api/src/modules/[^/]+/domain/" },
      to: {
        path: "^apps/api/(generated/|src/platform/|src/modules/[^/]+/(infra|routes))|node_modules/(express|@prisma|bullmq|ioredis|pg)/",
      },
    },
    {
      name: "api-routes-reach-no-database",
      comment:
        "Routes map requests to use cases; they never touch the database or repositories.",
      severity: "error",
      from: { path: "^apps/api/src/modules/[^/]+/routes[.]ts$" },
      to: {
        path: "^apps/api/(generated/|src/platform/db[.]ts$|src/modules/[^/]+/infra/)",
      },
    },
    {
      name: "api-modules-meet-through-facades",
      comment:
        "A module reaches another only through its index.ts facade or domain events.",
      severity: "error",
      from: { path: "^apps/api/src/modules/([^/]+)/" },
      to: {
        path: "^apps/api/src/modules/[^/]+/(?!index[.]ts$)",
        pathNot: "^apps/api/src/modules/$1/",
      },
    },
    {
      name: "api-platform-sits-below-modules",
      severity: "error",
      from: { path: "^apps/api/src/platform/" },
      to: { path: "^apps/api/src/modules/" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules|/generated/" },
    exclude: {
      path: "(^|/)(dist|build|coverage|[.]next|[.]expo)/",
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default", "types"],
      mainFields: ["module", "main", "types"],
    },
  },
};
