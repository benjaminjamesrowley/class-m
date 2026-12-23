// Stripe REST API helpers using fetch + Web Crypto (no Node SDK required in Workers).
// Every mutating Stripe call uses a deterministic Idempotency-Key.

const STRIPE_API_BASE = "https://api.stripe.com/v1";

function stripeHeaders(env, extra = {}) {
  return {
    Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
    ...extra,
  };
}

async function parseJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function retrieveCheckoutSession(env, sessionId, { fetchImpl = fetch } = {}) {
  if (!env || !env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 503, session: null, error: "STRIPE_SECRET_KEY is not configured." };
  }
  const cleanId = String(sessionId || "").trim();
  if (!cleanId) {
    return { ok: false, status: 400, session: null, error: "Missing Stripe session ID." };
  }

  try {
    const res = await fetchImpl(
      `${STRIPE_API_BASE}/checkout/sessions/${encodeURIComponent(cleanId)}`,
      {
        method: "GET",
        headers: stripeHeaders(env),
      }
    );
    const data = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        session: null,
        error:
          (data && data.error && data.error.message) ||
          `Stripe retrieve session failed (HTTP ${res.status})`,
        errorCode: (data && data.error && data.error.code) || "",
      };
    }
    return { ok: true, status: res.status, session: data, error: "" };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      session: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function expireCheckoutSession(env, sessionId, { fetchImpl = fetch } = {}) {
  if (!env || !env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 503, session: null, error: "STRIPE_SECRET_KEY is not configured." };
  }
  const cleanId = String(sessionId || "").trim();
  if (!cleanId) {
    return { ok: false, status: 400, session: null, error: "Missing Stripe session ID." };
  }

  try {
    const res = await fetchImpl(
      `${STRIPE_API_BASE}/checkout/sessions/${encodeURIComponent(cleanId)}/expire`,
      {
        method: "POST",
        headers: stripeHeaders(env, {
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": `expire-session:${cleanId}`,
        }),
        body: "",
      }
    );
    const data = await parseJsonSafe(res);
    if (res.ok && data) {
      return { ok: true, status: res.status, session: data, error: "" };
    }

    // Stripe returns 400 if the session already expired or completed concurrently.
    // Always re-fetch the session so the caller knows its authoritative state.
    const latest = await retrieveCheckoutSession(env, cleanId, { fetchImpl });
    if (latest.ok && latest.session) {
      return {
        ok: latest.session.status === "expired",
        status: latest.status,
        session: latest.session,
        error:
          latest.session.status === "expired"
            ? ""
            : (data && data.error && data.error.message) ||
              `Session is in status "${latest.session.status}" and could not be expired.`,
      };
    }

    return {
      ok: false,
      status: res.status,
      session: null,
      error:
        (data && data.error && data.error.message) ||
        `Stripe expire session failed (HTTP ${res.status})`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      session: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function createStripeCheckoutSession(
  env,
  { submissionId, title, email, feeCents, siteUrl, idempotencyKey },
  { fetchImpl = fetch } = {}
) {
  if (!env || !env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 503, data: null, error: "STRIPE_SECRET_KEY is not configured." };
  }

  const formBody = new URLSearchParams({
    mode: "payment",
    customer_email: email,
    success_url: `${siteUrl}/submit/?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl}/submit/?status=cancelled`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(feeCents),
    "line_items[0][price_data][product_data][name]": `Class-M Story Submission: ${title}`,
    "line_items[0][price_data][product_data][description]":
      "Non-refundable Class-M story submission fee",
    "metadata[submission_id]": submissionId,
    "payment_intent_data[metadata][submission_id]": submissionId,
  });

  const headers = stripeHeaders(env, {
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (idempotencyKey) {
    headers["Idempotency-Key"] = String(idempotencyKey);
  }

  try {
    const stripeRes = await fetchImpl(`${STRIPE_API_BASE}/checkout/sessions`, {
      method: "POST",
      headers,
      body: formBody.toString(),
    });

    const stripeData = await parseJsonSafe(stripeRes);
    return {
      ok: stripeRes.ok && Boolean(stripeData && stripeData.id && stripeData.url),
      status: stripeRes.status,
      data: stripeData,
      error:
        (stripeData && stripeData.error && stripeData.error.message) ||
        (stripeRes.ok ? "" : `Stripe create session failed (HTTP ${stripeRes.status})`),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function refundPaymentIntent(
  env,
  { paymentIntentId, reason = "duplicate", idempotencyKey, metadata = {} },
  { fetchImpl = fetch } = {}
) {
  if (!env || !env.STRIPE_SECRET_KEY) {
    return { ok: false, status: 503, refund: null, error: "STRIPE_SECRET_KEY is not configured." };
  }
  const cleanPi = String(paymentIntentId || "").trim();
  if (!cleanPi) {
    return { ok: false, status: 400, refund: null, error: "Missing payment_intent ID." };
  }

  const formBody = new URLSearchParams({
    payment_intent: cleanPi,
    reason,
  });
  for (const [k, v] of Object.entries(metadata || {})) {
    if (v !== undefined && v !== null && String(v) !== "") {
      formBody.set(`metadata[${k}]`, String(v));
    }
  }

  const headers = stripeHeaders(env, {
    "Content-Type": "application/x-www-form-urlencoded",
    "Idempotency-Key": idempotencyKey || `auto-refund:${cleanPi}`,
  });

  try {
    const res = await fetchImpl(`${STRIPE_API_BASE}/refunds`, {
      method: "POST",
      headers,
      body: formBody.toString(),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        refund: null,
        error:
          (data && data.error && data.error.message) ||
          `Stripe refund failed (HTTP ${res.status})`,
        errorCode: (data && data.error && data.error.code) || "",
      };
    }
    return { ok: true, status: res.status, refund: data, error: "" };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      refund: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
