import type { Core } from '@strapi/strapi';
import { z } from '@strapi/utils';
import { getActionId } from '../permissions';
import { getUid } from '../types';
import { publicFileView } from '../../services/resource-file';
import { sanitizeOutput } from '../sanitize';
import { canUse } from '../utils';

export const register = (strapi: Core.Strapi) => {
  strapi.ai.mcp.registerTool({
    name: 'get_entity',
    title: 'Get Brain Entity',
    description: 'Fetch one entity by type and documentId or slug, with relations populated. Use after recall to get full details. See get_brain_guide for usage.',
    
    resolveInputSchema: () => z.object({
      type: z.enum(['note', 'person', 'project', 'decision', 'source', 'retro', 'gap', 'capability', 'rule', 'todo', 'goal', 'goal-checkin', 'resource', 'skill']).describe('Entity type'),
      identifier: z.string().describe('documentId, or slug (name for a skill)'),
    }),
    
    resolveOutputSchema: () => z.object({
      entity: z.record(z.any()).nullable(),
    }),
    
    auth: {
      policies: [{ action: getActionId('read') }],
    },
    
    createHandler: (strapi, context) => async ({ args }) => {
      // Skill instructions are gated on skill.read everywhere else (list_skills, load_skill).
      if (args.type === 'skill' && !canUse(context, 'skill.read')) {
        throw new Error('Reading a skill needs the "List and load skills" permission (skill.read) on this token.');
      }

      const uid = getUid(args.type as any);
      
      // Match the documentId, plus the slug (or a skill's name) on types that have one.
      // Filtering on a field the schema does not have makes Strapi reject the query.
      const attributes = (strapi.getModel?.(uid as any) as { attributes?: Record<string, unknown> } | undefined)?.attributes;
      const keyField = args.type === 'skill' ? 'name' : 'slug';
      const hasKeyField = attributes ? keyField in attributes : keyField === 'slug';
      const entities = await strapi.documents(uid).findMany({
        filters: {
          $or: [
            { documentId: { $eq: args.identifier } },
            ...(hasKeyField ? [{ [keyField]: { $eq: args.identifier } }] : []),
          ],
        },
        populate: '*',
        limit: 1,
      });

      const entity = entities.length > 0 ? entities[0] : null;

      let sanitized = entity;
      if (entity) {
        sanitized = await sanitizeOutput(strapi, entity, uid);
        if (!sanitized) {
          throw new Error(`The ${args.type} "${args.identifier}" exists but could not be returned safely. See the Strapi log.`);
        }
        if (args.type === 'resource' && sanitized && typeof sanitized === 'object') {
          const current = (sanitized as { file?: unknown }).file;
          if (current && typeof current === 'object') {
            sanitized = { ...(sanitized as Record<string, unknown>), file: publicFileView(current) };
          }
        }
      }

      const output = {
        entity: sanitized,
      };

      return {
        content: [
          {
            type: 'text',
            text: sanitized ? JSON.stringify(sanitized, null, 2) : 'Entity not found',
          },
        ],
        structuredContent: output,
      };
    },
  });
};
