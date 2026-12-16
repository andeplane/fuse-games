/** HTTP outcomes shared by the Party endpoint, transactions and room provisioning. */
export const status = {
  ok: 200,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  methodNotAllowed: 405,
  timeout: 408,
  conflict: 409,
  gone: 410,
  tooLarge: 413,
  rateLimited: 429,
  unavailable: 503,
} as const;
