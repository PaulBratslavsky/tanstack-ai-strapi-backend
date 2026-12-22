import type { Core } from "@strapi/strapi";
import { z } from "@strapi/utils";
import { getActionId } from "../permissions";
import { getUid } from "../types";
import { stripNullish, toolRef, findAllRows } from "../utils";

/** Keep the highest version per skill name. */
export const latestPerName = <
  T extends { name: string; version?: number | null }
>(
  rows: T[]
): T[] => {
  const byName = new Map<string, T>();
  for (const row of rows) {
    const current = byName.get(row.name);
    if (!current || (row.version ?? 1) > (current.version ?? 1))
      byName.set(row.name, row);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
};

export const register = (strapi: Core.Strapi) => {
  strapi.ai.mcp.registerTool({
    name: "list_skills",
    title: "List Skills",
    description:
      `List the skills stored in the brain: name, title and when to use each one. Call it at the start of a task you are unsure how to do, then ${toolRef(strapi, "load_skill")} to get the steps. Only enabled skills are returned unless includeDrafts is true.`,

    resolveInputSchema: () =>
      z.object({
        query: z
          .string()
          .optional()
          .describe(
            "Only skills whose name, title or whenToUse contains this text"
          ),
        includeDrafts: z
          .boolean()
          .optional()
          .describe(
            "Also list disabled drafts waiting for review (default: false)"
          ),
      }),

    resolveOutputSchema: () =>
      z.object({
        skills: z.array(
          z.object({
            name: z.string(),
            title: z.string(),
            whenToUse: z.string(),
            version: z.number(),
            enabled: z.boolean(),
          })
        ),
        count: z.number(),
      }),

    auth: {
      policies: [{ action: getActionId("skill.read") }],
    },

    createHandler:
      (strapi) =>
      async ({ args }) => {
        const filters: Record<string, unknown> = {};
        if (!args.includeDrafts) filters.enabled = { $eq: true };
        if (args.query) {
          filters.$or = ["name", "title", "whenToUse"].map((field) => ({
            [field]: { $containsi: args.query },
          }));
        }

        // Read every matching row before picking versions, so no skill is left out.
        const rows = await findAllRows(strapi, getUid("skill"), {
          filters,
          fields: ["name", "title", "whenToUse", "version", "enabled"],
        });

        // Enabled skills: the highest enabled version per name. Drafts: every draft is listed.
        const enabled = latestPerName(
          rows.filter((row: any) => row.enabled) as unknown as Array<{
            name: string;
            version?: number;
          }>
        );
        const drafts = args.includeDrafts
          ? rows.filter((row: any) => !row.enabled)
          : [];

        const skills = [...enabled, ...drafts].map((row: any) => ({
          name: row.name,
          title: row.title,
          whenToUse: row.whenToUse,
          version: row.version ?? 1,
          enabled: Boolean(row.enabled),
        }));

        const output = stripNullish({ skills, count: skills.length });
        return {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
        };
      },
  });
};
