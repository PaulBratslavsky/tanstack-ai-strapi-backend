import type { Core } from "@strapi/strapi";
import { z } from "@strapi/utils";
import { getActionId } from "../permissions";
import { getUid } from "../types";
import { stripNullish } from "../utils";

export const register = (strapi: Core.Strapi) => {
  strapi.ai.mcp.registerTool({
    name: "save_skill",
    title: "Draft Skill",
    description:
      "Draft a new skill, or a new version of an existing one. The draft is saved disabled: Paul reviews it and enables it in the admin before any agent can load it. Use it when log_gap returns proposeCapability, or after a retro shows a repeatable fix.",

    resolveInputSchema: () =>
      z.object({
        name: z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .describe(
            'Lower-case name with dashes, e.g. "weekly-report". Reuse an existing name to propose a new version.'
          ),
        title: z.string().min(3),
        whenToUse: z
          .string()
          .min(10)
          .max(500)
          .describe(
            "One or two sentences: the request or situation this skill is for"
          ),
        instructions: z
          .string()
          .min(20)
          .describe(
            "Markdown steps an agent can follow with its existing tools"
          ),
        tags: z.array(z.string()).optional(),
        changeNote: z
          .string()
          .optional()
          .describe("For a new version: what changed and why"),
        gap: z
          .string()
          .optional()
          .describe("documentId of the gap this skill answers"),
        proposedBy: z
          .string()
          .optional()
          .describe("Name of the assistant drafting it"),
      }),

    resolveOutputSchema: () =>
      z.object({
        documentId: z.string(),
        name: z.string(),
        version: z.number(),
        enabled: z.boolean(),
        message: z.string(),
      }),

    auth: {
      policies: [{ action: getActionId("skill.write") }],
    },

    createHandler:
      (strapi) =>
      async ({ args }) => {
        const uid = getUid("skill") as any;
        const [latest] = await strapi.documents(uid).findMany({
          filters: { name: { $eq: args.name } },
          fields: ["version"],
          sort: { version: "desc" },
          limit: 1,
        });
        const version = (latest?.version ?? 0) + 1;

        const skill = await strapi.documents(uid).create({
          data: stripNullish({
            name: args.name,
            title: args.title,
            whenToUse: args.whenToUse,
            instructions: args.instructions,
            tags: args.tags ?? [],
            changeNote: args.changeNote,
            proposedBy: args.proposedBy,
            version,
            // Always disabled: only a person enables a skill, in the admin.
            enabled: false,
            basedOnGap: args.gap
              ? { connect: [{ documentId: args.gap }] }
              : undefined,
          }),
        });

        const output = {
          documentId: skill.documentId,
          name: args.name,
          version,
          enabled: false,
          message:
            version === 1
              ? `Drafted skill "${args.name}". It is disabled until Paul enables it in the admin (Content Manager > Skill).`
              : `Drafted version ${version} of "${args.name}". Agents keep loading the current enabled version until Paul enables this one.`,
        };

        return {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
        };
      },
  });
};
