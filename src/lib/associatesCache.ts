import { AssociateItem } from "@/components/AssociatesManager";

export const ASSOCIATES_CACHE_KEY = "shreekarni_created_associates_cache_v1";
export const DELETED_ASSOCIATES_KEY = "shreekarni_deleted_associates_set_v1";

export function getDeletedSet(): Set<string> {
  return new Set();
}

export function addToDeletedSet(_id?: string | null, _memberId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(DELETED_ASSOCIATES_KEY);
  } catch {}
}

/**
 * Supabase PostgreSQL is the single source of truth.
 * Clear legacy localStorage associate cache so UI counts always match the database.
 */
export function mergeWithLocalCache(serverList: AssociateItem[]): AssociateItem[] {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(ASSOCIATES_CACHE_KEY);
      localStorage.removeItem(DELETED_ASSOCIATES_KEY);
    } catch {}
  }
  return Array.isArray(serverList) ? serverList : [];
}

export function saveToLocalCache(_newAssoc: AssociateItem | any) {
  // No-op: PostgreSQL is authoritative
}

export function removeFromLocalCache(_id: string, _memberId: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(ASSOCIATES_CACHE_KEY);
    localStorage.removeItem(DELETED_ASSOCIATES_KEY);
  } catch {}
}

export function updateInLocalCache(_id: string, _updates: Partial<AssociateItem>) {
  // No-op: PostgreSQL is authoritative
}
