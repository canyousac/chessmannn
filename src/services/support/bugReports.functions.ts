import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import { serverError } from "@/lib/server-error";

export const BUG_SCREENSHOT_BUCKET = "bug-report-screenshots";

const bugReportSchema = z.object({
  whatHappened: z.string().trim().min(1).max(4000),
  expected: z.string().trim().min(1).max(4000),
  feature: z.string().trim().min(1).max(200),
  pageUrl: z.string().max(1000).nullable(),
  userAgent: z.string().max(500).nullable(),
  screenshotPath: z.string().max(500).nullable(),
});

export type BugReportInput = z.infer<typeof bugReportSchema>;

/** Stores a bug report for the signed-in user and their active organization. */
export const submitBugReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => bugReportSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const { supabase, userId, userEmail } = context;
    // A screenshot must live in the caller's own folder.
    if (data.screenshotPath && !data.screenshotPath.startsWith(`${userId}/`)) {
      throw serverError("That screenshot could not be attached.");
    }
    let organizationId: string | null = null;
    try {
      organizationId = (await getCurrentOrganization({ supabase, userId })).id;
    } catch {
      organizationId = null;
    }
    const { data: row, error } = await supabase
      .from("bug_reports" as never)
      .insert({
        user_id: userId,
        organization_id: organizationId,
        reporter_email: userEmail ?? null,
        what_happened: data.whatHappened,
        expected: data.expected,
        feature: data.feature,
        page_url: data.pageUrl,
        user_agent: data.userAgent,
        screenshot_path: data.screenshotPath,
      } as never)
      .select("id")
      .single();
    if (error || !row) {
      throw serverError("We couldn't send your report. Please try again.", 500);
    }
    return { id: (row as { id: string }).id };
  });
