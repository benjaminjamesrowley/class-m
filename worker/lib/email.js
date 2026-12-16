// Email notification adapter.
// Ready to wire into Cloudflare Email Service (`env.EMAIL` send_email binding) once a custom domain is onboarded.

export async function sendAuthorLiveEmail(env, { to, authorName, title, storyUrl, rejectedBy }) {
  if (!env.EMAIL) {
    return { skipped: true, reason: "Email notifications not enabled yet" };
  }
  return { skipped: true, reason: "Email notifications not enabled yet" };
}

export async function sendAuthorDeclinedEmail(env, { to, authorName, title, reason }) {
  if (!env.EMAIL) {
    return { skipped: true, reason: "Email notifications not enabled yet" };
  }
  return { skipped: true, reason: "Email notifications not enabled yet" };
}

export async function sendAuthorDelistedEmail(env, { to, authorName, title, reason }) {
  if (!env.EMAIL) {
    return { skipped: true, reason: "Email notifications not enabled yet" };
  }
  return { skipped: true, reason: "Email notifications not enabled yet" };
}
