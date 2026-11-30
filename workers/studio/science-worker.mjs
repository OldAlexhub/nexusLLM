// Trusted adapter. User Python/R runs in Wasm; Deno permissions also cover the JS bridge.
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const root = fileURLToPath(new URL("./", import.meta.url));
const input = JSON.parse(await new Response(Deno.stdin.readable).text());
let output = "",
  files = [];
const append = (line) => {
  output += String(line) + "\n";
  if (output.length > 100000)
    throw Error("Analysis output exceeds 100,000 characters.");
};
const text = new TextEncoder();
const collect = async (names, read) => {
  let total = 0;
  for (const name of names) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,100}\.(csv|json|txt|md|png|svg|pdf)$/i.test(
        name,
      )
    )
      continue;
    const b = await read(name);
    total += b.length;
    if (files.length >= 8 || total > 5 * 1024 ** 2)
      throw Error("Analysis file limit is eight files and 5 MB.");
    files.push({ name, base64: Buffer.from(b).toString("base64") });
  }
};
try {
  if (input.language === "python") {
    globalThis.require = createRequire(import.meta.url);
    globalThis.__dirname = root + "pyodide/";
    const { loadPyodide } = await import("./pyodide/pyodide.mjs");
    const py = await loadPyodide({
      indexURL: root + "pyodide/",
      stdout: append,
      stderr: append,
      stdin: () => null,
    });
    await py.loadPackage(
      ["numpy", "pandas", "scipy", "scikit-learn", "matplotlib"],
      { messageCallback: () => {}, errorCallback: append },
    );
    py.FS.mkdir("/input");
    py.FS.mkdir("/output");
    py.FS.writeFile("/input/data.csv", text.encode(input.csv));
    await py.runPythonAsync(
      'import os\nos.chdir("/output")\nimport matplotlib\nmatplotlib.use("Agg")',
    );
    await py.runPythonAsync(input.code);
    await collect(py.FS.readdir("/output"), (n) =>
      py.FS.readFile("/output/" + n),
    );
  } else if (input.language === "r") {
    const { WebR } = await import("./webr/dist/webr.mjs");
    const r = new WebR({ interactive: false });
    await r.init();
    try {
      await r.FS.mkdir("/input");
      await r.FS.mkdir("/output");
      await r.FS.writeFile("/input/data.csv", text.encode(input.csv));
      await r.evalRVoid(
        'setwd("/output"); options(device = function(...) grDevices::pdf(file="Rplots.pdf", ...))',
      );
      const shelf = await new r.Shelter();
      const result = await shelf.captureR(input.code, {
        withAutoprint: true,
        captureStreams: true,
        captureGraphics: false,
      });
      for (const item of result.output)
        if (item.type === "stdout" || item.type === "stderr") append(item.data);
      await r.evalRVoid("while(dev.cur() > 1) dev.off()");
      const names = await r.evalR('list.files("/output")');
      await collect(await names.toArray(), (n) =>
        r.FS.readFile("/output/" + n),
      );
      await shelf.purge();
    } finally {
      await r.close();
    }
  } else throw Error("Unsupported analysis language.");
  console.log(
    "NEXUS_SCIENCE_RESULT " + JSON.stringify({ ok: true, output, files }),
  );
} catch (e) {
  console.log(
    "NEXUS_SCIENCE_RESULT " +
      JSON.stringify({
        ok: false,
        error: String(e?.message ?? e).slice(0, 5000),
        output,
      }),
  );
  Deno.exit(1);
}
