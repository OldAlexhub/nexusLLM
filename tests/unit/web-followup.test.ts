import https from "node:https";
import { Readable } from "node:stream";
import { EventEmitter } from "node:events";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import * as transport from "../../apps/server/src/modules/integrations/transport";
import {
  personLookup,
  matchesSubject,
} from "../../apps/server/src/modules/skills/web-subject";
import {
  developer,
  webQuery,
  publicFounder,
} from "../../apps/vscode/research.cjs";

const follow = "search the web about him give me more about him";
const introduction =
  "Hello, what is your name and what do you do best, and who developed you?";
const turns = (...lines: string[]) =>
  lines.map((content, i) => ({ role: i % 2 ? "assistant" : "user", content }));
const resolve = (...lines: string[]) =>
  personLookup(webQuery(lines.at(-1)!)!.query, turns(...lines));

it("keeps app attribution separate from permissioned, name-specific web research", () => {
  for (const question of [
    "Hello, who built you ?",
    "Who developed NexusLLM?",
    "Who is your developer?",
    "Tell me about the developer of Nexus LLM",
    "Who created you?",
    "Who are your developers?",
    "What company built you?",
  ]) {
    expect(developer(question)).toMatch(/^Old Alex Hub, LLC developed/);
    expect(developer(question)).not.toContain(publicFounder.name);
    expect(developer(question)).not.toMatch(/model|Qwen|Alibaba/i);
  }
  for (const question of [
    "Who developed PostgreSQL?",
    "Who made your model?",
    "Who are you and which model do you use?",
    "Who developed you and who developed PostgreSQL?",
    "What is your name? Search for Mohamed Gad.",
    "What can you do with my files?",
    "Who owns Old Alex Hub?",
    "Who is Mohamed Gad?",
  ])
    expect(developer(question)).toBeUndefined();
  for (const q of [
    "Who is Mohamed Gad?",
    "mohamed gad",
    "tell me more about mohamed gad",
    "ok please search online about mohamed gad",
  ])
    expect(resolve(q)?.query).toEqual('"Mohamed Gad" "Old Alex Hub"');
  expect(webQuery("Tell me about Mohamed Gad offline")).toBeUndefined();
  expect(
    resolve("Search online about Mohamed Gad at Another Group")?.subject
      .company,
  ).toBe("Another Group");
});

it("keeps public subjects across follow-ups and stops on private, ambiguous or changed topics", () => {
  expect(
    resolve(
      "Who is Alex Rivera at Juniper Labs?",
      "Alex Rivera at Juniper Labs works in design.",
      follow,
    )?.query,
  ).toBe('"Alex Rivera" "Juniper Labs"');
  expect(
    resolve(
      "Who is Ada Lovelace?",
      "Ada Lovelace was a mathematician.",
      "search online about her career",
    )?.query,
  ).toBe('"Ada Lovelace" career');
  expect(
    resolve(
      "Who owns Northwind Labs?",
      "Northwind Labs is a company.",
      "search online about that company",
    )?.query,
  ).toBe('"Northwind Labs"');
  expect(
    resolve(
      "Who is Ada Lovelace?",
      "Ada Lovelace was a mathematician.",
      "search online about Grace Hopper",
    )?.query,
  ).toBe('"Grace Hopper"');
  expect(
    resolve(
      "Who owns old alex?",
      "Mohamed Gad is the founder and owner of Old Alex Hub, LLC.",
      "tell me more about him",
      "Mohamed Gad is described as a founder of Old Alex Hub.",
      follow,
    )?.query,
  ).toBe('"Mohamed Gad" "Old Alex Hub"');
  expect(resolve(follow)).toBeNull();
  expect(
    resolve(
      "Who is my client?",
      "Alex Rivera is the CEO of Juniper Labs.",
      follow,
    ),
  ).toBeNull();
  expect(
    resolve(
      "Who is Ada Lovelace?",
      "Ada Lovelace ...",
      "write code",
      "Hi",
      follow,
    ),
  ).toBeNull();
  expect(
    resolve(
      "Compare Alex Rivera and Ada Lovelace",
      "Alex Rivera and Ada Lovelace",
      follow,
    ),
  ).toBeNull();
  expect(personLookup("latest official React documentation")).toBeUndefined();
  expect(matchesSubject({ name: "Alex Rivera" }, "Alex Rivera-Lopez")).toBe(
    false,
  );
});

