import { fixture } from "./fixture.mjs";
const f = await fixture();
try {
  const r = await f.create({
    ...f.spec,
    formats: ["csv", "pdf", "docx", "pptx", "zip", "json", "html"],
  });
  const x = await f.until(r.id);
  console.log(
    x.status,
    x.data.used,
    x.data.nodes.map((n) => [n.id, n.ms, n.tries]),
  );
} finally {
  await f.env.cleanup();
}
