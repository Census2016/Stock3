let cachedAuth = {
  cookie: "",
  crumb: "",
  expiresAt: 0
};

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9"
};

const HTML_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};

async function getYahooAuth(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedAuth.cookie && cachedAuth.crumb && now < cachedAuth.expiresAt) {
    return cachedAuth;
  }

  const initRes = await fetch("https://fc.yahoo.com", {
    headers: HTML_HEADERS,
    redirect: "manual"
  });

  const setCookie = initRes.headers.get("set-cookie") || "";
  const cookieMatch = setCookie.match(/A[13]=[^;]+/);
  const cookie = cookieMatch ? cookieMatch[0] : setCookie.split(";")[0];

  if (!cookie) {
    throw new Error("Failed to obtain Yahoo session cookie");
  }

  const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
    headers: {
      ...BROWSER_HEADERS,
      "Cookie": cookie
    }
  });

  if (!crumbRes.ok) {
    throw new Error(`Yahoo crumb HTTP ${crumbRes.status}`);
  }

  const crumb = (await crumbRes.text()).trim();
  if (!crumb || crumb.includes("<html")) {
    throw new Error("Invalid Yahoo crumb response");
  }

  cachedAuth = {
    cookie,
    crumb,
    expiresAt: now + 1000 * 60 * 30
  };

  return cachedAuth;
}

function numVal(obj) {
  if (obj === null || obj === undefined) return null;
  if (typeof obj === "number" && !isNaN(obj)) return obj;
  if (typeof obj === "object" && typeof obj.raw === "number" && !isNaN(obj.raw)) return obj.raw;
  return null;
}