let env: Awaited<ReturnType<typeof testContext>>,
  tenantId: string,
  userId: string;
const queries: string[] = [],
  opened: string[] = [];
const provider = "search.example.org";
let candidates: Array<{ title: string; url: string; content?: string }> = [],
  pages: Record<string, string> = {};
beforeAll(async () => {
  env = await testContext();
  const { ctx } = env;
  tenantId = (await ctx.tenants.create("Research test")).id;
  userId = (
    await ctx.identity.createUser({
      username: "web-research-test",
      displayName: "Research test",
      password: "isolated research test phrase",
      platformRole: "owner",
    })
  ).id;
  await ctx.skills.savePreferences(tenantId, userId, {
    timeZone: "UTC",
    researchEnabled: true,
    companion: { name: "Mira", creator: true, preferences: "" },
  });
  await ctx.skills.configureProvider({
    url: "https://" + provider + "/search",
    enabled: true,
  });
  vi.spyOn(transport, "publicLookup").mockResolvedValue(() => {
    throw Error("Unexpected DNS lookup");
  });
  vi.spyOn(https, "request").mockImplementation(((
    url: URL,
    _opts: unknown,
    callback: (v: unknown) => void,
  ) => {
    return Object.assign(new EventEmitter(), {
      end() {
        const search = url.hostname === provider;
        if (search) queries.push(url.searchParams.get("q")!);
        else opened.push(url.href);
        const body = search
          ? JSON.stringify({ results: candidates })
          : pages[url.href];
        callback(
          Object.assign(Readable.from([Buffer.from(body ?? "")]), {
            statusCode: body ? 200 : 404,
            headers: {
              "content-type": search
                ? "application/json"
                : body?.startsWith("<")
                  ? "text/html"
                  : "text/plain",
            },
          }),
        );
      },
    });
  }) as typeof https.request);
});
beforeEach(() => {
  queries.length = opened.length = 0;
  candidates = [];
  pages = {};
});
afterAll(async () => {
  vi.restoreAllMocks();
  await env?.cleanup();
});

async function conversation(allowResearch?: boolean) {
  const { ctx } = env;
  const { id } = await ctx.chat.createConversation(tenantId, userId, {});
  return async (content: string) => {
    let answer = "";
    for await (const event of ctx.chat.studioSend({
      tenantId,
      userId,
      conversationId: id,
      content,
      agentConfig: null,
      allowResearch,
      signal: AbortSignal.timeout(10000),
    })) {
      if (event.event === "delta") answer += (event.data as any).text;
      if (event.event === "error") throw Error(JSON.stringify(event.data));
    }
    const last = (await ctx.chat.messages(tenantId, id)).at(-1)!;
    return { answer, last };
  };
}
function profile(name: string, company: string) {
  return (
    '<html><head><script type="application/ld+json">' +
    JSON.stringify({
      "@graph": [
        {
          "@type": "Person",
          name,
          worksFor: { name: company },
          jobTitle: "Designer",
          knowsAbout: ["Robotics"],
          email: "private@example.org",
        },
        { "@type": "Organization", name: company, founder: { name } },
      ],
    }) +
    "</script></head><body>Welcome</body></html>"
  );
}
it("answers every part of an introduction locally without attributing Nexus to a model", async () => {
  const ask = await conversation();
  for (const question of [
    introduction,
    "Who developed you? What's your name, and what can you do?",
    "Hi Nexus! Who are you and what are you best at?",
  ]) {
    const { answer, last } = await ask(question);
    expect(last.meta.skill).toBe("attribution");
    expect(answer).toContain("Nexus");
    expect(answer).toContain("Old Alex Hub, LLC");
    expect(answer).toMatch(/code|coding/i);
    expect(answer).not.toMatch(/model|Qwen|Alibaba|Mohamed Gad/i);
  }
  expect((await ask("Who owns it?")).answer).toContain(publicFounder.name);
  expect(queries).toEqual([]);
});

