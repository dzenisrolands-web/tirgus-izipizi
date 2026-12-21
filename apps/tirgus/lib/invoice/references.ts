const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Never pass legacy cart keys or slugs to PostgreSQL UUID filters. */
export function uuidReference(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;
}

export function listingReference(item: { id?: unknown; listing_id?: unknown }): string | null {
  return uuidReference(item.listing_id) ?? uuidReference(item.id);
}
