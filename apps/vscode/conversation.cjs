const { authorize, request } = require("./client.cjs");

// A single UTF-8 character or SSE record can span multiple network packets.
async function readStream(body, emit, allowPartial = false) {
  const decoder = new TextDecoder();
  let pending = "",
    output = "",
    finish,
    meta;
  for await (const bytes of body) {
    pending += decoder.decode(bytes, { stream: true });
    if (pending.length > 1_000_000) throw Error("Response frame too large.");
    let i;
    while ((i = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, i).trimEnd();
      pending = pending.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") {
        if (allowPartial && finish === "length")
          return { text: output, meta, truncated: true };
        if (finish !== "stop" || !output.trim())
          throw Error(
            finish === "length"
              ? "The model ended its reply early."
              : "Incomplete answer. Try again.",
          );
        return { text: output, meta };
      }
      const frame = JSON.parse(data);
      if (frame.error) throw Error(frame.error.message || "Model stopped.");
      const choice = frame.choices?.[0];
      const token = choice?.delta?.content;
      if (typeof token === "string" && token) {
        output += token;
        if (output.length > 180000) throw Error("Response too large.");
        emit(token);
      }
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (frame.nexus) meta = frame.nexus;
    }
  }
  const error = Error("Stream ended before the reply was complete.");
  error.code = "NEXUS_STREAM_EOF";
  throw error;
}
function recent(history) {
  const messages = [];
  let budget = 10000;
  for (const turn of history.slice(-8).reverse()) {
    if (turn.local || !turn.answer || turn.failed) continue;
    const pair = [
      { role: "user", content: turn.prompt },
      { role: "assistant", content: turn.answer },
    ];
    budget -= pair[0].content.length + pair[1].content.length;
    if (budget < 0) break;
    messages.unshift(...pair);
  }
  return messages;
}
async function complete(
  connection,
  {
    prompt,
    history = [],
    signal,
    emit = () => {},
    schema,
    maxTokens = 1400,
    partial = false,
  },
) {
  await authorize(connection, "vscode", signal);
  const res = await request(
    connection,
    "/chat/completions",
    {
      user: connection.user,
      nexus_editor: "selection",
      messages: [...recent(history), { role: "user", content: prompt }],
      stream: true,
      reasoning_effort: "low",
      max_tokens: maxTokens,
      ...(schema
        ? {
            temperature: 0,
            response_format: {
              type: "json_schema",
              json_schema: { name: "workspace", strict: true, schema },
            },
          }
        : {}),
    },
    signal,
  );
  const result = await readStream(res.body, emit, partial);
  if (result.meta?.status === "needs_review" || result.meta?.skill)
    throw Error("The project could not complete this request.");
  return partial ? result : result.text;
}
async function research(connection, query, signal) {
  if (!query.trim() || query.length > 500)
    throw Error("Enter a public web query of up to 500 characters.");
  await authorize(connection, "vscode", signal);
  const input = /^https:\/\/\S+$/i.test(query)
    ? { operation: "open", urls: [query] }
    : { query, readPages: true };
  const data = await request(
    connection,
    "/chat/completions",
    {
      user: connection.user,
      messages: [{ role: "user", content: query }],
      nexus_skill: { id: "research", input },
    },
    signal,
  );
  const citations = data.nexus?.citations
    ?.filter((c) => /^https:\/\//i.test(c.url))
    ?.slice(0, 5);
  if (data.nexus?.skill !== "research" || !citations?.length)
    throw Error(
      "No verified web sources. Check the project's Web research permission and SearXNG, or change the query.",
    );
  return citations.map(({ title, url, excerpt }, i) => ({
    number: i + 1,
    title,
    url,
    excerpt: excerpt?.slice(0, 400),
  }));
}
async function describe(connection, attachment, question, signal) {
  const info = await authorize(connection, "vscode", signal);
  if (!info.capabilities.editorVision)
    throw Error(
      "Enable Image understanding and VS Code in your project, install local vision and publish on the updated server.",
    );
  const data = await request(
    connection,
    "/chat/completions",
    {
      user: connection.user,
      nexus_editor: "image",
      messages: [{ role: "user", content: question.slice(0, 1800) }],
      nexus_image: { format: attachment.format, base64: attachment.base64 },
    },
    signal,
  );
  const result = data.choices?.[0]?.message?.content;
  if (data.nexus?.skill !== "vision" || !result?.trim())
    throw Error("Project could not analyze this image.");
  return result;
}
module.exports = { readStream, recent, complete, research, describe };
