import type { Core } from '@strapi/strapi';
import { brainHybridSearchTypes } from '../src/plugins/paul-brain/server/src/hybrid-search-config';

const allowedMediaTypes = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.*',
  'text/plain',
  'text/markdown',
  'text/csv',
];

const deniedTypes = [
  'image/svg+xml',
  'application/vnd.microsoft.portable-executable',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'text/x-shellscript',
  'application/x-mach-binary',
];

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => ({
  // WHERE THE PLUGIN COMES FROM depends on the environment.
  //
  // Here, in the base config, there is no `resolve`: Strapi loads the
  // `strapi-plugin-tanstack-ai` package installed from npm (package.json
  // dependencies). That is what Strapi Cloud and any production build run.
  //
  // `config/env/development/plugins.ts` adds `resolve: '../strapi-plugin-tanstack-ai'`
  // on top, so `npm run develop` uses the sibling checkout instead. Strapi
  // merges that file over this one when NODE_ENV is "development", which is
  // also what it defaults NODE_ENV to when nothing sets it.
  //
  // The two halves are gated SEPARATELY: tools are always on and pull no AI SDK
  // at all, while chat is the only thing that reaches for the ESM-only
  // `@tanstack/ai`. Chat is on by default (plugin 1.3.0+); if its key or
  // packages are missing, Strapi still boots and the TanStack AI page says what
  // to add. Set TANSTACK_AI_CHAT=false to turn it off.
  'tanstack-ai': {
    enabled: true,
    config: {
      mcp: {
        // Both keys were dead until phase 7 — declared, validated, ignored.
        // They are set to the plugin's defaults explicitly here so the demo
        // shows the surface without diverging from documented behaviour: an
        // empty prefix (neither tool collides with a built-in) and a budget
        // just under what an MCP client accepts, counted DOUBLED because every
        // result rides the wire twice.
        toolPrefix: '',
        sizeLimitBytes: 950_000,
      },
      chat: {
        enabled: env.bool('TANSTACK_AI_CHAT', true),
        provider: env('TANSTACK_AI_PROVIDER', 'anthropic'),
        model: env('TANSTACK_AI_MODEL', 'claude-sonnet-5'),
        apiKey: env('ANTHROPIC_API_KEY'),
        baseURL: env('OLLAMA_HOST'),
      },
    },
  },

  'hybrid-search': {
    enabled: true,
    resolve: './src/plugins/hybrid-search',
    config: {
      // paul-brain owns this map. The plugin does not know these types.
      types: brainHybridSearchTypes,
      similarThreshold: 0.9,
    },
  },

  'paul-brain': {
    enabled: true,
    resolve: './src/plugins/paul-brain',
    config: {
      // Prefix for every paul-brain MCP tool name ('' keeps today's names).
      // Set PAUL_BRAIN_TOOL_PREFIX=brain_ to get brain_remember, brain_load_skill, ...
      toolPrefix: env('PAUL_BRAIN_TOOL_PREFIX', ''),
    },
  },

  // OAuth 2.1 sign-in for /mcp, so ChatGPT and claude.ai connectors can connect
  // with a Strapi admin login. Admin-token bearer requests keep working unchanged.
  // Needs ENCRYPTION_KEY (config/admin.ts) and, in production, PUBLIC_URL + proxy
  // (config/env/production/server.ts) so clients find the sign-in page.
  'strapi-oauth-mcp-manager': {
    enabled: true,
  },

  'agent-bus': {
    enabled: true,
    resolve: './src/plugins/agent-bus',
  },

  'mcp-guard': {
    enabled: true,
    resolve: './src/plugins/mcp-guard',
    config: {
      // Safe defaults: observe mode, don't block existing tools
      inbound: env('MCP_GUARD_INBOUND', 'warn'),
      outbound: env('MCP_GUARD_OUTBOUND', 'warn'),
      // No tools denied by default - Paul's paul-brain tools remain accessible
      deniedTools: [],
      // Only persist events if explicitly enabled
      persist: env.bool('MCP_GUARD_PERSIST', false),
      bufferSize: 200,
    },
  },

  'users-permissions': {
    config: {
      jwtManagement: 'refresh',
      sessions: {
        httpOnly: true,
      },
    },
  },
  upload: {
    config: {
      // Resource files are capped at 25 MB. The upload plugin enforces this for every upload.
      sizeLimit: 25 * 1024 * 1024,
      security: {
        allowedTypes: allowedMediaTypes,
        deniedTypes,
      },
    },
  },
});

export default config;
