// Cloudflare GraphQL Analytics API client for Human Website Traffic (Web Analytics / RUM) & D1 Usage.
// Uses a single read-only API token (`CF_ANALYTICS_TOKEN`) with:
//   - Account -> Account Analytics: Read

const CLOUDFLARE_GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const DEFAULT_SITE_HOST = "class-m-lit.com";

export const D1_PAID_LIMITS = {
  plan: "paid",
  rowsReadPerMonth: 25_000_000_000,
  rowsWrittenPerMonth: 50_000_000,
};

function formatUtcDate(date) {
  return date.toISOString().slice(0, 10);
}

function clampDateRangeToRetention(fromDateStr, toDateStr, maxDays = 30) {
  const now = new Date();
  const todayStr = formatUtcDate(now);
  const earliest = new Date(now);
  earliest.setUTCDate(earliest.getUTCDate() - maxDays);
  const earliestStr = formatUtcDate(earliest);

  let end = toDateStr && toDateStr <= todayStr ? toDateStr : todayStr;
  let start = fromDateStr || earliestStr;
  if (start < earliestStr) start = earliestStr;
  if (start > end) start = end;

  return {
    start,
    end,
    earliestStr,
    todayStr,
    clamped: Boolean(fromDateStr && fromDateStr < earliestStr),
  };
}

function resolveSiteHost(env) {
  if (env && env.SITE_HOST) {
    return String(env.SITE_HOST).trim().toLowerCase();
  }
  if (env && env.SITE_URL) {
    try {
      return new URL(env.SITE_URL).hostname.toLowerCase();
    } catch {
      // Fall back to default host
    }
  }
  return DEFAULT_SITE_HOST;
}

let regionDisplayNames = null;
function countryCodeToLabel(code) {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) return "Unknown";
  if (clean === "T1") return "Tor Network";
  if (clean === "XX") return "Unknown";
  try {
    if (!regionDisplayNames && typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
      regionDisplayNames = new Intl.DisplayNames(["en"], { type: "region" });
    }
    if (regionDisplayNames) {
      const name = regionDisplayNames.of(clean);
      if (name && name !== clean) return `${name} (${clean})`;
    }
  } catch {
    // Fall back to raw code
  }
  return clean;
}

async function runGraphQL(token, query, variables) {
  const res = await fetch(CLOUDFLARE_GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      (payload && payload.errors && payload.errors[0] && payload.errors[0].message) ||
      `Cloudflare Analytics HTTP ${res.status}`;
    throw new Error(msg);
  }
  if (payload && Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new Error(payload.errors[0].message || "Cloudflare GraphQL query error");
  }
  return payload && payload.data;
}

