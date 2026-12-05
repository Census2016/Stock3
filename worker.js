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

    const endpoints = [
      `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`
    ];

    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "Accept": "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9"
    };

    let lastStatus = 502;
    for (const endpoint of endpoints) {
      try {
        const res = await fetch(endpoint, { headers });
        lastStatus = res.status;
        if (!res.ok) continue;

        const data = await res.json();
        const meta = data?.chart?.result?.[0]?.meta;

        if (meta && meta.regularMarketPrice > 0) {
          return new Response(
            JSON.stringify({
              symbol: meta.symbol || symbol,
              name: meta.longName || meta.shortName || symbol,
              currency: meta.currency || "CAD",
              price: meta.regularMarketPrice,
              previousClose: meta.chartPreviousClose || null,
              exchange: meta.exchangeName || ""
            }),
            { status: 200, headers: corsHeaders }
          );
        }
      } catch (err) {
        // Try next endpoint
      }
    }

    return new Response(
      JSON.stringify({ error: `Yahoo Finance returned HTTP ${lastStatus} for ${symbol}` }),
      { status: lastStatus, headers: corsHeaders }
    );
  }
};
