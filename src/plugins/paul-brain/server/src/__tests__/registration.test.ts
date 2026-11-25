import { describe, expect, it } from "vitest";
import { registerMcpTools, withToolPrefix } from "../mcp";
import { sanitizeOutput } from "../mcp/sanitize";
import { tools } from "../mcp/tools";

function fakeStrapi(prefix = "", taken: string[] = []) {
  const names: string[] = [];
  const errors: string[] = [];
  // Like Strapi, expose ai.mcp through a getter only.
  const mcpService = {
    isEnabled: () => true,
    registerTool(definition: { name: string }) {
      if (taken.includes(definition.name) || names.includes(definition.name)) {
        throw new Error(
          `[MCP] Tool with name "${definition.name}" is already registered. Names must be unique.`
        );
      }
      names.push(definition.name);
    },
  };
  const ai = {};
  Object.defineProperty(ai, "mcp", { get: () => mcpService, enumerable: true });
  const strapi: any = {
    ai,
    plugin: () => ({
      config: (key: string) => (key === "toolPrefix" ? prefix : undefined),
    }),
    log: {
      info() {},
      debug() {},
      warn() {},
      error: (message: string) => errors.push(message),
    },
  };
  return { strapi, names, errors };
}

describe("tool registration", () => {
  it("registers every tool with no prefix by default", () => {
    const { strapi, names } = fakeStrapi();
    registerMcpTools(strapi);
    expect(names).toHaveLength(tools.length);
    expect(names).toContain("load_skill");
  });

  it("adds the configured prefix to every tool name", () => {
    const { strapi, names } = fakeStrapi("brain_");
    registerMcpTools(strapi);
    expect(names).toHaveLength(tools.length);
    expect(names.every((name) => name.startsWith("brain_"))).toBe(true);
    expect(names).toContain("brain_remember");
  });

  it("logs a clear message when a name is taken, and keeps going", () => {
    const { strapi, names, errors } = fakeStrapi("", ["remember"]);
    registerMcpTools(strapi);
    expect(names).toHaveLength(tools.length - 1);
    expect(errors.some((message) => message.includes("toolPrefix"))).toBe(true);
  });

  it("withToolPrefix leaves the rest of strapi untouched", () => {
    const { strapi } = fakeStrapi();
    strapi.marker = 42;
    const scoped: any = withToolPrefix(strapi, "x_");
    expect(scoped.marker).toBe(42);
    expect(scoped.ai.mcp.isEnabled()).toBe(true);
  });
});

describe("sanitizeOutput", () => {
  const base = (output: (data: any, schema: any) => any) => ({
    getModel: (uid: string) =>
      uid === "plugin::paul-brain.note" ? { uid } : undefined,
    contentAPI: { sanitize: { output } },
    log: { warn() {} },
  });

  it("passes the schema object, not the uid string", async () => {
    let received: any;
    const strapi: any = base(async (data, schema) => {
      received = schema;
      return { ...data, clean: true };
    });
    const result = await sanitizeOutput(
      strapi,
      { title: "x" },
      "plugin::paul-brain.note"
    );
    expect(received).toEqual({ uid: "plugin::paul-brain.note" });
    expect(result).toEqual({ title: "x", clean: true });
  });

  it("returns null instead of the raw record when sanitizing fails", async () => {
    const strapi: any = base(async () => {
      throw new Error("boom");
    });
    expect(
      await sanitizeOutput(strapi, { secret: "raw" }, "plugin::paul-brain.note")
    ).toBeNull();
    expect(
      await sanitizeOutput(
        strapi,
        { secret: "raw" },
        "plugin::paul-brain.unknown"
      )
    ).toBeNull();
  });
});
