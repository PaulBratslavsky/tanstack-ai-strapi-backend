import type { Core } from '@strapi/strapi';

const bootstrap = async ({ strapi }: { strapi: Core.Strapi }) => {
  // MCP tools are registered in register() (see register.ts).
  strapi.log.info('[paul-brain] Bootstrap complete');
};

export default bootstrap;
