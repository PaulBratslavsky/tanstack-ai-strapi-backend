import { describe, expect, it } from "vitest";
import { isHiddenFromSearch } from "../services/archive";
import { findAllRows, toolRef, canUse } from "../mcp/utils";
import { register as registerListRecent } from "../mcp/tools/list-recent";
import { register as registerListSkills } from "../mcp/tools/list-skills";

describe("skill access and paging", () => {
  it("search hides disabled skills and archived records, nothing else", () => {
    expect(isHiddenFromSearch("skill", { enabled: false })).toBe(true);
    expect(isHiddenFromSearch("skill", {})).toBe(true);
    expect(isHiddenFromSearch("skill", { enabled: true })).toBe(false);
    expect(isHiddenFromSearch("note", { archived: true })).toBe(true);
    expect(isHiddenFromSearch("note", { archived: false })).toBe(false);
    expect(isHiddenFromSearch("todo", {})).toBe(false);
  });

  it("canUse checks the token ability for a paul-brain action", () => {
    expect(
      canUse(
        { userAbility: { can: (a) => a === "plugin::paul-brain.skill.read" } },
        "skill.read"
      )
    ).toBe(true);
    expect(canUse({ userAbility: { can: () => false } }, "skill.read")).toBe(
      false
    );
    expect(canUse(undefined, "skill.read")).toBe(false);
  });

  it("toolRef adds the configured prefix", () => {
    expect(
      toolRef({ plugin: () => ({ config: () => "brain_" }) }, "load_skill")
    ).toBe("brain_load_skill");
    expect(
      toolRef({ plugin: () => ({ config: () => "" }) }, "load_skill")
    ).toBe("load_skill");
  });

  it("findAllRows reads every page", async () => {
    const all = Array.from({ length: 1203 }, (_, i) => ({ id: i }));
    const strapi = {
      documents: () => ({
        findMany: async ({ start, limit }: { start: number; limit: number }) =>
          all.slice(start, start + limit),
      }),
    };
    expect(await findAllRows(strapi, "uid", {}, 500)).toHaveLength(1203);
  });

  it("list_skills sees every enabled skill, past one page", async () => {
    const rows = Array.from({ length: 501 }, (_, i) => ({
      name: `skill-${String(i).padStart(3, "0")}`,
      title: `Skill ${i}`,
      whenToUse: "When needed",
      version: 1,
      enabled: true,
    }));
    let tool: any;
    const strapi: any = {
      ai: { mcp: { registerTool: (d: any) => (tool = d) } },
      documents: () => ({
        findMany: async ({ start = 0, limit = 500 }: any) =>
          rows.slice(start, start + limit),
      }),
    };
    registerListSkills(strapi);
    const result = await tool.createHandler(strapi)({ args: {} });
    expect(result.structuredContent.count).toBe(501);
  });

  function listRecentFor(
    can: (action: string) => boolean,
    sanitizeFails = false
  ) {
    let tool: any;
    const queried: string[] = [];
    const strapi: any = {
      ai: { mcp: { registerTool: (d: any) => (tool = d) } },
      log: { warn() {} },
      getModel: (uid: string) => ({ uid }),
      contentAPI: {
        sanitize: {
          output: async (item: any) => {
            if (sanitizeFails) throw new Error("boom");
            return item;
          },
        },
      },
      documents: (uid: string) => ({
        findMany: async () => {
          queried.push(uid);
          return [
            {
              documentId: `${uid}-1`,
              title: "t",
              updatedAt: "2026-12-01T00:00:00Z",
              enabled: true,
            },
          ];
        },
      }),
    };
    registerListRecent(strapi);
    return {
      run: (args: any) =>
        tool.createHandler(strapi, { userAbility: { can } })({ args }),
      queried,
    };
  }

  it("list_recent leaves skills out unless the token has skill.read", async () => {
    const without = listRecentFor((a) => a !== "plugin::paul-brain.skill.read");
    await without.run({});
    expect(without.queried).not.toContain("plugin::paul-brain.skill");
    await without.run({ types: ["skill", "note"] });
    expect(without.queried.filter((u) => u.endsWith(".skill"))).toHaveLength(0);

    const withRead = listRecentFor(() => true);
    await withRead.run({});
    expect(withRead.queried).toContain("plugin::paul-brain.skill");
  });

  it("list_recent reports records it could not sanitize", async () => {
    const { run } = listRecentFor(() => true, true);
    const result = await run({ types: ["note"] });
    expect(result.structuredContent.items).toEqual([]);
    expect(result.structuredContent.errors).toEqual([
      {
        type: "note",
        message:
          "A note record was left out because it could not be sanitized.",
      },
    ]);
  });
});