function calcMedian(arr) {
  const valid = arr.filter((n) => typeof n === "number" && !isNaN(n) && n > 1 && n < 150);
  if (!valid.length) return null;
  valid.sort((a, b) => a - b);
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 !== 0 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

async function fetchHistoricalFwdPeMedian(symbol, currentFwdPe) {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const fiveYearsAgo = nowSec - 60 * 60 * 24 * 365 * 5;
    const chartUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${fiveYearsAgo}&period2=${nowSec}&interval=1mo`;
    const res = await fetch(chartUrl, { headers: BROWSER_HEADERS });
    if (!res.ok) return currentFwdPe || null;

    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const closes = result?.indicators?.quote?.[0]?.close || [];
    const validCloses = closes.filter((c) => typeof c === "number" && c > 0);
    const currentPrice = result?.meta?.regularMarketPrice;

    if (validCloses.length >= 6 && currentPrice > 0 && currentFwdPe > 0) {
      const impliedFwdEps = currentPrice / currentFwdPe;
      const historicalMultiples = validCloses.map((c) => c / impliedFwdEps);
      const med = calcMedian(historicalMultiples);
      if (med) return Number(med.toFixed(1));
    }
  } catch (e) {}
  return currentFwdPe || null;
}

async function fetchQuoteSummary(symbol, retry = true) {
  const auth = await getYahooAuth(!retry);
  const modules = "price,summaryDetail,defaultKeyStatistics,financialData,assetProfile";
  const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(auth.crumb)}`;

  const res = await fetch(url, {
    headers: {
      ...BROWSER_HEADERS,
      "Cookie": auth.cookie
    }
  });

  if ((res.status === 401 || res.status === 403) && retry) {
    return fetchQuoteSummary(symbol, false);
  }

  if (!res.ok) {
    throw new Error(`quoteSummary HTTP ${res.status}`);
  }

  const json = await res.json();
  const result = json?.quoteSummary?.result?.[0];
  if (!result) {
    throw new Error("Empty quoteSummary result");
  }

  const priceObj = result.price || {};
  const summary = result.summaryDetail || {};
  const keyStats = result.defaultKeyStatistics || {};
  const finData = result.financialData || {};
  const profile = result.assetProfile || {};

  const price = numVal(priceObj.regularMarketPrice) || numVal(finData.currentPrice);
  if (!price || price <= 0) {
    throw new Error("No valid price in quoteSummary");
  }

  const fwdPe = numVal(keyStats.forwardPE) || numVal(summary.forwardPE);
  const trailingPe = numVal(summary.trailingPE);
  const fwdEps = numVal(keyStats.forwardEps) || (fwdPe && fwdPe > 0 ? price / fwdPe : null);
  const trailingEps = numVal(keyStats.trailingEps);
  const targetMean = numVal(finData.targetMeanPrice);
  const targetMedian = numVal(finData.targetMedianPrice);

  const histSamples = [fwdPe, trailingPe].filter((v) => v && v > 1 && v < 150);
  const historicFwdPeMedian = await fetchHistoricalFwdPeMedian(symbol, fwdPe) || calcMedian(histSamples);

  return {
    symbol: priceObj.symbol || symbol,
    name: priceObj.longName || priceObj.shortName || symbol,
    currency: priceObj.currency || "CAD",
    price,
    previousClose: numVal(priceObj.regularMarketPreviousClose),
    sector: profile.sector || "",
    industry: profile.industry || "",
    forwardPE: fwdPe && fwdPe > 0 ? fwdPe : null,
    trailingPE: trailingPe && trailingPe > 0 ? trailingPe : null,
    historicFwdPeMedian: historicFwdPeMedian ? Number(historicFwdPeMedian.toFixed(1)) : null,
    forwardEps: fwdEps && fwdEps > 0 ? fwdEps : null,
    trailingEps: trailingEps && trailingEps > 0 ? trailingEps : null,
    targetMean: targetMean && targetMean > 0 ? targetMean : null,
    targetMedian: targetMedian && targetMedian > 0 ? targetMedian : null
  };
}

function buildStockAnalysisUrls(symbol) {
  const upper = symbol.toUpperCase();
  if (upper.endsWith(".TO")) {
    const base = upper.replace(/\.TO$/, "").toLowerCase();
    return [
      `https://stockanalysis.com/quote/tsx/${encodeURIComponent(base)}/forecast/`,
      `https://stockanalysis.com/quote/tsx/${encodeURIComponent(base)}/`
    ];
  }
  if (upper.endsWith(".V")) {
    const base = upper.replace(/\.V$/, "").toLowerCase();
    return [
      `https://stockanalysis.com/quote/tsxv/${encodeURIComponent(base)}/forecast/`,
      `https://stockanalysis.com/quote/tsxv/${encodeURIComponent(base)}/`
    ];
  }
  const base = upper.toLowerCase();
  return [
    `https://stockanalysis.com/stocks/${encodeURIComponent(base)}/forecast/`,
    `https://stockanalysis.com/stocks/${encodeURIComponent(base)}/`
  ];
}

function parseStockAnalysisHtml(html) {
  let targetPrice = null;
  let forwardPE = null;
  let forwardEps = null;
  let sector = "";
  let price = null;

  // Match structured JSON keys embedded in SvelteKit payload or HTML tables
  const targetPatterns = [
    /"targetAverage"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i,
    /"priceTarget"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i,
    /Price Target<\/td>\s*<td[^>]*>\s*\$?([0-9,]+(?:\.[0-9]+)?)/i,
    /Average Price Target[^0-9$]*\$([0-9,]+(?:\.[0-9]+)?)/i,
    /Target Price<\/td>\s*<td[^>]*>\s*\$?([0-9,]+(?:\.[0-9]+)?)/i
  ];
  for (const rx of targetPatterns) {
    const m = html.match(rx);
    if (m && m[1]) {
      const val = parseFloat(m[1].replace(/,/g, ""));
      if (val > 0) {
        targetPrice = val;
        break;
      }
    }
  }

  const fwdPePatterns = [
    /"forwardPE"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i,
    /Forward PE<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)/i,
    /Forward P\/E<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)/i
  ];
  for (const rx of fwdPePatterns) {
    const m = html.match(rx);
    if (m && m[1]) {
      const val = parseFloat(m[1].replace(/,/g, ""));
      if (val > 0 && val < 250) {
        forwardPE = val;
        break;
      }
    }
  }

  const fwdEpsPatterns = [
    /"forwardEps"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i,
    /Forward EPS<\/td>\s*<td[^>]*>\s*\$?([0-9,]+(?:\.[0-9]+)?)/i
  ];
  for (const rx of fwdEpsPatterns) {
    const m = html.match(rx);
    if (m && m[1]) {
      const val = parseFloat(m[1].replace(/,/g, ""));
      if (val > 0) {
        forwardEps = val;
        break;
      }
    }
  }

  const priceMatch = html.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (priceMatch && priceMatch[1]) {
    const val = parseFloat(priceMatch[1]);
    if (val > 0) price = val;
  }

  const sectorMatch = html.match(/Sector<\/td>\s*<td[^>]*>\s*(?:<a[^>]*>)?([^<]+)/i)
    || html.match(/"sector"\s*:\s*"([^"]+)"/i);
  if (sectorMatch && sectorMatch[1]) {
    sector = sectorMatch[1].trim();
  }

  return { targetPrice, forwardPE, forwardEps, sector, price };
}

