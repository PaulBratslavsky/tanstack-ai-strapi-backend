import { describe, expect, it } from "vitest";
import {
  register as registerList,
  latestPerName,
} from "../mcp/tools/list-skills";
import { register as registerLoad } from "../mcp/tools/load-skill";
import { register as registerSave } from "../mcp/tools/save-skill";

type Row = Record<string, any>;

/** A fake strapi with an in-memory skill table and just enough of the Document Service. */
function fakeStrapi(rows: Row[]) {
  const created: Row[] = [];
  let tool: any;
  const matches = (row: Row, filters: Row = {}): boolean =>
    Object.entries(filters).every(([key, condition]) => {
      if (key === "$or")
        return (condition as Row[]).some((sub) => matches(row, sub));
      const c = condition as Row;
      if ("$eq" in c) return row[key] === c.$eq;
      if ("$containsi" in c)
        return String(row[key] ?? "")
          .toLowerCase()
          .includes(String(c.$containsi).toLowerCase());
      return true;
    });
  const strapi: any = {
    ai: { mcp: { registerTool: (definition: any) => (tool = definition) } },
    documents: () => ({
      async findMany({ filters, sort, limit }: Row) {
        let out = rows.filter((row) => matches(row, filters));
        if (sort?.version === "desc")
          out = out.sort((a, b) => (b.version ?? 1) - (a.version ?? 1));
        return out.slice(0, limit ?? out.length);
      },
      async create({ data }: Row) {
        const row = { documentId: `doc${rows.length + 1}`, ...data };
        rows.push(row);
        created.push(row);
        return row;
      },
    }),
  };
  return {
    strapi,
    created,
    run: (args: Row) => tool.createHandler(strapi)({ args }),
    tool: () => tool,
  };
}

const weekly = (
  version: number,
  enabled: boolean
): Row & { name: string; version: number } => ({
  documentId: `w${version}`,
  name: "weekly-report",
  title: `Weekly report v${version}`,
  whenToUse: "When Paul asks for his weekly report",
  instructions: `Steps for version ${version}`,
  version,
  enabled,
});

describe("skills", () => {
  it("latestPerName keeps the highest version of each name", () => {
    const out = latestPerName([
      weekly(1, true),
      weekly(3, true),
      weekly(2, true),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].version).toBe(3);
  });

  it("list_skills returns only the latest enabled version, drafts on request", async () => {
    const rows = [weekly(1, true), weekly(2, true), weekly(3, false)];
    const { strapi, run } = fakeStrapi(rows);
    registerList(strapi);

    const enabledOnly = await run({});
    expect(enabledOnly.structuredContent.skills).toEqual([
      expect.objectContaining({
        name: "weekly-report",
        version: 2,
        enabled: true,
      }),
    ]);

    const withDrafts = await run({ includeDrafts: true });
    expect(
      withDrafts.structuredContent.skills.map((s: Row) => [
        s.version,
        s.enabled,
      ])
    ).toEqual([
      [2, true],
      [3, false],
    ]);
  });

  it("load_skill returns the highest enabled version and never a draft", async () => {
    const { strapi, run } = fakeStrapi([
      weekly(1, true),
      weekly(2, true),
      weekly(3, false),
    ]);
    registerLoad(strapi);

    const result = await run({ name: "weekly-report" });
    expect(result.structuredContent.version).toBe(2);
    expect(result.structuredContent.instructions).toBe("Steps for version 2");

    await expect(run({ name: "weekly-report", version: 3 })).rejects.toThrow(
      /No enabled skill/
    );
    await expect(run({ name: "missing" })).rejects.toThrow(/list_skills/);
  });

  it("save_skill always saves a disabled draft with the next version number", async () => {
    const { strapi, run, created } = fakeStrapi([
      weekly(1, true),
      weekly(2, true),
    ]);
    registerSave(strapi);

    const result = await run({
      name: "weekly-report",
      title: "Weekly report",
      whenToUse: "When Paul asks for his weekly report",
      instructions: "New steps for the weekly report, with more detail",
      gap: "gap123",
    });
    expect(result.structuredContent).toEqual(
      expect.objectContaining({ version: 3, enabled: false })
    );
    expect(created[0]).toEqual(
      expect.objectContaining({
        enabled: false,
        version: 3,
        basedOnGap: { connect: [{ documentId: "gap123" }] },
      })
    );

    const fresh = await run({
      name: "triage-email",
      title: "Triage email",
      whenToUse: "When Paul asks to triage his inbox",
      instructions: "Steps to triage the inbox, one by one",
    });
    expect(fresh.structuredContent.version).toBe(1);
  });

  it("save_skill input schema rejects names that are not lower-case with dashes", () => {
    const { strapi, tool } = fakeStrapi([]);
    registerSave(strapi);
    const schema = tool().resolveInputSchema();
    const base = {
      title: "Weekly",
      whenToUse: "When Paul asks for it",
      instructions: "Some steps long enough",
    };
    expect(schema.safeParse({ ...base, name: "weekly-report" }).success).toBe(
      true
    );
    expect(schema.safeParse({ ...base, name: "Weekly Report" }).success).toBe(
      false
    );
  });
});
