export interface PaulBrainConfig {
  /**
   * Put in front of every paul-brain MCP tool name, e.g. 'brain_' turns `remember`
   * into `brain_remember`. Strapi's /mcp has one tool list for all plugins, and a
   * second tool with a taken name is rejected, so a prefix avoids clashes.
   * Empty by default so existing clients keep today's names.
   */
  toolPrefix: string;
}

export default {
  default: { toolPrefix: "" } satisfies PaulBrainConfig,
  validator(config: Partial<PaulBrainConfig>) {
    if (
      config.toolPrefix !== undefined &&
      !/^[a-z0-9_]*$/.test(config.toolPrefix)
    ) {
      throw new Error(
        '[paul-brain] config.toolPrefix may only use a-z, 0-9 and _ (for example "brain_")'
      );
    }
  },
};
