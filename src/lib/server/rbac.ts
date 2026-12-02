// صلاحيات لوحة الإدارة. الأدوار تُخزَّن في public.user_roles وتُتحقق على الخادم فقط.
export type AppRole = "admin" | "moderator" | "finance" | "user";

export const PERMISSIONS = {
  "stats.read": ["admin", "moderator", "finance"],
  "users.read": ["admin", "moderator", "finance"],
  "users.moderate": ["admin", "moderator"], // حظر/تعطيل/تفعيل
  "users.delete": ["admin"],
  "users.roles": ["admin"],
  "points.read": ["admin", "moderator", "finance"],
  "points.adjust": ["admin"],
  "plans.manage": ["admin", "finance"],
  "subs.manage": ["admin", "finance"],
  "payments.read": ["admin", "finance"],
  "promos.manage": ["admin", "finance"],
  "ads.manage": ["admin"],
  "settings.manage": ["admin"],
  "notifications.send": ["admin", "moderator"],
  "support.manage": ["admin", "moderator"],
  "errors.read": ["admin", "moderator"],
  "audit.read": ["admin"],
} as const satisfies Record<string, readonly AppRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function hasPermission(roles: readonly string[], perm: Permission): boolean {
  const allowed = PERMISSIONS[perm] as readonly string[];
  return roles.some((r) => allowed.includes(r));
}

/** الصلاحيات التي يملكها مجموعة أدوار (لإخفاء تبويبات اللوحة في الواجهة؛ التحقق الحقيقي يتم دائماً على الخادم). */
export function permissionsFor(roles: readonly string[]): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => hasPermission(roles, p));
}

export function parseAdminEmails(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
