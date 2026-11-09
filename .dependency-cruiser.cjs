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
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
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
