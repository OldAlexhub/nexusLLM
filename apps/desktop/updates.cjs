const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const core = existsSync(join(__dirname, "core", "client-release.cjs"))
  ? "core"
  : "../vscode";
module.exports = require(join(__dirname, core, "client-release.cjs"))(
  readFileSync(join(__dirname, "update-key.pem")),
);
