import type { Core } from "@strapi/strapi";
import { PLUGIN_NAME } from "./types";
import { tools } from "./tools";

/**
 * A view of `strapi` whose `ai.mcp.registerTool` adds the configured prefix to each
 * tool name. Everything else is the real strapi object.
 */
export const withToolPrefix = (
  strapi: Core.Strapi,
  prefix: string
): Core.Strapi => {
  if (!prefix) return strapi;
  const realMcp = strapi.ai.mcp;
  // Strapi exposes `ai.mcp` as a getter, so define properties instead of assigning them.
  const mcp = Object.create(realMcp, {
    registerTool: {
      value: (definition: { name: string }) =>
        realMcp.registerTool({
          ...definition,
          name: `${prefix}${definition.name}`,
        } as any),
    },
  });
  const ai = Object.create(strapi.ai, { mcp: { value: mcp } });
  return new Proxy(strapi, {
    get: (target, property, receiver) =>
      property === "ai" ? ai : Reflect.get(target, property, receiver),
  });
};

export const registerMcpTools = (strapi: Core.Strapi) => {
  if (!strapi.ai?.mcp?.isEnabled()) {
    strapi.log.info(
      "[paul-brain] MCP is not enabled, skipping tool registration"
    );
    return;
  }

  const prefix =
    (strapi.plugin(PLUGIN_NAME)?.config("toolPrefix") as string | undefined) ??
    "";
  const scoped = withToolPrefix(strapi, prefix);
  let registered = 0;

  for (const tool of tools) {
    try {
      tool.register(scoped);
      registered += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("already registered")) {
        strapi.log.error(
          `[paul-brain] Skipped a tool because its name is taken (${message}). Set a toolPrefix for paul-brain in config/plugins.ts, for example 'brain_'.`
        );
      } else {
        strapi.log.error(`[paul-brain] Failed to register a tool: ${message}`);
      }
    }
  }

  strapi.log.info(
    `[paul-brain] Registered ${registered} of ${tools.length} MCP tools${
      prefix ? ` with prefix "${prefix}"` : ""
    }`
  );
};