async function fetchStockAnalysisFallback(symbol) {
  const urls = buildStockAnalysisUrls(symbol);
  let merged = { targetPrice: null, forwardPE: null, forwardEps: null, sector: "", price: null };

  for (const pageUrl of urls) {
    try {
      const res = await fetch(pageUrl, { headers: HTML_HEADERS });
      if (!res.ok) continue;
      const html = await res.text();
      const parsed = parseStockAnalysisHtml(html);

      if (!merged.targetPrice && parsed.targetPrice) merged.targetPrice = parsed.targetPrice;
      if (!merged.forwardPE && parsed.forwardPE) merged.forwardPE = parsed.forwardPE;
      if (!merged.forwardEps && parsed.forwardEps) merged.forwardEps = parsed.forwardEps;
      if (!merged.sector && parsed.sector) merged.sector = parsed.sector;
      if (!merged.price && parsed.price) merged.price = parsed.price;

      if (merged.targetPrice && merged.forwardPE && merged.sector) break;
    } catch (e) {}
  }

  return merged;
}

async function fetchChartFallback(symbol) {
  const endpoints = [
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`
  ];

  let lastStatus = 502;
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, { headers: BROWSER_HEADERS });
      lastStatus = res.status;
      if (!res.ok) continue;

      const data = await res.json();
      const meta = data?.chart?.result?.[0]?.meta;

      if (meta && meta.regularMarketPrice > 0) {
        const price = meta.regularMarketPrice;
        const sa = await fetchStockAnalysisFallback(symbol);
        const fwdPe = sa.forwardPE || null;
        const fwdEps = sa.forwardEps || (fwdPe && fwdPe > 0 ? Number((price / fwdPe).toFixed(2)) : null);
        const histMed = fwdPe ? await fetchHistoricalFwdPeMedian(symbol, fwdPe) : null;

        return {
          symbol: meta.symbol || symbol,
          name: meta.longName || meta.shortName || symbol,
          currency: meta.currency || (symbol.endsWith(".TO") || symbol.endsWith(".V") ? "CAD" : "USD"),
          price,
          previousClose: meta.chartPreviousClose || null,
          sector: sa.sector || "",
          industry: "",
          forwardPE: fwdPe,
          trailingPE: null,
          historicFwdPeMedian: histMed,
          forwardEps: fwdEps,
          trailingEps: null,
          targetMean: sa.targetPrice || null,
          targetMedian: sa.targetPrice || null
        };
      }
    } catch (err) {}
  }

  throw new Error(`Yahoo Finance returned HTTP ${lastStatus} for ${symbol}`);
}

export default {
  async fetch(request) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    const symbol = (url.searchParams.get("symbol") || "").trim().toUpperCase();

    if (!symbol) {
      return new Response(
        JSON.stringify({ error: "Missing symbol parameter (e.g. ?symbol=T.TO)" }),
        { status: 400, headers: corsHeaders }
      );
    }

    try {
      const summaryData = await fetchQuoteSummary(symbol);
      // If Yahoo quoteSummary succeeded on price/PE but left targetMean blank, enrich from StockAnalysis
      if (!summaryData.targetMean && !summaryData.targetMedian) {
        const sa = await fetchStockAnalysisFallback(symbol);
        if (sa.targetPrice) {
          summaryData.targetMean = sa.targetPrice;
          summaryData.targetMedian = sa.targetPrice;
        }
        if (!summaryData.sector && sa.sector) summaryData.sector = sa.sector;
        if (!summaryData.forwardPE && sa.forwardPE) {
          summaryData.forwardPE = sa.forwardPE;
          if (!summaryData.forwardEps && summaryData.price > 0) {
            summaryData.forwardEps = Number((summaryData.price / sa.forwardPE).toFixed(2));
          }
        }
      }
      return new Response(JSON.stringify(summaryData), {
        status: 200,
        headers: corsHeaders
      });
    } catch (summaryErr) {
      try {
        const chartData = await fetchChartFallback(symbol);
        return new Response(JSON.stringify(chartData), {
          status: 200,
          headers: corsHeaders
        });
      } catch (chartErr) {
        // Pure StockAnalysis fallback if Yahoo is completely unreachable
        try {
          const sa = await fetchStockAnalysisFallback(symbol);
          if (sa.price && sa.price > 0) {
            return new Response(
              JSON.stringify({
                symbol,
                name: symbol,
                currency: symbol.endsWith(".TO") || symbol.endsWith(".V") ? "CAD" : "USD",
                price: sa.price,
                previousClose: null,
                sector: sa.sector || "",
                industry: "",
                forwardPE: sa.forwardPE || null,
                trailingPE: null,
                historicFwdPeMedian: sa.forwardPE || null,
                forwardEps: sa.forwardEps || (sa.forwardPE ? Number((sa.price / sa.forwardPE).toFixed(2)) : null),
                trailingEps: null,
                targetMean: sa.targetPrice || null,
                targetMedian: sa.targetPrice || null
              }),
              { status: 200, headers: corsHeaders }
            );
          }
        } catch (saErr) {}

        return new Response(
          JSON.stringify({ error: chartErr.message || `Failed to fetch ${symbol}` }),
          { status: 502, headers: corsHeaders }
        );
      }
    }
  }
};