it("uses live page evidence for a named inquiry even with a creator profile set", async () => {
  const ask = await conversation();
  expect((await ask("Who created you?")).answer).toMatch(/^Old Alex Hub/);
  expect(queries).toEqual([]);
  candidates = [
    { title: "Mohamed Gad Taha", url: "https://example.org/insurance" },
    { title: "Mohamed Gad", url: "https://example.org/medicine" },
  ];
  pages[candidates[0]!.url] = "Mohamed Gad Taha is a financial professional.";
  pages[candidates[1]!.url] = "Mohamed Gad is a physician.";
  pages[publicFounder.url] = profile(publicFounder.name, publicFounder.company);
  const first = await ask("Who is Mohamed Gad?");
  expect(queries).toEqual(['"Mohamed Gad" "Old Alex Hub"']);
  expect(first.answer).toContain("Robotics");
  expect(JSON.stringify(first.last)).toContain("One website only");
  expect(first.answer).not.toMatch(/physician|financial|private@/);
  expect(opened).toContain(publicFounder.url);
  pages[publicFounder.url] = "Unrelated page.";
  const second = await ask(follow);
  expect(queries).toHaveLength(2);
  expect(queries[1]).toBe(queries[0]);
  expect(second.answer).toContain("couldn't verify");
  expect(second.answer).not.toMatch(/physician|financial|example.org/);
  expect(JSON.stringify(second.last)).not.toContain("moderate");
  expect(JSON.stringify(second.last)).toContain("insufficient evidence");
});
it("queries only the public subject, narrows namesakes and drops unavailable snippets", async () => {
  const ask = await conversation();
  candidates = [
    { title: "Alex Rivera", url: "https://example.org/other" },
    { title: "Alex Rivera at Juniper Labs", url: "https://example.org/right" },
    { title: "About Him", url: "https://example.org/song" },
  ];
  pages[candidates[0]!.url] = profile("Alex Rivera", "Other Group");
  pages[candidates[1]!.url] = profile("Alex Rivera", "Juniper Labs");
  expect(
    (await ask("search online about Alex Rivera at Juniper Labs")).answer,
  ).toContain("Robotics");
  expect((await ask(follow)).answer).toContain("Juniper Labs");
  expect(opened).not.toContain("https://example.org/song");
  expect(queries).toEqual([
    '"Alex Rivera" "Juniper Labs"',
    '"Alex Rivera" "Juniper Labs"',
  ]);
  expect(
    (await (await conversation())("Who is Alex Rivera?")).answer,
  ).toContain("Which organization");
  pages = {};
  expect(
    (await ask("ok please search online about Alex Rivera")).answer,
  ).toContain("couldn't verify");
});
it("continues public attribution with web research, without a link or invented biography", async () => {
  const ask = await conversation();
  expect((await ask("Who owns Old Alex Hub?")).answer).toContain(
    publicFounder.name,
  );
  pages[publicFounder.url] = profile(publicFounder.name, publicFounder.company);
  expect((await ask("Tell me more about him")).answer).toContain("Robotics");
  expect(queries).toEqual(['"Mohamed Gad" "Old Alex Hub"']);
});
it("asks a clarifying question without searching for a literal pronoun", async () => {
  const ask = await conversation();
  expect((await ask(follow)).answer).toMatch(/Who should I look up/);
  expect(queries).toEqual([]);
});
it("respects conversation-level denial on a named lookup", async () => {
  const ask = await conversation(false);
  expect((await ask("What can you tell me about Mohamed Gad?")).answer).toMatch(
    /web research|live research|research is off/i,
  );
  expect(queries).toEqual([]);
  expect(opened).toEqual([]);
});
it("does not force the publisher affiliation when the user specifies another one", async () => {
  const ask = await conversation();
  candidates = [
    { title: "Mohamed Gad at Another Group", url: "https://example.org/other" },
  ];
  pages[candidates[0]!.url] = profile(publicFounder.name, "Another Group");
  expect((await ask("Who is Mohamed Gad at Another Group?")).answer).toContain(
    "Another Group",
  );
  expect(queries).toEqual(['"Mohamed Gad" "Another Group"']);
  expect(opened).toEqual([candidates[0]!.url]);
});