async function fetchD1Usage(token, accountId, databaseId, { fromDate, toDate }) {
  if (!accountId) {
    return {
      configured: false,
      reason: "Missing CF_ACCOUNT_ID variable.",
      limits: D1_PAID_LIMITS,
    };
  }

  const range = clampDateRangeToRetention(fromDate, toDate, 30);
  // Always query the full 30-day retention window (at most 31 daily buckets) so
  // rolling 30-day usage vs. monthly Workers Paid allowances stays accurate regardless of filter.
  const queryStart = range.earliestStr;
  const queryEnd = range.todayStr;

  const query = `
    query D1Usage($accountTag: String!, $start: Date!, $end: Date!, $dbId: String!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          d1AnalyticsAdaptiveGroups(
            limit: 100
            filter: { date_geq: $start, date_leq: $end, databaseId: $dbId }
            orderBy: [date_ASC]
          ) {
            dimensions {
              date
            }
            sum {
              readQueries
              writeQueries
              rowsRead
              rowsWritten
            }
          }
        }
      }
    }
  `;

  try {
    const data = await runGraphQL(token, query, {
      accountTag: accountId,
      start: queryStart,
      end: queryEnd,
      dbId: databaseId || "",
    });

    const accounts = (data && data.viewer && data.viewer.accounts) || [];
    const groups = (accounts[0] && accounts[0].d1AnalyticsAdaptiveGroups) || [];

    const today = {
      date: range.todayStr,
      readQueries: 0,
      writeQueries: 0,
      rowsRead: 0,
      rowsWritten: 0,
    };

    const monthly = {
      from: range.earliestStr,
      to: range.todayStr,
      readQueries: 0,
      writeQueries: 0,
      rowsRead: 0,
      rowsWritten: 0,
    };

    const days = [];
    let periodReadQueries = 0;
    let periodWriteQueries = 0;
    let periodRowsRead = 0;
    let periodRowsWritten = 0;

    for (const group of groups) {
      const date = group.dimensions && group.dimensions.date;
      const sum = group.sum || {};
      const readQueries = Number(sum.readQueries) || 0;
      const writeQueries = Number(sum.writeQueries) || 0;
      const rowsRead = Number(sum.rowsRead) || 0;
      const rowsWritten = Number(sum.rowsWritten) || 0;

      monthly.readQueries += readQueries;
      monthly.writeQueries += writeQueries;
      monthly.rowsRead += rowsRead;
      monthly.rowsWritten += rowsWritten;

      if (date === range.todayStr) {
        today.readQueries += readQueries;
        today.writeQueries += writeQueries;
        today.rowsRead += rowsRead;
        today.rowsWritten += rowsWritten;
      }

      if (date && date >= range.start && date <= range.end) {
        periodReadQueries += readQueries;
        periodWriteQueries += writeQueries;
        periodRowsRead += rowsRead;
        periodRowsWritten += rowsWritten;
        days.push({ date, readQueries, writeQueries, rowsRead, rowsWritten });
      }
    }

    return {
      configured: true,
      databaseId: databaseId || "",
      limits: D1_PAID_LIMITS,
      monthly: {
        ...monthly,
        rowsReadPct: Math.min(
          100,
          Math.round((monthly.rowsRead / D1_PAID_LIMITS.rowsReadPerMonth) * 10000) / 100
        ),
        rowsWrittenPct: Math.min(
          100,
          Math.round((monthly.rowsWritten / D1_PAID_LIMITS.rowsWrittenPerMonth) * 10000) / 100
        ),
      },
      today,
      period: {
        from: range.start,
        to: range.end,
        clamped: range.clamped,
        readQueries: periodReadQueries,
        writeQueries: periodWriteQueries,
        rowsRead: periodRowsRead,
        rowsWritten: periodRowsWritten,
        days,
      },
    };
  } catch (err) {
    return {
      configured: true,
      error: err instanceof Error ? err.message : String(err),
      limits: D1_PAID_LIMITS,
    };
  }
}

