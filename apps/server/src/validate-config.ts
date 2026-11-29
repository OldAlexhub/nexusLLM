import { loadConfig } from "./config";
const config = loadConfig();
console.log(
  JSON.stringify(
    {
      valid: true,
      mode: config.nexus.managed
        ? "nexus"
        : config.dev
          ? "development"
          : "standalone",
      database: "postgresql",
      secretConfigured: config.masterKeySource === "app_secret",
      studioBuilt: !!config.studioDir,
      modelPath: config.modelsDir,
      storagePath: config.dataDir,
      warnings: config.warnings,
    },
    null,
    2,
  ),
);
