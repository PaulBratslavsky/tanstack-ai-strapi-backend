import type { Core } from '@strapi/strapi';
import { z } from '@strapi/utils';
import { getActionId } from '../permissions';
import { getUid } from '../types';
import { stripNullish, getTodayPST, getDaysAgoPST } from '../utils';
import { withActiveRecords } from '../../services/archive';
import { collectWaiting } from '../../services/waiting';

export const register = (strapi: Core.Strapi) => {
  strapi.ai.mcp.registerTool({
    name: 'get_briefing',
    title: 'Get Briefing',
    description: 'Get a compact session briefing with pinned/recent lessons, open retros, open gaps, P0/P1/overdue todos, recent cannot capabilities, enabled standing rules, skill counts (enabled, and drafts awaiting review; use list_skills and load_skill), and a waiting array (red approvals, yellow veto window, exhausted webhooks, stale credentials, missing token permissions). Archived notes are excluded.',
    
    resolveInputSchema: () => z.object({
      lessonLimit: z.number().optional().describe('Max number of lessons to return (default: 10)'),
      todoLimit: z.number().optional().describe('Max number of todos to return (default: 10)'),
    }),
    
    resolveOutputSchema: () => z.object({
      lessons: z.array(z.object({
        documentId: z.string(),
        title: z.string(),
        summary: z.string().optional(),
        lesson: z.string().optional(),
        pinned: z.boolean().optional(),
      })),
      openRetros: z.array(z.object({
        documentId: z.string(),
        title: z.string(),
        date: z.string().optional(),
        task: z.string().optional(),
        failure: z.string().optional(),
      })),
      openGaps: z.array(z.object({
        documentId: z.string(),
        title: z.string(),
        count: z.number(),
        request: z.string().optional(),
        whatWasNeeded: z.string().optional(),
      })),
      urgentTodos: z.array(z.object({
        documentId: z.string(),
        title: z.string(),
        priority: z.string(),
        status: z.string(),
        dueDate: z.string().optional(),
      })),
      recentCannotCapabilities: z.array(z.object({
        documentId: z.string(),
        system: z.string(),
        capability: z.string(),
        verifiedAt: z.string().optional(),
        notes: z.string().optional(),
      })),
      rules: z.array(z.object({
        documentId: z.string(),
        name: z.string(),
        match: z.string(),
        action: z.string(),
        priority: z.number(),
      })),
      waiting: z.array(z.object({
        kind: z.enum(['approval_red', 'approval_yellow', 'delivery_exhausted', 'credential_stale', 'permission_missing']),
        id: z.string(),
        summary: z.string(),
        minutesLeft: z.number().optional(),
      })),
      summary: z.object({
        lessonsCount: z.number(),
        openRetrosCount: z.number(),
        openGapsCount: z.number(),
        urgentTodosCount: z.number(),
        cannotCount: z.number(),
        rulesCount: z.number(),
        skillsEnabled: z.number(),
        skillsAwaitingReview: z.number(),
        waitingCount: z.number(),
      }),
    }),
    
    auth: {
      policies: [{ action: getActionId('brief.read') }],
    },
    
    createHandler: (strapi) => async ({ args, context }) => {
      const lessonLimit = args.lessonLimit || 10;
      const todoLimit = args.todoLimit || 10;

      const noteUid = getUid('note');
      const retroUid = getUid('retro');
      const gapUid = getUid('gap');
      const todoUid = getUid('todo');
      const capabilityUid = getUid('capability');
      const ruleUid = getUid('rule');

      // Get pinned lessons
      const pinnedLessons = await strapi.documents(noteUid).findMany({
        filters: withActiveRecords('note', {
          kind: { $eq: 'lesson' },
          pinned: { $eq: true },
        }),
        limit: lessonLimit,
        sort: ['updatedAt:desc'],
      });

      // Get recent lessons (if we need more)
      const remainingLessonSlots = lessonLimit - pinnedLessons.length;
      let recentLessons: any[] = [];
      if (remainingLessonSlots > 0) {
        recentLessons = await strapi.documents(noteUid).findMany({
          filters: withActiveRecords('note', {
            kind: { $eq: 'lesson' },
            pinned: { $ne: true },
          }),
          limit: remainingLessonSlots,
          sort: ['updatedAt:desc'],
        });
      }

      const lessons = [...pinnedLessons, ...recentLessons].map(l => stripNullish({
        documentId: l.documentId,
        title: l.title,
        summary: l.summary,
        lesson: typeof l.body === 'string' ? l.body.substring(0, 200) : undefined,
        pinned: l.pinned,
      }));

      // Get open retros
      const openRetros = await strapi.documents(retroUid).findMany({
        filters: {
          state: { $eq: 'open' },
        },
        limit: 20,
        sort: ['date:desc'],
      });

      const retros = openRetros.map(r => stripNullish({
        documentId: r.documentId,
        title: r.title,
        date: r.date,
        task: r.task,
        failure: r.failure,
      }));

      // Get open gaps sorted by count
      const openGaps = await strapi.documents(gapUid).findMany({
        filters: {
          state: { $eq: 'open' },
        },
        limit: 20,
        sort: ['count:desc', 'date:desc'],
      });

      const gaps = openGaps.map(g => stripNullish({
        documentId: g.documentId,
        title: g.title,
        count: g.count,
        request: g.request,
        whatWasNeeded: g.whatWasNeeded,
      }));

      // Get P0/P1 and overdue todos
      const todayPST = getTodayPST();
      const todos = await strapi.documents(todoUid).findMany({
        filters: {
          state: { $in: ['inbox', 'next', 'doing', 'waiting'] },
        },
        limit: 100,
        sort: ['priority:asc', 'dueDate:asc'],
      });

      const urgentTodos = todos
        .filter(t => {
          if (t.priority === 'P0' || t.priority === 'P1') return true;
          if (t.dueDate) {
            return t.dueDate < todayPST;
          }
          return false;
        })
        .slice(0, todoLimit)
        .map(t => stripNullish({
          documentId: t.documentId,
          title: t.title,
          priority: t.priority,
          status: t.state, // Map state to status for external API
          dueDate: t.dueDate,
        }));

      // Get recent 'cannot' capabilities (within last 90 days)
      const ninetyDaysAgoStr = getDaysAgoPST(90);

      const capabilities = await strapi.documents(capabilityUid).findMany({
        filters: {
          canDo: { $eq: false },
          verifiedAt: { $gte: ninetyDaysAgoStr },
        },
        limit: 10,
        sort: ['verifiedAt:desc'],
      });

      const cannotCapabilities = capabilities.map(c => stripNullish({
        documentId: c.documentId,
        system: c.system,
        capability: c.capability,
        verifiedAt: c.verifiedAt,
        notes: c.notes,
      }));

      const standingRules = await strapi.documents(ruleUid).findMany({
        filters: { enabled: { $eq: true } },
        sort: ['priority:desc'],
        limit: 20,
      });

      const rules = standingRules.map(rule => ({
        documentId: rule.documentId,
        name: rule.name || '',
        match: rule.match || '',
        action: rule.action || '',
        priority: typeof rule.priority === 'number' ? rule.priority : 0,
      }));

      const waiting = await collectWaiting(strapi, context?.userAbility);

      // Skills: how many agents can load, and how many drafts wait for Paul to enable them.
      const skillUid = getUid('skill');
      const skillRows = await strapi.documents(skillUid as any).findMany({
        fields: ['name', 'enabled'],
        limit: 1000,
      });
      const skillsEnabled = new Set(skillRows.filter((row: any) => row.enabled).map((row: any) => row.name)).size;
      const skillsAwaitingReview = skillRows.filter((row: any) => !row.enabled).length;

      const output = stripNullish({
        lessons,
        openRetros: retros,
        openGaps: gaps,
        urgentTodos,
        recentCannotCapabilities: cannotCapabilities,
        rules,
        waiting,
        summary: {
          lessonsCount: lessons.length,
          openRetrosCount: retros.length,
          openGapsCount: gaps.length,
          urgentTodosCount: urgentTodos.length,
          cannotCount: cannotCapabilities.length,
          rulesCount: rules.length,
          skillsEnabled,
          skillsAwaitingReview,
          waitingCount: waiting.length,
        },
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(output, null, 2),
          },
        ],
        structuredContent: output,
      };
    },
  });
};
