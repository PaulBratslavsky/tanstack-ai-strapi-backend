import type { Core } from "@strapi/strapi";

/**
 * Sanitize a record before it leaves through MCP.
 *
 * `strapi.contentAPI.sanitize.output` needs the schema object, not the content-type
 * uid: given a uid string it throws on every call. Earlier versions passed the uid
 * and, on that error, returned the raw record. This helper looks the schema up and,
 * if sanitizing still fails, returns null so the caller drops the record instead of
 * sending it unsanitized.
 */
export const sanitizeOutput = async <T>(
  strapi: Core.Strapi,
  record: T,
  uid: string
): Promise<T | null> => {
  if (record === null || record === undefined) return null;
  try {
    const schema = strapi.getModel(uid as any);
    if (!schema) throw new Error(`Unknown content type ${uid}`);
    return (await strapi.contentAPI.sanitize.output(
      record as any,
      schema as any,
      {}
    )) as T;
  } catch (err) {
    strapi.log.warn(
      `[paul-brain] Dropped a ${uid} record that could not be sanitized: ${
        (err as Error).message
      }`
    );
    return null;
  }
};
