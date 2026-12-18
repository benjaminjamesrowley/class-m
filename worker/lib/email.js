// Cloudflare Email Service (`env.EMAIL` send_email binding) adapter and CLASS-M email templates.
// All HTML templates use table-safe inline styles matching src/css/styles.css, paired with plain-text fallbacks.

const DEFAULT_SITE_URL = "https://class-m-lit.com";
const DEFAULT_FROM_EMAIL = "noreply@class-m-lit.com";
const DEFAULT_FROM_NAME = "CLASS-M";
const DEFAULT_CONTACT_EMAIL = "admin@class-m-lit.com";

const FONT_HUD =
  "'Space Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Courier New', monospace";
const FONT_READING = "'Newsreader', Georgia, 'Times New Roman', Times, serif";

const COLORS = {
  bgVoid: "#050608",
  bgPanel: "#090b10",
  bgElevated: "#12161f",
  inkPrimary: "#eae7df",
  inkProse: "#e4e1d8",
  inkMuted: "#989ba3",
  inkDim: "#6a707d",
  dwarfRed: "#ff5e42",
  dwarfAmber: "#ff9a62",
  btnBg: "#211212",
  borderSoft: "#2b2f39",
  borderStrong: "#484c55",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeHref(rawUrl, fallback = DEFAULT_SITE_URL) {
  const candidate = String(rawUrl || "").trim();
  if (/^https?:\/\//i.test(candidate)) {
    return candidate;
  }
  return fallback;
}

function renderMailtoLink(emailAddress) {
  const safeEmail = escapeHtml(emailAddress);
  return `<a href="mailto:${safeEmail}" style="color:${COLORS.dwarfAmber};text-decoration:underline;">${safeEmail}</a>`;
}

function normalizeSiteUrl(siteUrl, env) {
  const raw = siteUrl || (env && env.SITE_URL) || DEFAULT_SITE_URL;
  return sanitizeHref(String(raw).replace(/\/+$/, ""), DEFAULT_SITE_URL);
}

function formatMultilineHtml(text) {
  const cleaned = String(text || "").trim();
  if (!cleaned) return "";
  const paragraphs = cleaned.split(/\n{2,}/);
  return paragraphs
    .map((paragraph, idx) => {
      const marginBottom = idx === paragraphs.length - 1 ? "0" : "12px";
      return `<p style="margin:0 0 ${marginBottom} 0;font-family:${FONT_READING};font-size:15px;line-height:1.68;color:${COLORS.inkProse};">${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

function renderMetadataRows(rows) {
  const validRows = (rows || []).filter((r) => r && r.value);
  if (!validRows.length) return "";

  const rowsHtml = validRows
    .map(
      (row, idx) => `
      <tr>
        <td style="padding:${idx === 0 ? "0" : "8px"} 12px ${idx === validRows.length - 1 ? "0" : "8px"} 0;border-top:${idx === 0 ? "none" : `1px solid ${COLORS.borderSoft}`};font-family:${FONT_HUD};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${COLORS.inkMuted};vertical-align:top;white-space:nowrap;">
          ${escapeHtml(row.label)}
        </td>
        <td style="padding:${idx === 0 ? "0" : "8px"} 0 ${idx === validRows.length - 1 ? "0" : "8px"} 0;border-top:${idx === 0 ? "none" : `1px solid ${COLORS.borderSoft}`};font-family:${FONT_HUD};font-size:12px;line-height:1.5;color:${COLORS.inkPrimary};vertical-align:top;">
          ${escapeHtml(row.value)}
        </td>
      </tr>`
    )
    .join("");

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0;background-color:${COLORS.bgElevated};border:1px solid ${COLORS.borderSoft};border-radius:2px;">
      <tr>
        <td style="padding:16px 18px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${rowsHtml}
          </table>
        </td>
      </tr>
    </table>`;
}

function renderCalloutBox(label, text) {
  const bodyHtml = formatMultilineHtml(text);
  if (!bodyHtml) return "";
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0;background-color:${COLORS.bgElevated};border:1px solid ${COLORS.borderSoft};border-left:3px solid ${COLORS.dwarfRed};border-radius:2px;">
      <tr>
        <td style="padding:16px 18px;">
          <p style="margin:0 0 10px 0;font-family:${FONT_HUD};font-size:10px;letter-spacing:0.16em;text-transform:uppercase;color:${COLORS.dwarfAmber};">
            ${escapeHtml(label)}
          </p>
          ${bodyHtml}
        </td>
      </tr>
    </table>`;
}

function renderActionButton(label, href) {
  const safeHref = sanitizeHref(href);
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;">
      <tr>
        <td align="center" bgcolor="${COLORS.btnBg}" style="background-color:${COLORS.btnBg};border:1px solid ${COLORS.dwarfRed};border-radius:2px;">
          <a href="${escapeHtml(safeHref)}" target="_blank" style="display:inline-block;padding:11px 20px;font-family:${FONT_HUD};font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${COLORS.dwarfAmber};text-decoration:none;">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>`;
}

function renderEmailShell({ preheader, eyebrow, heading, bodyHtml, siteUrl, replyTo }) {
  const safeSiteUrl = sanitizeHref(siteUrl);
  const displayDomain = safeSiteUrl.replace(/^https?:\/\//i, "");
  const footerReplyLine = replyTo
    ? `<p style="margin:8px 0 0 0;font-family:${FONT_HUD};font-size:11px;line-height:1.6;color:${COLORS.inkDim};">Questions or takedown requests? Reply directly to this email or write to <a href="mailto:${escapeHtml(replyTo)}" style="color:${COLORS.dwarfAmber};text-decoration:none;">${escapeHtml(replyTo)}</a>.</p>`
    : `<p style="margin:8px 0 0 0;font-family:${FONT_HUD};font-size:11px;line-height:1.6;color:${COLORS.inkDim};">This is an automated transmission from CLASS-M.</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>${escapeHtml(heading)} — CLASS-M</title>
  <link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,wght@0,400;0,600;1,400&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
</head>
<body bgcolor="${COLORS.bgVoid}" style="margin:0;padding:0;background-color:${COLORS.bgVoid};color:${COLORS.inkPrimary};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">
    ${escapeHtml(preheader || heading)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.bgVoid}" style="background-color:${COLORS.bgVoid};width:100%;">
    <tr>
      <td align="center" style="padding:32px 16px 44px 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
          <!-- Top Brand Bar -->
          <tr>
            <td style="padding:0 0 16px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" valign="middle" style="white-space:nowrap;">
                    <a href="${escapeHtml(safeSiteUrl)}" target="_blank" style="font-family:${FONT_HUD};font-size:15px;font-weight:700;letter-spacing:0.18em;color:${COLORS.inkPrimary};text-decoration:none;">
                      <span style="color:${COLORS.dwarfRed};">&#10022;</span>&nbsp;CLASS-M
                    </a>
                  </td>
                  <td align="right" valign="middle" style="padding-left:16px;font-family:${FONT_HUD};font-size:10px;line-height:1.4;letter-spacing:0.14em;text-transform:uppercase;color:${COLORS.inkMuted};">
                    A HOME FOR THE STORIES NO ONE ELSE WANTED
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Retro Vector Card -->
          <tr>
            <td bgcolor="${COLORS.bgPanel}" style="background-color:${COLORS.bgPanel};border:1px solid ${COLORS.borderStrong};border-radius:2px;padding:30px 28px;">
              <p style="margin:0 0 10px 0;font-family:${FONT_HUD};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${COLORS.dwarfRed};">
                ${escapeHtml(eyebrow)}
              </p>
              <h1 style="margin:0 0 20px 0;font-family:${FONT_HUD};font-size:21px;line-height:1.35;letter-spacing:0.04em;color:${COLORS.inkPrimary};font-weight:700;">
                ${escapeHtml(heading)}
              </h1>
              ${bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:20px 4px 0 4px;">
              <p style="margin:0;font-family:${FONT_HUD};font-size:11px;line-height:1.6;color:${COLORS.inkMuted};">
                <span style="color:${COLORS.dwarfRed};">&#10022;</span>&nbsp;<a href="${escapeHtml(safeSiteUrl)}" target="_blank" style="color:${COLORS.inkPrimary};text-decoration:none;letter-spacing:0.1em;">CLASS-M</a> &mdash; A home for the stories no one else wanted.
                <a href="${escapeHtml(safeSiteUrl)}" target="_blank" style="color:${COLORS.dwarfAmber};text-decoration:none;">${escapeHtml(displayDomain)}</a>
              </p>
              ${footerReplyLine}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ============================================================================
// Template Builders (exported for testing / previewing)
// ============================================================================

export function buildSubmissionConfirmationEmail({
  authorName,
  title,
  submissionId,
  wordCount,
  rejectedBy = [],
  genres = [],
  promoCode = "",
  siteUrl = DEFAULT_SITE_URL,
  replyTo = "",
}) {
  const safeSiteUrl = sanitizeHref(siteUrl);
  const name = String(authorName || "Writer").trim();
  const storyTitle = String(title || "Untitled").trim();
  const refCode = submissionId ? String(submissionId).slice(0, 8).toUpperCase() : "";
  const feeLine = promoCode
    ? `Promo code ${promoCode} applied (fee waived)`
    : "Submission fee confirmed";

  const rejectionSummary =
    Array.isArray(rejectedBy) && rejectedBy.length
      ? `${rejectedBy.length} publication${rejectedBy.length === 1 ? "" : "s"} (${rejectedBy.join(", ")})`
      : "";

  const metaRows = [
    { label: "Story", value: storyTitle },
    { label: "Status", value: `${feeLine} — Queued for editorial review` },
    wordCount ? { label: "Length", value: `${wordCount} words` } : null,
    Array.isArray(genres) && genres.length ? { label: "Genres", value: genres.join(", ") } : null,
    rejectionSummary ? { label: "Rejected By", value: rejectionSummary } : null,
    refCode ? { label: "Reference", value: refCode } : null,
  ];

  const subject = `Submission received: "${storyTitle}" — CLASS-M`;
  const preheader = `We've logged "${storyTitle}" into the CLASS-M editorial queue.`;

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Dear ${escapeHtml(name)},
    </p>
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Thank you for submitting <strong style="color:${COLORS.inkPrimary};">&ldquo;${escapeHtml(storyTitle)}&rdquo;</strong> to CLASS-M. Your story has landed safely in our editorial queue.
    </p>
    ${renderMetadataRows(metaRows)}
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Because we manually check every submission, it may take up to two weeks before your story is visible on our site. We will send you another email once it's live, or if there are any issues to sort out first.
    </p>
    <p style="margin:0;font-family:${FONT_READING};font-size:15px;line-height:1.68;color:${COLORS.inkMuted};font-style:italic;">
      By submitting this story, you granted CLASS-M indefinite archival and publishing rights to your work. You retain full ownership and copyright.
      If you ever publish your story elsewhere, please credit CLASS-M. You can ask us to delist your story at any time by emailing ${renderMailtoLink(DEFAULT_CONTACT_EMAIL)}.
    </p>
    ${renderActionButton("EXPLORE THE STARFIELD →", safeSiteUrl)}`;

  const html = renderEmailShell({
    preheader,
    eyebrow: "SUBMISSION RECEIVED // QUEUED FOR REVIEW",
    heading: "Your Story Is in the Queue",
    bodyHtml,
    siteUrl: safeSiteUrl,
    replyTo,
  });

  const textLines = [
    "CLASS-M — SUBMISSION RECEIVED",
    "=============================",
    "",
    `Dear ${name},`,
    "",
    `Thank you for submitting "${storyTitle}" to CLASS-M. Your story has landed safely in our editorial queue.`,
    "",
    `Story: ${storyTitle}`,
    `Status: ${feeLine} — Queued for editorial review`,
    wordCount ? `Length: ${wordCount} words` : null,
    Array.isArray(genres) && genres.length ? `Genres: ${genres.join(", ")}` : null,
    rejectionSummary ? `Rejected By: ${rejectionSummary}` : null,
    refCode ? `Reference: ${refCode}` : null,
    "",
    "Because we manually check every submission, it may take up to two weeks before your story is visible on our site. We will send you another email once it's live, or if there are any issues to sort out first.",
    "",
    `By submitting this story, you granted CLASS-M indefinite archival and publishing rights to your work. You retain full ownership and copyright. If you ever publish your story elsewhere, please credit CLASS-M. You can ask us to delist your story at any time by emailing ${DEFAULT_CONTACT_EMAIL}.`,
    "",
    `Explore the starfield: ${safeSiteUrl}`,
    replyTo ? `Questions? Reply to ${replyTo}` : null,
  ].filter((line) => line !== null);

  return { subject, html, text: textLines.join("\n") };
}

export function buildAuthorLiveEmail({
  authorName,
  title,
  storyUrl,
  authorConstellationUrl = "",
  rejectedBy = [],
  genres = [],
  siteUrl = DEFAULT_SITE_URL,
  replyTo = "",
}) {
  const safeSiteUrl = sanitizeHref(siteUrl);
  const safeStoryUrl = sanitizeHref(storyUrl, safeSiteUrl);
  const safeAuthorUrl = authorConstellationUrl ? sanitizeHref(authorConstellationUrl, "") : "";
  const name = String(authorName || "Writer").trim();
  const storyTitle = String(title || "Untitled").trim();

  const metaRows = [
    { label: "Story", value: storyTitle },
    { label: "Direct Link", value: safeStoryUrl },
    Array.isArray(genres) && genres.length ? { label: "Genres", value: genres.join(", ") } : null,
    Array.isArray(rejectedBy) && rejectedBy.length
      ? { label: "Constellations", value: `Rejected by ${rejectedBy.join(", ")}` }
      : null,
  ];

  const subject = `Your story is live: "${storyTitle}" — CLASS-M`;
  const preheader = `"${storyTitle}" is now shining in the CLASS-M 3D starfield.`;

  const authorConstellationHtml = safeAuthorUrl
    ? ` If you have published multiple stories with us, you can share your author constellation, too: <a href="${escapeHtml(safeAuthorUrl)}" target="_blank" style="color:${COLORS.dwarfAmber};text-decoration:underline;word-break:break-word;overflow-wrap:anywhere;">${escapeHtml(safeAuthorUrl)}</a>.`
    : "";

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Dear ${escapeHtml(name)},
    </p>
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      <strong style="color:${COLORS.inkPrimary};">&ldquo;${escapeHtml(storyTitle)}&rdquo;</strong> has been successfully published to CLASS-M. Thank you for persisting in your efforts to give this story a loving home.
    </p>
    ${renderMetadataRows(metaRows)}
    ${renderActionButton("VIEW YOUR STAR ✦", safeStoryUrl)}
    <p style="margin:22px 0 0 0;font-family:${FONT_READING};font-size:15px;line-height:1.68;color:${COLORS.inkMuted};font-style:italic;">
      You can use your direct link to share your story with your friends, family or social media followers.${authorConstellationHtml}
    </p>`;

  const html = renderEmailShell({
    preheader,
    eyebrow: "SUBMISSION ACCEPTED // NOW LIVE",
    heading: "Your Story Has Been Published",
    bodyHtml,
    siteUrl: safeSiteUrl,
    replyTo,
  });

  const textLines = [
    "CLASS-M — SUBMISSION ACCEPTED",
    "=============================",
    "",
    `Dear ${name},`,
    "",
    `"${storyTitle}" has been successfully published to CLASS-M. Thank you for persisting in your efforts to give this story a loving home.`,
    "",
    `View your star: ${safeStoryUrl}`,
    Array.isArray(genres) && genres.length ? `Genres: ${genres.join(", ")}` : null,
    Array.isArray(rejectedBy) && rejectedBy.length
      ? `Constellations: Rejected by ${rejectedBy.join(", ")}`
      : null,
    "",
    "You can use your direct link to share your story with your friends, family or social media followers.",
    safeAuthorUrl
      ? `If you have published multiple stories with us, you can share your author constellation, too: ${safeAuthorUrl}`
      : null,
    "",
    `CLASS-M: ${safeSiteUrl}`,
    replyTo ? `Questions? Reply to ${replyTo}` : null,
  ].filter((line) => line !== null);

  return { subject, html, text: textLines.join("\n") };
}

export function buildAuthorDeclinedEmail({
  authorName,
  title,
  reason,
  siteUrl = DEFAULT_SITE_URL,
  replyTo = "",
}) {
  const safeSiteUrl = sanitizeHref(siteUrl);
  const name = String(authorName || "Writer").trim();
  const storyTitle = String(title || "Untitled").trim();
  const cleanReason = String(reason || "").trim();

  const subject = `Update on your submission: "${storyTitle}" — CLASS-M`;
  const preheader = `Editorial update regarding your CLASS-M submission "${storyTitle}".`;

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Dear ${escapeHtml(name)},
    </p>
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Thank you for sending <strong style="color:${COLORS.inkPrimary};">&ldquo;${escapeHtml(storyTitle)}&rdquo;</strong> to CLASS-M. After reviewing your submission, we are unable to add it to the starfield at this time.
    </p>
    ${renderCalloutBox("EDITORIAL NOTE", cleanReason)}
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      If you believe this decision to have been made in error, feel free to reach out to ${renderMailtoLink(DEFAULT_CONTACT_EMAIL)}.
    </p>
    <p style="margin:0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Thank you for your interest in CLASS-M.
    </p>`;

  const html = renderEmailShell({
    preheader,
    eyebrow: "EDITORIAL DECISION // DECLINED",
    heading: "Update on Your Submission",
    bodyHtml,
    siteUrl: safeSiteUrl,
    replyTo,
  });

  const textLines = [
    "CLASS-M — EDITORIAL DECISION",
    "============================",
    "",
    `Dear ${name},`,
    "",
    `Thank you for sending "${storyTitle}" to CLASS-M. After reviewing your submission, we are unable to add it to the starfield at this time.`,
    "",
    cleanReason ? "Editorial note:" : null,
    cleanReason || null,
    cleanReason ? "" : null,
    `If you believe this decision to have been made in error, feel free to reach out to ${DEFAULT_CONTACT_EMAIL}.`,
    "",
    "Thank you for your interest in CLASS-M.",
    "",
    `CLASS-M: ${safeSiteUrl}`,
    replyTo ? `Questions? Reply to ${replyTo}` : null,
  ].filter((line) => line !== null);

  return { subject, html, text: textLines.join("\n") };
}

export function buildAuthorDelistedEmail({
  authorName,
  title,
  reason,
  siteUrl = DEFAULT_SITE_URL,
  replyTo = "",
}) {
  const safeSiteUrl = sanitizeHref(siteUrl);
  const name = String(authorName || "Writer").trim();
  const storyTitle = String(title || "Untitled").trim();
  const cleanReason = String(reason || "").trim();

  const subject = `Story delisted: "${storyTitle}" — CLASS-M`;
  const preheader = `"${storyTitle}" has been removed from CLASS-M.`;

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Dear ${escapeHtml(name)},
    </p>
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Please note that <strong style="color:${COLORS.inkPrimary};">&ldquo;${escapeHtml(storyTitle)}&rdquo;</strong> has been deactivated and removed from CLASS-M.
    </p>
    ${renderCalloutBox("EDITORIAL NOTE", cleanReason)}
    <p style="margin:0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      The story's URL is still active, but now leads to a notice explaining that the story can no longer be accessed.
    </p>
    ${renderActionButton("EXPLORE OUR OTHER STORIES →", safeSiteUrl)}`;

  const html = renderEmailShell({
    preheader,
    eyebrow: "STAR DEACTIVATED // DELISTED",
    heading: "Your Story Has Been Delisted",
    bodyHtml,
    siteUrl: safeSiteUrl,
    replyTo,
  });

  const textLines = [
    "CLASS-M — STAR DEACTIVATED",
    "==========================",
    "",
    `Dear ${name},`,
    "",
    `Please note that "${storyTitle}" has been deactivated and removed from CLASS-M.`,
    "",
    cleanReason ? "Editorial note:" : null,
    cleanReason || null,
    cleanReason ? "" : null,
    "The story's URL is still active, but now leads to a notice explaining that the story can no longer be accessed.",
    "",
    `Explore our other stories: ${safeSiteUrl}`,
    replyTo ? `Questions? Reply to ${replyTo}` : null,
  ].filter((line) => line !== null);

  return { subject, html, text: textLines.join("\n") };
}

export function buildPendingReminderEmail({
  authorName,
  title,
  submissionId,
  wordCount,
  resumeUrl = "",
  siteUrl = DEFAULT_SITE_URL,
  replyTo = "",
}) {
  const safeSiteUrl = sanitizeHref(siteUrl);
  const safeResumeUrl = resumeUrl ? sanitizeHref(resumeUrl, `${safeSiteUrl}/submit/`) : `${safeSiteUrl}/submit/`;
  const hasDirectResume = Boolean(resumeUrl && /^https?:\/\//i.test(String(resumeUrl)));
  const name = String(authorName || "Writer").trim();
  const storyTitle = String(title || "Untitled").trim();
  const refCode = submissionId ? String(submissionId).slice(0, 8).toUpperCase() : "";

  const metaRows = [
    { label: "Story", value: storyTitle },
    { label: "Status", value: "Not yet submitted — payment incomplete" },
    wordCount ? { label: "Length", value: `${wordCount} words` } : null,
    refCode ? { label: "Reference", value: refCode } : null,
  ];

  const subject = `Finish your submission: "${storyTitle}" — CLASS-M`;
  const preheader = `Your draft "${storyTitle}" is saved—complete payment within 7 days to send it to our editorial queue.`;

  const ctaLabel = hasDirectResume ? "COMPLETE PAYMENT →" : "RETURN TO SUBMISSION FORM →";
  const resumeNoteHtml = hasDirectResume
    ? `Your story, bio, and rejection details are already saved—click below to pick up right at payment without re-entering anything.`
    : `You can return to our submission page anytime to finish submitting your story.`;

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      Dear ${escapeHtml(name)},
    </p>
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      It looks like you started submitting <strong style="color:${COLORS.inkPrimary};">&ldquo;${escapeHtml(storyTitle)}&rdquo;</strong> to CLASS-M a couple of days ago, but payment wasn&rsquo;t completed—so your story hasn&rsquo;t entered our editorial queue yet.
    </p>
    ${renderMetadataRows(metaRows)}
    <p style="margin:0 0 16px 0;font-family:${FONT_READING};font-size:16px;line-height:1.72;color:${COLORS.inkProse};">
      ${resumeNoteHtml}
    </p>
    ${renderActionButton(ctaLabel, safeResumeUrl)}
    <p style="margin:22px 0 0 0;font-family:${FONT_READING};font-size:15px;line-height:1.68;color:${COLORS.inkMuted};font-style:italic;">
      If you&rsquo;ve decided not to submit, no action is needed—this unfinished draft will be automatically deleted in 7 days. If you ran into any issue at checkout, feel free to reach out to ${renderMailtoLink(DEFAULT_CONTACT_EMAIL)}.
    </p>`;

  const html = renderEmailShell({
    preheader,
    eyebrow: "UNFINISHED SUBMISSION // REMINDER",
    heading: "Your Story Is Still Waiting",
    bodyHtml,
    siteUrl: safeSiteUrl,
    replyTo,
  });

  const textLines = [
    "CLASS-M — UNFINISHED SUBMISSION REMINDER",
    "========================================",
    "",
    `Dear ${name},`,
    "",
    `It looks like you started submitting "${storyTitle}" to CLASS-M a couple of days ago, but payment wasn't completed—so your story hasn't entered our editorial queue yet.`,
    "",
    `Story: ${storyTitle}`,
    wordCount ? `Length: ${wordCount} words` : null,
    refCode ? `Reference: ${refCode}` : null,
    "",
    hasDirectResume
      ? `Your story, bio, and rejection details are already saved. Complete payment here: ${safeResumeUrl}`
      : `Return to submit your story here: ${safeResumeUrl}`,
    "",
    `If you've decided not to submit, no action is needed—this unfinished draft will be automatically deleted in 7 days. If you ran into any issue at checkout, feel free to email ${DEFAULT_CONTACT_EMAIL}.`,
    "",
    `CLASS-M: ${safeSiteUrl}`,
    replyTo ? `Questions? Reply to ${replyTo}` : null,
  ].filter((line) => line !== null);

  return { subject, html, text: textLines.join("\n") };
}

// ============================================================================
// Cloudflare Email Service Sender
// ============================================================================

async function sendViaCloudflare(env, { to, subject, html, text, template }) {
  if (!env || !env.EMAIL) {
    return { skipped: true, reason: "Email binding (EMAIL) is not configured" };
  }

  const recipient = String(to || "").trim();
  if (!recipient) {
    return { skipped: true, reason: "Missing recipient email address" };
  }

  const fromEmail = String(env.EMAIL_FROM || DEFAULT_FROM_EMAIL).trim();
  const fromName = String(env.EMAIL_FROM_NAME || DEFAULT_FROM_NAME).trim();
  const replyTo = String(env.EMAIL_REPLY_TO || "").trim();

  const message = {
    to: recipient,
    from: {
      email: fromEmail,
      name: fromName,
    },
    subject,
    html,
    text,
  };

  if (replyTo) {
    message.replyTo = {
      email: replyTo,
      name: fromName,
    };
  }

  try {
    const response = await env.EMAIL.send(message);

    // Cloudflare Email Service returns { delivered, permanent_bounces, queued } (or undefined in some local mocks)
    const delivered = Array.isArray(response && response.delivered) ? response.delivered : [];
    const queued = Array.isArray(response && response.queued) ? response.queued : [];
    const permanentBounces = Array.isArray(response && response.permanent_bounces)
      ? response.permanent_bounces
      : [];

    if (permanentBounces.length > 0 && delivered.length === 0 && queued.length === 0) {
      console.error(
        JSON.stringify({
          event: "email_permanent_bounce",
          template,
          to: recipient,
          from: fromEmail,
          permanentBounces,
        })
      );
      return {
        sent: false,
        bounced: true,
        error: "Recipient address permanently bounced",
      };
    }

    console.log(
      JSON.stringify({
        event: "email_sent",
        template,
        to: recipient,
        from: fromEmail,
        deliveredCount: delivered.length,
        queuedCount: queued.length,
      })
    );

    return {
      sent: true,
      delivered,
      queued,
    };
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    console.error(
      JSON.stringify({
        event: "email_send_failed",
        template,
        to: recipient,
        from: fromEmail,
        error: messageText,
      })
    );
    return {
      sent: false,
      error: messageText,
    };
  }
}

export async function sendSubmissionConfirmationEmail(
  env,
  { to, authorName, title, submissionId, wordCount, rejectedBy, genres, promoCode, siteUrl }
) {
  const resolvedSiteUrl = normalizeSiteUrl(siteUrl, env);
  const replyTo = String((env && env.EMAIL_REPLY_TO) || "").trim();
  const rendered = buildSubmissionConfirmationEmail({
    authorName,
    title,
    submissionId,
    wordCount,
    rejectedBy,
    genres,
    promoCode,
    siteUrl: resolvedSiteUrl,
    replyTo,
  });
  return sendViaCloudflare(env, { to, ...rendered, template: "submission_confirmation" });
}

export async function sendAuthorLiveEmail(
  env,
  { to, authorName, title, storyUrl, authorConstellationUrl, rejectedBy, genres, siteUrl }
) {
  const resolvedSiteUrl = normalizeSiteUrl(siteUrl, env);
  const replyTo = String((env && env.EMAIL_REPLY_TO) || "").trim();
  const rendered = buildAuthorLiveEmail({
    authorName,
    title,
    storyUrl,
    authorConstellationUrl,
    rejectedBy,
    genres,
    siteUrl: resolvedSiteUrl,
    replyTo,
  });
  return sendViaCloudflare(env, { to, ...rendered, template: "story_published" });
}

export async function sendAuthorDeclinedEmail(env, { to, authorName, title, reason, siteUrl }) {
  const resolvedSiteUrl = normalizeSiteUrl(siteUrl, env);
  const replyTo = String((env && env.EMAIL_REPLY_TO) || "").trim();
  const rendered = buildAuthorDeclinedEmail({
    authorName,
    title,
    reason,
    siteUrl: resolvedSiteUrl,
    replyTo,
  });
  return sendViaCloudflare(env, { to, ...rendered, template: "story_declined" });
}

export async function sendAuthorDelistedEmail(env, { to, authorName, title, reason, siteUrl }) {
  const resolvedSiteUrl = normalizeSiteUrl(siteUrl, env);
  const replyTo = String((env && env.EMAIL_REPLY_TO) || "").trim();
  const rendered = buildAuthorDelistedEmail({
    authorName,
    title,
    reason,
    siteUrl: resolvedSiteUrl,
    replyTo,
  });
  return sendViaCloudflare(env, { to, ...rendered, template: "story_delisted" });
}

export async function sendPendingReminderEmail(
  env,
  { to, authorName, title, submissionId, wordCount, resumeUrl, siteUrl }
) {
  const resolvedSiteUrl = normalizeSiteUrl(siteUrl, env);
  const replyTo = String((env && env.EMAIL_REPLY_TO) || "").trim();
  const rendered = buildPendingReminderEmail({
    authorName,
    title,
    submissionId,
    wordCount,
    resumeUrl,
    siteUrl: resolvedSiteUrl,
    replyTo,
  });
  return sendViaCloudflare(env, { to, ...rendered, template: "pending_reminder" });
}
