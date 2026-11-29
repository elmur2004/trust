/** Auth constants shared by the server config, zod schemas, client forms and the seed (no server-only imports). */
export const COOKIE_PREFIX = "trust";
/** Latin, lowercase, starts with a letter (Better Auth's username plugin lowercases and only accepts [a-z0-9_.]). */
export const USERNAME_PATTERN = /^[a-z][a-z0-9_.]{2,31}$/;
export const PASSWORD_MIN = 8;
export const LOCALE_COOKIE = "locale";
