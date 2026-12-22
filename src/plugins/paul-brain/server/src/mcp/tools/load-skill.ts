import type { Core } from "@strapi/strapi";
import { z } from "@strapi/utils";
import { getActionId } from "../permissions";
import { getUid } from "../types";
import { stripNullish, toolRef } from "../utils";

export const register = (strapi: Core.Strapi) => {
  strapi.ai.mcp.registerTool({
    name: "load_skill",
    title: "Load Skill",
    description:
      "Load a skill by name and return its step-by-step instructions. Returns the highest enabled version unless a version is given. Follow the instructions with the tools you already have.",

    resolveInputSchema: () =>
      z.object({
        name: z
          .string()
          .describe(`Skill name from ${toolRef(strapi, "list_skills")}, e.g. "weekly-report"`),
        version: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "A specific enabled version (default: the latest enabled one)"
          ),
      }),

    resolveOutputSchema: () =>
      z.object({
        name: z.string(),
        title: z.string(),
        version: z.number(),
        whenToUse: z.string(),
        instructions: z.string(),
        tags: z.array(z.string()).optional(),
      }),

    auth: {
      policies: [{ action: getActionId("skill.read") }],
    },

    createHandler:
      (strapi) =>
      async ({ args }) => {
        const filters: Record<string, unknown> = {
          name: { $eq: args.name },
          enabled: { $eq: true },
        };
        if (args.version) filters.version = { $eq: args.version };

        const [skill] = await strapi
          .documents(getUid("skill") as any)
          .findMany({
            filters,
            sort: { version: "desc" },
            limit: 1,
          });

        if (!skill) {
          throw new Error(
            `No enabled skill named "${args.name}"${
              args.version ? ` at version ${args.version}` : ""
            }. Call ${toolRef(strapi, "list_skills")} to see the available names.`
          );
        }

        const output = stripNullish({
          name: skill.name,
          title: skill.title,
          version: skill.version ?? 1,
          whenToUse: skill.whenToUse,
          instructions: skill.instructions,
          tags: Array.isArray(skill.tags) ? skill.tags : undefined,
        });

        return {
          content: [
            {
              type: "text",
              text: `# ${skill.title} (v${output.version})\n\n${skill.instructions}`,
            },
          ],
          structuredContent: output,
        };
      },
  });
};
