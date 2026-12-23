import { pruneExpiredAuthRateLimits } from "./auth.js";
import { sendPendingReminderEmail } from "./email.js";
import { buildFacetDeleteStatements } from "./facets.js";
import { verifyDraftSafeToDelete } from "./payments.js";
import { getResumeSigningSecret, signResumeToken } from "./utils.js";

const DEFAULT_SITE_URL = "https://class-m-lit.com";

export async function runPendingSubmissionMaintenance(env, { fetchImpl = fetch } = {}) {
  if (!env || !env.DB) {
    return { skipped: true, reason: "D1 database binding (DB) is not configured" };
  }

  const siteUrl = String(env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const signingSecret = getResumeSigningSecret(env);

  let remindersSent = 0;
  let remindersRestricted = 0;
  let remindersFailed = 0;
  let reconciledPaidCount = 0;
  let skippedUncertainCount = 0;
  let deletedCount = 0;

  // 1. Send a one-time reminder email to unfinished ("Not Submitted") drafts older than 2 days
  try {
    const { results: dueForReminder } = await env.DB.prepare(
      `SELECT id, title, author_name, email, word_count, created_at
       FROM submissions
       WHERE status = 'pending_payment'
         AND reminder_sent_at IS NULL
         AND created_at <= datetime('now', '-2 days')
       ORDER BY created_at ASC
       LIMIT 20`
    ).all();

    for (const row of dueForReminder || []) {
      let resumeUrl = `${siteUrl}/submit/`;
      if (signingSecret) {
        const sig = await signResumeToken(row.id, signingSecret);
        if (sig) {
          resumeUrl = `${siteUrl}/api/resume-checkout?id=${encodeURIComponent(row.id)}&sig=${encodeURIComponent(sig)}`;
        }
      }

      const result = await sendPendingReminderEmail(env, {
        to: row.email,
        authorName: row.author_name,
        title: row.title,
        submissionId: row.id,
        wordCount: Number(row.word_count) || 0,
        resumeUrl,
        siteUrl,
      });

      if (result && result.sent) {
        await env.DB.prepare(
          `UPDATE submissions
           SET reminder_sent_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND status = 'pending_payment' AND reminder_sent_at IS NULL`
        )
          .bind(row.id)
          .run();
        remindersSent += 1;
      } else if (
        result &&
        typeof result.error === "string" &&
        result.error.includes("E_RECIPIENT_PLAN_RESTRICTED")
      ) {
        // Avoid retrying hourly against Cloudflare Free plan external-recipient restriction;
        // row will still be cleaned up after 9 days once verified unpaid with Stripe.
        await env.DB.prepare(
          `UPDATE submissions
           SET reminder_sent_at = 'plan_restricted:' || datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND status = 'pending_payment' AND reminder_sent_at IS NULL`
        )
          .bind(row.id)
          .run();
        remindersRestricted += 1;
      } else if (result && result.bounced) {
        await env.DB.prepare(
          `UPDATE submissions
           SET reminder_sent_at = 'bounced:' || datetime('now'), updated_at = datetime('now')
           WHERE id = ? AND status = 'pending_payment' AND reminder_sent_at IS NULL`
        )
          .bind(row.id)
          .run();
        remindersFailed += 1;
      } else {
        remindersFailed += 1;
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "pending_reminder_pass_failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  // 2. Delete unfinished drafts 7 days after reminder (or 9 days after creation as a safety net),
  //    ONLY after verifying with Stripe that no session was paid and no session remains open!
  try {
    const { results: candidates } = await env.DB.prepare(
      `SELECT id, status, stripe_session_id
       FROM submissions
       WHERE status = 'pending_payment'
         AND (
           (
             reminder_sent_at IS NOT NULL
             AND reminder_sent_at NOT LIKE 'plan_restricted:%'
             AND reminder_sent_at NOT LIKE 'bounced:%'
             AND reminder_sent_at <= datetime('now', '-7 days')
           )
           OR created_at <= datetime('now', '-9 days')
         )
       ORDER BY created_at ASC
       LIMIT 20`
    ).all();

    for (const row of candidates || []) {
      const check = await verifyDraftSafeToDelete(env, row, { siteUrl, fetchImpl });

      if (check.action === "reconciled_paid") {
        reconciledPaidCount += 1;
        console.log(
          JSON.stringify({
            event: "cron_reconciled_missed_payment",
            submissionId: row.id,
          })
        );
        continue;
      }

      if (!check.safeToDelete) {
        skippedUncertainCount += 1;
        continue;
      }

      const deleteRes = await env.DB.prepare(
        "DELETE FROM submissions WHERE id = ? AND status = 'pending_payment'"
      )
        .bind(row.id)
        .run();

      if (deleteRes && deleteRes.meta && deleteRes.meta.changes > 0) {
        const facetDeletes = buildFacetDeleteStatements(env, row.id);
        if (facetDeletes.length > 0) {
          await env.DB.batch(facetDeletes).catch(() => {});
        }
        deletedCount += 1;
      }
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "pending_cleanup_pass_failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  const prunedRateLimits = await pruneExpiredAuthRateLimits(env);

  const summary = {
    remindersSent,
    remindersRestricted,
    remindersFailed,
    reconciledPaidCount,
    skippedUncertainCount,
    deletedCount,
    prunedRateLimits,
  };

  console.log(JSON.stringify({ event: "pending_maintenance_completed", ...summary }));
  return summary;
}
