import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const starredRowSchema = z.object({
  kind: z.enum(["event", "tournament"]),
  target_id: z.guid(),
});

export type StarredRow = z.infer<typeof starredRowSchema>;

function starredError(message: string): Error {
  return new Error(
    /schema cache|does not exist|could not find/i.test(message)
      ? "Starred rows needs its database update applied before it can be used."
      : message,
  );
}

export const listStarredRows = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StarredRow[]> => {
    const result = await context.supabase.from("starred_rows").select("kind,target_id");
    if (result.error) throw starredError(result.error.message);
    return (result.data ?? []) as StarredRow[];
  });

export const toggleStarredRow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => starredRowSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ starred: boolean }> => {
    const existing = await context.supabase
      .from("starred_rows")
      .select("target_id")
      .eq("kind", data.kind)
      .eq("target_id", data.target_id)
      .maybeSingle();
    if (existing.error) throw starredError(existing.error.message);
    if (existing.data) {
      const removed = await context.supabase
        .from("starred_rows")
        .delete()
        .eq("kind", data.kind)
        .eq("target_id", data.target_id);
      if (removed.error) throw starredError(removed.error.message);
      return { starred: false };
    }
    const inserted = await context.supabase.from("starred_rows").insert({
      user_id: context.userId,
      kind: data.kind,
      target_id: data.target_id,
    });
    if (inserted.error) throw starredError(inserted.error.message);
    return { starred: true };
  });

export type RowPosition = StarredRow & { position: number };

function positionError(message: string): Error {
  return new Error(
    /schema cache|does not exist|could not find/i.test(message)
      ? "Reordering needs its database update applied before it can be used."
      : message,
  );
}

export const listRowPositions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RowPosition[]> => {
    const result = await context.supabase
      .from("row_positions" as never)
      .select("kind,target_id,position");
    if (result.error) throw positionError(result.error.message);
    return (result.data ?? []) as unknown as RowPosition[];
  });

const saveOrderSchema = z.object({ rows: z.array(starredRowSchema).max(1000) });

/** Saves the full visible order; position = index in the list. */
export const saveRowPositions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveOrderSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    if (data.rows.length === 0) return { ok: true };
    const now = new Date().toISOString();
    const result = await context.supabase.from("row_positions" as never).upsert(
      data.rows.map((row, index) => ({
        user_id: context.userId,
        kind: row.kind,
        target_id: row.target_id,
        position: index,
        updated_at: now,
      })) as never,
      { onConflict: "user_id,kind,target_id" },
    );
    if (result.error) throw positionError(result.error.message);
    return { ok: true };
  });
