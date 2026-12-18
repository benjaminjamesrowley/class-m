// Cloudflare GraphQL Analytics API client for Website Traffic & D1 Usage.
// Uses a single read-only API token (`CF_ANALYTICS_TOKEN`) with:
//   - Account -> Account Analytics: Read
//   - Zone -> Analytics: Read

const CLOUDFLARE_GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";

export const D1_FREE_LIMITS = {
  rowsReadPerDay: 5_000_000,
  rowsWrittenPerDay: 100_000,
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

  return { start, end, todayStr, clamped: Boolean(fromDateStr && fromDateStr < earliestStr) };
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
      limits: D1_FREE_LIMITS,
    };
  }

  const range = clampDateRangeToRetention(fromDate, toDate, 30);
  // Ensure today's date is always included in the query range so daily quota meters stay live
  const queryStart = range.start <= range.todayStr ? range.start : range.todayStr;
  const queryEnd = range.end >= range.todayStr ? range.end : range.todayStr;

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
      limits: D1_FREE_LIMITS,
      today: {
        ...today,
        rowsReadPct: Math.min(100, Math.round((today.rowsRead / D1_FREE_LIMITS.rowsReadPerDay) * 1000) / 10),
        rowsWrittenPct: Math.min(
          100,
          Math.round((today.rowsWritten / D1_FREE_LIMITS.rowsWrittenPerDay) * 1000) / 10
        ),
      },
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
      limits: D1_FREE_LIMITS,
    };
  }
}

async function fetchZoneTraffic(token, zoneId, { fromDate, toDate }) {
  if (!zoneId) {
    return {
      configured: false,
      reason: "Set CF_ZONE_ID (your class-m-lit.com Zone ID) to enable website traffic insights.",
    };
  }

  const range = clampDateRangeToRetention(fromDate, toDate, 30);

  // 1. Daily totals + country breakdown for selected range (up to 30 days)
  const dailyQuery = `
    query ZoneDailyTraffic($zoneTag: String!, $start: Date!, $end: Date!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1dGroups(
            limit: 40
            filter: { date_geq: $start, date_leq: $end }
            orderBy: [date_ASC]
          ) {
            dimensions {
              date
            }
            uniq {
              uniques
            }
            sum {
              requests
              pageViews
              countryMap {
                clientCountryName
                requests
              }
            }
          }
        }
      }
    }
  `;

  // 2. Hourly distribution over the last 72 hours (stays safely within Free-plan rollup window)
  const now = new Date();
  const hourlyEnd = now.toISOString();
  const hourlyStartDate = new Date(now.getTime() - 72 * 60 * 60 * 1000);
  const hourlyStart = hourlyStartDate.toISOString();

  const hourlyQuery = `
    query ZoneHourlyTraffic($zoneTag: String!, $start: Time!, $end: Time!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1hGroups(
            limit: 100
            filter: { datetime_geq: $start, datetime_leq: $end }
            orderBy: [datetimeHour_ASC]
          ) {
            dimensions {
              datetimeHour
            }
            uniq {
              uniques
            }
            sum {
              requests
              pageViews
            }
          }
        }
      }
    }
  `;

  try {
    const [dailyData, hourlyResult] = await Promise.all([
      runGraphQL(token, dailyQuery, {
        zoneTag: zoneId,
        start: range.start,
        end: range.end,
      }),
      runGraphQL(token, hourlyQuery, {
        zoneTag: zoneId,
        start: hourlyStart,
        end: hourlyEnd,
      }).catch((err) => ({ _error: err instanceof Error ? err.message : String(err) })),
    ]);

    const dailyZones = (dailyData && dailyData.viewer && dailyData.viewer.zones) || [];
    const dailyGroups = (dailyZones[0] && dailyZones[0].httpRequests1dGroups) || [];

    let totalUniques = 0;
    let totalPageViews = 0;
    let totalRequests = 0;
    const countryTotals = new Map();
    const dailyPoints = [];

    for (const group of dailyGroups) {
      const date = group.dimensions && group.dimensions.date;
      const uniques = Number(group.uniq && group.uniq.uniques) || 0;
      const requests = Number(group.sum && group.sum.requests) || 0;
      const pageViews = Number(group.sum && group.sum.pageViews) || 0;

      totalUniques += uniques;
      totalPageViews += pageViews;
      totalRequests += requests;

      if (date) {
        dailyPoints.push({ date, uniques, pageViews, requests });
      }

      const countries = (group.sum && group.sum.countryMap) || [];
      for (const c of countries) {
        const code = String(c.clientCountryName || "").trim().toUpperCase();
        const count = Number(c.requests) || 0;
        if (!code || count <= 0) continue;
        countryTotals.set(code, (countryTotals.get(code) || 0) + count);
      }
    }

    const topCountries = Array.from(countryTotals.entries())
      .map(([code, requests]) => ({
        code,
        label: countryCodeToLabel(code),
        requests,
      }))
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 12);

    // Aggregate last 72h by UTC hour of day (0..23)
    const byHourUtc = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: `${String(hour).padStart(2, "0")}:00`,
      uniques: 0,
      pageViews: 0,
      requests: 0,
    }));

    let hourlyError = null;
    if (hourlyResult && hourlyResult._error) {
      hourlyError = hourlyResult._error;
    } else {
      const hourlyZones = (hourlyResult && hourlyResult.viewer && hourlyResult.viewer.zones) || [];
      const hourlyGroups = (hourlyZones[0] && hourlyZones[0].httpRequests1hGroups) || [];
      for (const group of hourlyGroups) {
        const iso = group.dimensions && group.dimensions.datetimeHour;
        const d = iso ? new Date(iso) : null;
        if (!d || Number.isNaN(d.getTime())) continue;
        const hr = d.getUTCHours();
        byHourUtc[hr].uniques += Number(group.uniq && group.uniq.uniques) || 0;
        byHourUtc[hr].pageViews += Number(group.sum && group.sum.pageViews) || 0;
        byHourUtc[hr].requests += Number(group.sum && group.sum.requests) || 0;
      }
    }

    return {
      configured: true,
      range: {
        from: range.start,
        to: range.end,
        clamped: range.clamped,
      },
      totals: {
        uniques: totalUniques,
        pageViews: totalPageViews,
        requests: totalRequests,
      },
      dailyPoints,
      byHourUtc,
      hourlyWindowHours: 72,
      hourlyError,
      topCountries,
    };
  } catch (err) {
    return {
      configured: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchCloudflareInsights(env, { fromDate, toDate } = {}) {
  const token = String((env && env.CF_ANALYTICS_TOKEN) || "").trim();
  const accountId = String((env && env.CF_ACCOUNT_ID) || "").trim();
  const zoneId = String((env && env.CF_ZONE_ID) || "").trim();
  const databaseId = String((env && env.D1_DATABASE_ID) || "").trim();

  if (!token) {
    return {
      traffic: {
        configured: false,
        reason:
          "Add a read-only CF_ANALYTICS_TOKEN secret (Zone Analytics: Read + Account Analytics: Read) and CF_ZONE_ID to display live website traffic.",
      },
      d1Usage: {
        configured: false,
        reason:
          "Add a read-only CF_ANALYTICS_TOKEN secret (Account Analytics: Read) to monitor live Cloudflare D1 rows read/written against your daily limits.",
        limits: D1_FREE_LIMITS,
      },
    };
  }

  const [traffic, d1Usage] = await Promise.all([
    fetchZoneTraffic(token, zoneId, { fromDate, toDate }),
    fetchD1Usage(token, accountId, databaseId, { fromDate, toDate }),
  ]);

  return { traffic, d1Usage };
}