function buildFilledDailyPoints(startStr, endStr, byDateMap) {
  const points = [];
  const cursor = new Date(`${startStr}T00:00:00Z`);
  const endDate = new Date(`${endStr}T00:00:00Z`);
  while (cursor <= endDate) {
    const key = formatUtcDate(cursor);
    const entry = byDateMap.get(key) || { visits: 0, pageViews: 0 };
    points.push({
      date: key,
      visits: entry.visits,
      pageViews: entry.pageViews,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return points;
}

async function fetchHumanWebAnalytics(token, accountId, siteHost, { fromDate, toDate }) {
  if (!accountId) {
    return {
      configured: false,
      reason: "Missing CF_ACCOUNT_ID variable.",
    };
  }

  const range = clampDateRangeToRetention(fromDate, toDate, 30);
  const startIso = `${range.start}T00:00:00Z`;
  const endIso = `${range.end}T23:59:59Z`;

  // Query Cloudflare Web Analytics (RUM) filtered to real browsers (JS beacon executed),
  // non-bots (bot: 0), our site host, and excluding /admin* visits.
  const query = `
    query HumanWebAnalytics($accountTag: String!, $start: Time!, $end: Time!, $host: String!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          byHour: rumPageloadEventsAdaptiveGroups(
            limit: 1000
            filter: {
              datetime_geq: $start
              datetime_leq: $end
              requestHost: $host
              bot: 0
              requestPath_notlike: "/admin%"
            }
            orderBy: [datetimeHour_ASC]
          ) {
            count
            sum {
              visits
            }
            dimensions {
              date
              datetimeHour
            }
          }
          byCountry: rumPageloadEventsAdaptiveGroups(
            limit: 100
            filter: {
              datetime_geq: $start
              datetime_leq: $end
              requestHost: $host
              bot: 0
              requestPath_notlike: "/admin%"
            }
            orderBy: [count_DESC]
          ) {
            count
            sum {
              visits
            }
            dimensions {
              countryName
            }
          }
          byPath: rumPageloadEventsAdaptiveGroups(
            limit: 20
            filter: {
              datetime_geq: $start
              datetime_leq: $end
              requestHost: $host
              bot: 0
              requestPath_notlike: "/admin%"
            }
            orderBy: [count_DESC]
          ) {
            count
            sum {
              visits
            }
            dimensions {
              requestPath
            }
          }
        }
      }
    }
  `;

  try {
    const data = await runGraphQL(token, query, {
      accountTag: accountId,
      start: startIso,
      end: endIso,
      host: siteHost,
    });

    const accounts = (data && data.viewer && data.viewer.accounts) || [];
    const accountData = accounts[0] || {};
    const hourGroups = accountData.byHour || [];
    const countryGroups = accountData.byCountry || [];
    const pathGroups = accountData.byPath || [];

    let totalVisits = 0;
    let totalPageViews = 0;
    const byDateMap = new Map();
    const byHourUtc = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: `${String(hour).padStart(2, "0")}:00`,
      visits: 0,
      pageViews: 0,
    }));

    for (const group of hourGroups) {
      const visits = Number(group.sum && group.sum.visits) || 0;
      const pageViews = Number(group.count) || 0;
      const dateStr = group.dimensions && group.dimensions.date;
      const hourIso = group.dimensions && group.dimensions.datetimeHour;

      totalVisits += visits;
      totalPageViews += pageViews;

      if (dateStr) {
        const current = byDateMap.get(dateStr) || { visits: 0, pageViews: 0 };
        current.visits += visits;
        current.pageViews += pageViews;
        byDateMap.set(dateStr, current);
      }

      if (hourIso) {
        const d = new Date(hourIso);
        if (!Number.isNaN(d.getTime())) {
          const hr = d.getUTCHours();
          byHourUtc[hr].visits += visits;
          byHourUtc[hr].pageViews += pageViews;
        }
      }
    }

    const dailyPoints = buildFilledDailyPoints(range.start, range.end, byDateMap);

    const countryMap = new Map();
    for (const group of countryGroups) {
      const code = String((group.dimensions && group.dimensions.countryName) || "").trim().toUpperCase();
      const visits = Number(group.sum && group.sum.visits) || 0;
      const pageViews = Number(group.count) || 0;
      if (!code || (visits === 0 && pageViews === 0)) continue;
      const existing = countryMap.get(code) || { visits: 0, pageViews: 0 };
      existing.visits += visits;
      existing.pageViews += pageViews;
      countryMap.set(code, existing);
    }

    const topCountries = Array.from(countryMap.entries())
      .map(([code, stats]) => ({
        code,
        label: countryCodeToLabel(code),
        visits: stats.visits,
        pageViews: stats.pageViews,
      }))
      .sort((a, b) => b.visits - a.visits || b.pageViews - a.pageViews)
      .slice(0, 12);

    const topPages = pathGroups
      .map((group) => ({
        path: String((group.dimensions && group.dimensions.requestPath) || "/"),
        visits: Number(group.sum && group.sum.visits) || 0,
        pageViews: Number(group.count) || 0,
      }))
      .filter((p) => !p.path.startsWith("/admin"))
      .sort((a, b) => b.pageViews - a.pageViews || b.visits - a.visits)
      .slice(0, 10);

    return {
      configured: true,
      source: "web_analytics_rum",
      host: siteHost,
      range: {
        from: range.start,
        to: range.end,
        clamped: range.clamped,
      },
      totals: {
        visits: totalVisits,
        pageViews: totalPageViews,
        countriesCount: countryMap.size,
      },
      dailyPoints,
      byHourUtc,
      topCountries,
      topPages,
    };
  } catch (err) {
    return {
      configured: true,
      source: "web_analytics_rum",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchCloudflareInsights(env, { fromDate, toDate } = {}) {
  const token = String((env && env.CF_ANALYTICS_TOKEN) || "").trim();
  const accountId = String((env && env.CF_ACCOUNT_ID) || "").trim();
  const databaseId = String((env && env.D1_DATABASE_ID) || "").trim();
  const siteHost = resolveSiteHost(env);

  if (!token) {
    return {
      traffic: {
        configured: false,
        reason:
          "Add a read-only CF_ANALYTICS_TOKEN secret (Account Analytics: Read) to display human website traffic from Cloudflare Web Analytics.",
      },
      d1Usage: {
        configured: false,
        reason:
          "Add a read-only CF_ANALYTICS_TOKEN secret (Account Analytics: Read) to monitor live Cloudflare D1 rows read/written against your monthly Workers Paid allowance.",
        limits: D1_PAID_LIMITS,
      },
    };
  }

  const [traffic, d1Usage] = await Promise.all([
    fetchHumanWebAnalytics(token, accountId, siteHost, { fromDate, toDate }),
    fetchD1Usage(token, accountId, databaseId, { fromDate, toDate }),
  ]);

  return { traffic, d1Usage };
}
