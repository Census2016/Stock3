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

async function getYahooAuth(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedAuth.cookie && cachedAuth.crumb && now < cachedAuth.expiresAt) {
    return cachedAuth;
  }

  const initRes = await fetch("https://fc.yahoo.com", {
    headers: {
      "User-Agent": BROWSER_HEADERS["User-Agent"],
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    },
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

function extractRawMetric(html, key) {
  const regex = new RegExp(`"${key}"\s*:\s*\{\s*"raw"\s*:\s*([0-9.-]+)`);
  const match = html.match(regex);
  if (match && match[1]) {
    const val = parseFloat(match[1]);
    return !isNaN(val) && val > 0 ? val : null;
  }
  return null;
}

async function scrapeQuotePageFallback(symbol, baseData) {
  try {
    const pageUrl = `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`;
    const res = await fetch(pageUrl, {
      headers: {
        "User-Agent": BROWSER_HEADERS["User-Agent"],
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });
    if (!res.ok) return baseData;
    const html = await res.text();

    const fwdPe = extractRawMetric(html, "forwardPE");
    const trailingPe = extractRawMetric(html, "trailingPE");
    const fwdEps = extractRawMetric(html, "forwardEps");
    const targetMean = extractRawMetric(html, "targetMeanPrice");
    const targetMedian = extractRawMetric(html, "targetMedianPrice");

    const sectorMatch = html.match(/"sector"\s*:\s*"([^"]+)"/);
    const industryMatch = html.match(/"industry"\s*:\s*"([^"]+)"/);

    if (!baseData.sector && sectorMatch) baseData.sector = sectorMatch[1];
    if (!baseData.industry && industryMatch) baseData.industry = industryMatch[1];
    if (!baseData.forwardPE && fwdPe) baseData.forwardPE = fwdPe;
    if (!baseData.trailingPE && trailingPe) baseData.trailingPE = trailingPe;
    if (!baseData.forwardEps) {
      baseData.forwardEps = fwdEps || (fwdPe && baseData.price > 0 ? baseData.price / fwdPe : null);
    }
    if (!baseData.targetMean && targetMean) baseData.targetMean = targetMean;
    if (!baseData.targetMedian && targetMedian) baseData.targetMedian = targetMedian;

    if (!baseData.historicFwdPeMedian && (baseData.forwardPE || baseData.trailingPE)) {
      const activePe = baseData.forwardPE || baseData.trailingPE;
      baseData.historicFwdPeMedian = await fetchHistoricalFwdPeMedian(symbol, activePe);
    }
  } catch (e) {}
  return baseData;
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
        const base = {
          symbol: meta.symbol || symbol,
          name: meta.longName || meta.shortName || symbol,
          currency: meta.currency || "CAD",
          price: meta.regularMarketPrice,
          previousClose: meta.chartPreviousClose || null,
          sector: "",
          industry: "",
          forwardPE: null,
          trailingPE: null,
          historicFwdPeMedian: null,
          forwardEps: null,
          trailingEps: null,
          targetMean: null,
          targetMedian: null
        };
        return await scrapeQuotePageFallback(symbol, base);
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
      let summaryData = await fetchQuoteSummary(symbol);
      if (!summaryData.targetMean && !summaryData.targetMedian) {
        summaryData = await scrapeQuotePageFallback(symbol, summaryData);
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
        return new Response(
          JSON.stringify({ error: chartErr.message || `Failed to fetch ${symbol}` }),
          { status: 502, headers: corsHeaders }
        );
      }
    }
  }
};
