// A sign-in continuation must remain a known in-app route.
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 2000 || /[\\\u0000-\u0020\u007f]/.test(value)) return "/account";
  if (!/^\/(?:library|archive|friends|about|profile|artists\/[0-9a-fA-F-]{36}(?:\/listening)?|albums\/[a-zA-Z0-9-]+)?(?:\?[^#]*)?$/.test(value)) return "/account";
  return value;
}
