/**
 * Detect Supabase/PostgREST errors caused by missing tables, missing columns,
 * or stale schema cache (typically HTTP 400 or 404).
 */
export function isMissingSchemaError(error) {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  if (code === "42P01" || code === "42703" || code === "PGRST204" || code === "PGRST205") {
    return true;
  }
  const status = Number(error.status || error.statusCode || 0);
  if (status === 404) return true;
  const msg = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`.toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the") ||
    msg.includes("schema cache")
  );
}
