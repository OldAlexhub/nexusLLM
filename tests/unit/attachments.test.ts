import { afterEach, expect, it } from "vitest";
import { testContext } from "../helpers";
import { nowIso } from "../../apps/server/src/modules/shared";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
async function environment() {
  const env = await testContext();
  cleanups.push(env.cleanup);
  const { ctx } = env;
  const user = await ctx.identity.createUser({
      username: "files-owner",
      displayName: "Owner",
      password: "correct horse attachments test",
      platformRole: "owner",
    }),
    other = await ctx.identity.createUser({
      username: "files-other",
      displayName: "Other",
      password: "correct horse another files test",
      platformRole: "owner",
    }),
    tenant = await ctx.tenants.create("Private files");
  const conversation = await ctx.chat.createConversation(
    tenant.id,
    user.id,
    {},
  );
  return { ...env, user, other, tenant, conversation };
}
it("scopes attachment read, search and deletion to the conversation owner and deduplicates concurrent uploads", async () => {
  const { ctx, user, other, tenant, conversation } = await environment();
  const bytes = Buffer.from("The support code is NEXUS-314159.");
  const results = await Promise.all([
    ctx.attachments.add(
      tenant.id,
      user.id,
      conversation.id,
      "policy.txt",
      bytes,
    ),
    ctx.attachments.add(tenant.id, user.id, conversation.id, "same.txt", bytes),
  ]);
  expect(results[0]?.id).toBe(results[1]?.id);
  const file = results[0]!;
  expect(
    await ctx.attachments.list(tenant.id, user.id, conversation.id),
  ).toHaveLength(1);
  expect(
    (
      await ctx.attachments.download(
        tenant.id,
        user.id,
        conversation.id,
        file.id,
      )
    ).content,
  ).toEqual(bytes);
  expect(
    (
      await ctx.attachments.search(
        tenant.id,
        user.id,
        conversation.id,
        "support code",
      )
    )[0]?.text,
  ).toContain("NEXUS-314159");
  await expect(
    ctx.attachments.list(tenant.id, other.id, conversation.id),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.attachments.download(tenant.id, other.id, conversation.id, file.id),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.attachments.remove(tenant.id, other.id, conversation.id, file.id),
  ).rejects.toThrow(/not found/);
  const foreign = await ctx.tenants.create("Other company");
  await expect(
    ctx.attachments.search(foreign.id, user.id, conversation.id, "support"),
  ).rejects.toThrow(/not found/);
  const otherConversation = await ctx.chat.createConversation(
    tenant.id,
    other.id,
    {},
  );
  await expect(
    ctx.db.run(
      "UPDATE conversation_attachments SET conversation_id=? WHERE id=?",
      [otherConversation.id, file.id],
    ),
  ).rejects.toThrow();
});
it("preserves files available at a branch point and cascades private bytes when a conversation is deleted", async () => {
  const { ctx, user, tenant, conversation } = await environment();
  const original = await ctx.attachments.add(
    tenant.id,
    user.id,
    conversation.id,
    "before.txt",
    Buffer.from("Original file"),
  );
  await ctx.db.run(
    "INSERT INTO messages (id,conversation_id,tenant_id,role,content,created_at) VALUES (?,?,?,?,?,?)",
    [
      "msg_branch",
      conversation.id,
      tenant.id,
      "user",
      "Read this file",
      nowIso(),
    ],
  );
  await new Promise((r) => setTimeout(r, 5));
  await ctx.attachments.add(
    tenant.id,
    user.id,
    conversation.id,
    "later.txt",
    Buffer.from("Future file"),
  );
  const branch = await ctx.chat.branch(
    tenant.id,
    user.id,
    conversation.id,
    "msg_branch",
  );
  const files = await ctx.attachments.list(tenant.id, user.id, branch.id);
  expect(files).toHaveLength(1);
  expect(files[0]?.filename).toBe("before.txt");
  expect(files[0]?.id).not.toBe(original.id);
  await ctx.chat.deleteConversation(tenant.id, user.id, conversation.id);
  expect(
    await ctx.db.get("SELECT id FROM conversation_attachments WHERE id=?", [
      original.id,
    ]),
  ).toBeUndefined();
  expect(
    (
      await ctx.attachments.download(
        tenant.id,
        user.id,
        branch.id,
        files[0]!.id,
      )
    ).content.toString(),
  ).toBe("Original file");
});
it("rejects oversize, executable binary and malformed attachments before persistence", async () => {
  const { ctx, user, tenant, conversation } = await environment();
  await expect(
    ctx.attachments.add(
      tenant.id,
      user.id,
      conversation.id,
      "large.txt",
      Buffer.alloc(5 * 1024 ** 2 + 1),
    ),
  ).rejects.toThrow(/5 MB/);
  await expect(
    ctx.attachments.add(
      tenant.id,
      user.id,
      conversation.id,
      "program.exe",
      Buffer.from("MZbinary"),
    ),
  ).rejects.toThrow();
  await expect(
    ctx.attachments.add(
      tenant.id,
      user.id,
      conversation.id,
      "bad\nname.txt",
      Buffer.from("text"),
    ),
  ).rejects.toThrow(/filename/);
  expect(
    await ctx.attachments.list(tenant.id, user.id, conversation.id),
  ).toEqual([]);
});
