let state = {
  ticker: "",
  price: null,
  fwdPe: null,
  fwdEps: null,
  histPe: 18.5,
  peerCurrPe: 18.5,
  consensus: null,
  currency: "USD"
};

function el(id) {
  return document.getElementById(id);
}

function loadKeys() {
  const av = localStorage.getItem("sv_av_key");
  const fh = localStorage.getItem("sv_fh_key");
  const fmp = localStorage.getItem("sv_fmp_key");
  const td = localStorage.getItem("sv_td_key");
  const cf = localStorage.getItem("sv_cf_worker_url");

  el("avKey").value = (av && av.length >= 8) ? av : DEFAULT_KEYS.av;
  el("fhKey").value = (fh && fh.length >= 8) ? fh : DEFAULT_KEYS.fh;
  el("fmpKey").value = (fmp && fmp.length >= 8) ? fmp : DEFAULT_KEYS.fmp;
  el("tdKey").value = (td && td.length >= 8) ? td : DEFAULT_KEYS.td;
  el("cfWorkerUrl").value = (cf && cf.length >= 8) ? cf : DEFAULT_KEYS.cfWorker;
}

function getKeys() {
  const av = el("avKey").value.trim();
  const fh = el("fhKey").value.trim();
  const fmp = el("fmpKey").value.trim();
  const td = el("tdKey").value.trim();
  const cfRaw = el("cfWorkerUrl").value.trim().replace(/\/+$/, "");
  return {
    av: av.length >= 8 ? av : DEFAULT_KEYS.av,
    fh: fh.length >= 8 ? fh : DEFAULT_KEYS.fh,
    fmp: fmp.length >= 8 ? fmp : DEFAULT_KEYS.fmp,
    td: td.length >= 8 ? td : DEFAULT_KEYS.td,
    cfWorker: cfRaw.length >= 8 ? cfRaw : DEFAULT_KEYS.cfWorker
  };
}

function setStatus(msg, isError) {
  const bar = el("statusBar");
  bar.textContent = msg;
  bar.className = isError ? "status-bar error" : "status-bar";
}

function normalizeTicker(raw) {
  let t = raw.trim().toUpperCase();
  if (t.endsWith(":TSX") || t.endsWith(".TO")) {
    t = t.replace(/(:TSX|\.TO)$/, ".TRT");
  } else if (t.endsWith(":TSXV") || t.endsWith(".V")) {
    t = t.replace(/(:TSXV|\.V)$/, ".TRV");
  }
  return t;
}

function isCanadianTicker(ticker) {
  return ticker.endsWith(".TRT") || ticker.endsWith(".TRV");
}

function toYahooTicker(ticker) {
  if (ticker.endsWith(".TRT")) return ticker.replace(/\.TRT$/, ".TO");
  if (ticker.endsWith(".TRV")) return ticker.replace(/\.TRV$/, ".V");
  return ticker;
}

function matchSectorEntry(sectorStr, industryStr) {
  const combined = (String(sectorStr || "") + " " + String(industryStr || "")).toLowerCase().trim();
  if (!combined) return null;
  for (let i = 0; i < SECTOR_BENCHMARKS.length; i++) {
    const entry = SECTOR_BENCHMARKS[i];
    if (entry.keys.some(function(k) { return combined.indexOf(k) !== -1; })) {
      return entry;
    }
  }
  return null;
}

function median(arr) {
  if (!arr || !arr.length) return null;
  const sorted = arr.slice().sort(function(a, b) { return a - b; });
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function fetchJson(url, timeoutMs, options) {
  const ms = timeoutMs || 8500;
  const controller = new AbortController();
  const timer = setTimeout(function() { controller.abort(); }, ms);
  try {
    const fetchOpts = Object.assign({}, options || {}, { signal: controller.signal });
    const res = await fetch(url, fetchOpts);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getUsdToCadRate() {
  try {
    const res = await fetchJson("https://open.er-api.com/v6/latest/USD", 5000);
    if (res && res.rates && res.rates.CAD > 0) return res.rates.CAD;
  } catch (e) {}
  return 1.39;
}

async function fetchAlphaVantageCanadian(ticker, key) {
  const url = "https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=" + encodeURIComponent(ticker) + "&outputsize=compact&apikey=" + encodeURIComponent(key);
  const res = await fetchJson(url, 9000);
  if (res.Note || res.Information) {
    throw new Error("Alpha Vantage rate limit reached");
  }
  const ts = res["Time Series (Daily)"];
  if (!ts) {
    throw new Error("No Alpha Vantage daily data for " + ticker);
  }
  const dates = Object.keys(ts).sort().reverse();
  if (!dates.length) throw new Error("Empty time series");
  const latest = ts[dates[0]];
  const price = parseFloat(latest["4. close"]);
  if (!price || isNaN(price)) throw new Error("Invalid close price");

  const meta = TSX_META[ticker] || {};
  return {
    provider: "Alpha Vantage",
    currency: "CAD",
    name: meta.name || ticker,
    sector: meta.sector || "",
    industry: "",
    price: price,
    fwdPe: null,
    fwdEps: null,
    historicFwdPe: null,
    consensus: null,
    consensusSource: ""
  };
}

async function fetchCloudflareWorker(ticker, workerUrl) {
  if (!workerUrl) {
    throw new Error("Set Cloudflare Worker URL in API panel");
  }
  const ySym = toYahooTicker(ticker);
  const url = workerUrl + "?symbol=" + encodeURIComponent(ySym);
  const res = await fetchJson(url, 10000);

  if (!res || res.error || !res.price || res.price <= 0) {
    throw new Error((res && res.error) || ("No quote for " + ySym));
  }

  const known = TSX_META[ticker] || {};
  const price = parseFloat(res.price);
  const fwdPe = parseFloat(res.forwardPE);
  const trailingPe = parseFloat(res.trailingPE);
  const activePe = fwdPe > 0 ? fwdPe : (trailingPe > 0 ? trailingPe : null);
  const fwdEps = parseFloat(res.forwardEps) || (activePe && price > 0 ? price / activePe : null);
  const target = parseFloat(res.targetMean) || parseFloat(res.targetMedian) || null;
  const histPe = parseFloat(res.historicFwdPeMedian);

  return {
    provider: "CF Worker (Yahoo/SA)",
    currency: res.currency || (isCanadianTicker(ticker) ? "CAD" : "USD"),
    name: known.name || res.name || ticker,
    sector: known.sector || res.sector || "",
    industry: res.industry || "",
    price: price,
    fwdPe: activePe,
    fwdEps: fwdEps && fwdEps > 0 ? fwdEps : null,
    historicFwdPe: histPe > 0 ? histPe : null,
    consensus: target && target > 0 ? target : null,
    consensusSource: target && target > 0 ? "StockAnalysis / Yahoo" : ""
  };
}

async function fetchFinnhub(ticker, key) {
  const results = await Promise.all([
    fetchJson("https://finnhub.io/api/v1/quote?symbol=" + encodeURIComponent(ticker) + "&token=" + encodeURIComponent(key), 7000),
    fetchJson("https://finnhub.io/api/v1/stock/profile2?symbol=" + encodeURIComponent(ticker) + "&token=" + encodeURIComponent(key), 7000).catch(function() { return {}; }),
    fetchJson("https://finnhub.io/api/v1/stock/metric?symbol=" + encodeURIComponent(ticker) + "&metric=all&token=" + encodeURIComponent(key), 7000).catch(function() { return {}; }),
    fetchJson("https://finnhub.io/api/v1/stock/price-target?symbol=" + encodeURIComponent(ticker) + "&token=" + encodeURIComponent(key), 7000).catch(function() { return {}; })
  ]);

  const quote = results[0];
  const profile = results[1] || {};
  const metric = results[2] || {};
  const target = results[3] || {};

  if (!quote || !quote.c || quote.c <= 0) throw new Error("No quote from Finnhub");

  const m = (metric && metric.metric) || {};
  const fwdPe = parseFloat(m.forwardPE || m.peNormalizedAnnual || m.peTTM);
  const eps = parseFloat(m.epsNormalizedAnnual || m.epsTTM);
  const targetVal = target && (target.targetMean > 0 ? target.targetMean : (target.targetMedian > 0 ? target.targetMedian : null));

  let histPe = null;
  const peSeries = metric && metric.series && metric.series.annual && metric.series.annual.pe;
  if (Array.isArray(peSeries) && peSeries.length) {
    const validHist = peSeries
      .map(function(pt) { return parseFloat(pt.v); })
      .filter(function(v) { return !isNaN(v) && v > 2 && v < 120; });
    histPe = median(validHist);
  }

  return {
    provider: "Finnhub",
    currency: "USD",
    name: profile.name || ticker,
    sector: profile.finnhubIndustry || "",
    industry: profile.finnhubIndustry || "",
    price: quote.c,
    fwdPe: fwdPe > 0 ? fwdPe : null,
    fwdEps: (quote.c && fwdPe > 0) ? quote.c / fwdPe : (eps > 0 ? eps : null),
    historicFwdPe: histPe ? Number(histPe.toFixed(1)) : null,
    consensus: targetVal,
    consensusSource: targetVal ? "Finnhub" : ""
  };
}

async function fetchTwelveData(ticker, key) {
  const quote = await fetchJson("https://api.twelvedata.com/quote?symbol=" + encodeURIComponent(ticker) + "&apikey=" + encodeURIComponent(key), 6500);
  if (!quote || quote.code || !quote.close) throw new Error("No Twelve Data quote");
  const price = parseFloat(quote.close);
  if (!price || isNaN(price)) throw new Error("Invalid Twelve Data price");

  return {
    provider: "Twelve Data",
    currency: quote.currency || "USD",
    name: quote.name || ticker,
    sector: "",
    industry: "",
    price: price,
    fwdPe: null,
    fwdEps: null,
    historicFwdPe: null,
    consensus: null,
    consensusSource: ""
  };
}

async function fetchFmp(ticker, key) {
  const results = await Promise.all([
    fetchJson("https://financialmodelingprep.com/api/v3/profile/" + encodeURIComponent(ticker) + "?apikey=" + encodeURIComponent(key), 7000),
    fetchJson("https://financialmodelingprep.com/api/v3/ratios-ttm/" + encodeURIComponent(ticker) + "?apikey=" + encodeURIComponent(key), 7000).catch(function() { return []; })
  ]);
  const p = Array.isArray(results[0]) ? results[0][0] : null;
  if (!p || !p.price) throw new Error("No data from FMP");
  const r = Array.isArray(results[1]) ? results[1][0] : {};
  const pe = parseFloat(r && r.priceEarningsRatioTTM);

  return {
    provider: "FMP",
    currency: p.currency || "USD",
    name: p.companyName || ticker,
    sector: p.sector || "",
    industry: p.industry || "",
    price: p.price,
    fwdPe: pe > 0 ? pe : null,
    fwdEps: (p.price && pe > 0) ? p.price / pe : null,
    historicFwdPe: null,
    consensus: null,
    consensusSource: ""
  };
}

async function fetchFmpConsensus(ticker, key) {
  if (!key) return null;
  const endpoints = [
    "https://financialmodelingprep.com/api/v4/price-target-consensus?symbol=" + encodeURIComponent(ticker) + "&apikey=" + encodeURIComponent(key),
    "https://financialmodelingprep.com/stable/price-target-consensus?symbol=" + encodeURIComponent(ticker) + "&apikey=" + encodeURIComponent(key)
  ];
  for (let i = 0; i < endpoints.length; i++) {
    try {
      const res = await fetchJson(endpoints[i], 5500);
      const item = Array.isArray(res) ? res[0] : res;
      const val = item && parseFloat(item.targetConsensus || item.targetMedian || item.targetMean);
      if (val > 0) return val;
    } catch (e) {}
  }
  return null;
}

async function enrichUSFundamentals(ticker, data, keys) {
  // 1. Try FMP API for missing US consensus target first
  if (!data.consensus && keys.fmp) {
    const fmpTarget = await fetchFmpConsensus(ticker, keys.fmp);
    if (fmpTarget) {
      data.consensus = fmpTarget;
      data.consensusSource = "FMP";
    }
  }

  // 2. Final backup: Cloudflare Worker (Yahoo + StockAnalysis.com)
  if ((!data.consensus || !data.historicFwdPe || !data.fwdEps) && keys.cfWorker) {
    try {
      const cfData = await fetchCloudflareWorker(ticker, keys.cfWorker);
      if (!data.consensus && cfData.consensus) {
        data.consensus = cfData.consensus;
        data.consensusSource = "StockAnalysis";
      }
      if (!data.historicFwdPe && cfData.historicFwdPe) data.historicFwdPe = cfData.historicFwdPe;
      if (!data.fwdPe && cfData.fwdPe) {
        data.fwdPe = cfData.fwdPe;
        data.fwdEps = data.price / cfData.fwdPe;
      }
      if (!data.fwdEps && cfData.fwdEps) data.fwdEps = cfData.fwdEps;
      if (!data.sector && cfData.sector) data.sector = cfData.sector;
    } catch (e) {}
  }
  return data;
}

async function enrichCanadianFundamentals(ticker, data, keys) {
  const meta = TSX_META[ticker];

  // 1. Try Finnhub via US dual-listing if available
  if (meta && meta.usPeer && (!data.fwdPe || !data.historicFwdPe || !data.consensus)) {
    try {
      const fhData = await fetchFinnhub(meta.usPeer, keys.fh);
      if (!data.fwdPe && fhData.fwdPe && data.price > 0) {
        data.fwdPe = fhData.fwdPe;
        data.fwdEps = data.price / fhData.fwdPe;
      }
      if (!data.historicFwdPe && fhData.historicFwdPe) {
        data.historicFwdPe = fhData.historicFwdPe;
      }
      if (!data.consensus && fhData.consensus) {
        const fx = await getUsdToCadRate();
        data.consensus = Number((fhData.consensus * fx).toFixed(2));
        data.consensusSource = "Finnhub (USD→CAD)";
      }
    } catch (e) {}
  }

  // 2. Try FMP API for US dual-listing consensus if still missing
  if (!data.consensus && meta && meta.usPeer && keys.fmp) {
    const fmpTarget = await fetchFmpConsensus(meta.usPeer, keys.fmp);
    if (fmpTarget) {
      const fx = await getUsdToCadRate();
      data.consensus = Number((fmpTarget * fx).toFixed(2));
      data.consensusSource = "FMP (USD→CAD)";
    }
  }

  // 3. Final backup: Cloudflare Worker (Yahoo + StockAnalysis.com native TSX/TSXV)
  if ((!data.fwdPe || !data.historicFwdPe || !data.sector || !data.consensus) && keys.cfWorker) {
    try {
      const cfData = await fetchCloudflareWorker(ticker, keys.cfWorker);
      if (!data.sector && cfData.sector) data.sector = cfData.sector;
      if (!data.industry && cfData.industry) data.industry = cfData.industry;
      if (!data.fwdPe && cfData.fwdPe) {
        data.fwdPe = cfData.fwdPe;
        data.fwdEps = data.price / cfData.fwdPe;
      }
      if (!data.fwdEps && cfData.fwdEps) data.fwdEps = cfData.fwdEps;
      if (!data.historicFwdPe && cfData.historicFwdPe) data.historicFwdPe = cfData.historicFwdPe;
      if (!data.consensus && cfData.consensus) {
        data.consensus = cfData.consensus;
        data.consensusSource = "StockAnalysis";
      }
    } catch (e) {}
  }

  return data;
}

async function fetchLivePeerForwardPe(peerSym, keys) {
  if (isCanadianTicker(peerSym)) {
    if (!keys.cfWorker) return null;
    try {
      const ySym = toYahooTicker(peerSym);
      const res = await fetchJson(keys.cfWorker + "?symbol=" + encodeURIComponent(ySym), 7500);
      const pe = parseFloat(res && (res.forwardPE || res.trailingPE));
      if (pe > 2 && pe < 120) return pe;
    } catch (e) {}
    return null;
  } else {
    try {
      const mRes = await fetchJson("https://finnhub.io/api/v1/stock/metric?symbol=" + encodeURIComponent(peerSym) + "&metric=all&token=" + encodeURIComponent(keys.fh), 5500);
      const m = (mRes && mRes.metric) || {};
      const val = parseFloat(m.forwardPE || m.peNormalizedAnnual || m.peTTM);
      if (val > 2 && val < 120) return val;
    } catch (e) {}
    return null;
  }
}

async function discoverPeersAndMultiples(ticker, sector, industry, symbolHistPe, keys) {
  const matched = matchSectorEntry(sector, industry);
  const isCad = isCanadianTicker(ticker);
  const known = TSX_META[ticker];
  const sectorFallbackPe = matched ? matched.pe : 18.5;
  const sectorLabel = matched ? matched.name : "Market Average";

  let peers = [];
  if (isCad) {
    if (known && known.peers && known.peers.length) {
      peers = known.peers.slice();
    } else if (matched) {
      peers = matched.cadPeers.filter(function(s) { return s !== ticker; });
    }
  } else {
    try {
      const fhPeers = await fetchJson("https://finnhub.io/api/v1/stock/peers?symbol=" + encodeURIComponent(ticker) + "&token=" + encodeURIComponent(keys.fh), 5500);
      if (Array.isArray(fhPeers)) {
        peers = Array.from(new Set(fhPeers))
          .filter(function(s) { return s && s !== ticker && s.indexOf(".") === -1; })
          .slice(0, 5);
      }
    } catch (e) {}
    if (!peers.length && matched) {
      peers = matched.usPeers.filter(function(s) { return s !== ticker; });
    }
  }

  const peerPes = [];
  await Promise.all(
    peers.slice(0, 5).map(async function(peerSym) {
      const val = await fetchLivePeerForwardPe(peerSym, keys);
      if (val !== null) peerPes.push(val);
    })
  );

  const livePeerMed = median(peerPes);
  const finalPeerCurrPe = livePeerMed !== null ? Number(livePeerMed.toFixed(1)) : sectorFallbackPe;
  const peerMethodNote = livePeerMed !== null
    ? ("Median of " + peerPes.length + " live peers")
    : (sectorLabel + " benchmark");

  const finalHistPe = (symbolHistPe && symbolHistPe > 0) ? Number(symbolHistPe.toFixed(1)) : sectorFallbackPe;
  const histMethodNote = (symbolHistPe && symbolHistPe > 0)
    ? ("5Y " + ticker + " median")
    : (sectorLabel + " 5Y norm");

  return {
    matchedSectorName: matched ? matched.name : "",
    peers: peers,
    histPe: finalHistPe,
    histMethodNote: histMethodNote,
    peerCurrPe: finalPeerCurrPe,
    peerMethodNote: peerMethodNote
  };
}

function renderPeers(peers) {
  const row = el("peersRow");
  const container = el("peerChips");
  container.innerHTML = "";
  if (!peers || !peers.length) {
    row.style.display = "none";
    return;
  }
  row.style.display = "flex";
  peers.forEach(function(sym) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "peer-chip";
    chip.textContent = sym;
    chip.addEventListener("click", function() {
      el("tickerInput").value = sym;
      evaluateStock(false);
    });
    container.appendChild(chip);
  });
}

function syncSectorDropdown(matchedSectorName, isManual) {
  const sel = el("sectorSelect");
  const hint = el("sectorHint");
  if (matchedSectorName) {
    sel.value = matchedSectorName;
    sel.classList.remove("needs-pick");
    hint.textContent = isManual ? "• Manual selection" : "";
  } else {
    sel.value = "";
    sel.classList.add("needs-pick");
    hint.textContent = "Pick sector to load peers";
  }
}

function updateSliderBoundsAndButtons(defaultToPeerMed) {
  const slider = el("multipleSlider");
  const anchor = defaultToPeerMed ? state.peerCurrPe : state.histPe;
  const minVal = Math.min(state.histPe, state.peerCurrPe, anchor);
  const maxVal = Math.max(state.histPe, state.peerCurrPe, anchor);

  slider.min = Math.max(4, Math.floor(minVal * 0.5));
  slider.max = Math.max(30, Math.ceil(maxVal * 1.8));
  slider.value = anchor.toFixed(1);

  el("applyHistMedBtn").textContent = "Hist med: " + state.histPe.toFixed(1) + "x";
  el("applyPeerMedBtn").textContent = "Peers med: " + state.peerCurrPe.toFixed(1) + "x";
}

function updateValuation() {
  const eps = parseFloat(el("fwdEpsInput").value);
  const mult = parseFloat(el("multipleSlider").value);
  el("selectedMultipleText").textContent = mult.toFixed(1) + "x";

  if (state.price && state.price > 0 && !isNaN(eps) && eps > 0) {
    const dynamicFwdPe = state.price / eps;
    el("currentFwdPe").textContent = dynamicFwdPe.toFixed(1) + "x";
  } else if (state.fwdPe && state.fwdPe > 0) {
    el("currentFwdPe").textContent = state.fwdPe.toFixed(1) + "x";
  } else {
    el("currentFwdPe").textContent = "-";
  }

  if (!isNaN(eps) && eps > 0 && !isNaN(mult)) {
    const target = eps * mult;
    el("targetPrice").textContent = "$" + target.toFixed(2);
    if (state.price && state.price > 0) {
      const diffPct = ((target - state.price) / state.price) * 100;
      const sign = diffPct >= 0 ? "+" : "";
      el("upsideText").textContent = sign + diffPct.toFixed(1) + "% vs Current";
      el("upsideText").className = "upside " + (diffPct >= 0 ? "pos" : "neg");
    } else {
      el("upsideText").textContent = "";
    }
  } else {
    el("targetPrice").textContent = "$0.00";
    el("upsideText").textContent = "";
  }
}

function applyData(data) {
  state.ticker = data.ticker || "";
  state.price = data.price;
  state.fwdPe = data.fwdPe;
  state.fwdEps = data.fwdEps;
  state.histPe = data.histPe || 18.5;
  state.peerCurrPe = data.peerCurrPe || 18.5;
  state.consensus = data.consensus;
  state.currency = data.currency || "USD";

  const currBadge = el("currencyBadge");
  currBadge.textContent = state.currency;
  currBadge.className = state.currency === "CAD" ? "badge cad" : "badge";
  el("priceCurrLabel").textContent = state.currency;

  el("providerBadge").textContent = data.provider;
  el("companyName").textContent = data.name || "-";

  syncSectorDropdown(data.matchedSectorName || "", Boolean(data.manualSector));

  el("currentPrice").textContent = data.price ? "$" + data.price.toFixed(2) : "-";
  el("fwdEpsInput").value = data.fwdEps ? data.fwdEps.toFixed(2) : "";
  el("epsSourceNote").textContent = data.fwdEps ? "Editable (market est.)" : "Enter custom EPS";

  el("histFwdPe").textContent = state.histPe.toFixed(1) + "x";
  el("histMethodNote").textContent = data.histMethodNote || "5Y symbol median";

  el("peerCurrFwdPe").textContent = state.peerCurrPe.toFixed(1) + "x";
  el("peerMethodNote").textContent = data.peerMethodNote || "Live peer group median";

  if (data.consensus && data.consensus > 0) {
    el("consensusTarget").textContent = "$" + data.consensus.toFixed(2);
    el("consensusNote").textContent = data.consensusSource ? ("Via " + data.consensusSource) : "Analyst 12M target";
    if (data.price && data.price > 0) {
      const cDiff = ((data.consensus - data.price) / data.price) * 100;
      const sign = cDiff >= 0 ? "+" : "";
      el("consensusDiff").textContent = "(" + sign + cDiff.toFixed(1) + "%)";
      el("consensusDiff").className = "consensus-diff " + (cDiff >= 0 ? "pos" : "neg");
    } else {
      el("consensusDiff").textContent = "";
    }
  } else {
    el("consensusTarget").textContent = "N/A";
    el("consensusDiff").textContent = "";
    el("consensusNote").textContent = "Analyst 12M target";
  }

  renderPeers(data.peers || []);
  updateSliderBoundsAndButtons(false);
  updateValuation();
}

async function handleManualSectorChange() {
  const chosenSector = el("sectorSelect").value;
  if (!chosenSector || !state.ticker) return;

  const cacheKey = "sv_quote_" + state.ticker;
  let cachedObj = null;
  try {
    const raw = sessionStorage.getItem(cacheKey);
    if (raw) cachedObj = JSON.parse(raw);
  } catch (e) {}

  setStatus("Calculating live peer median for " + chosenSector + "...", false);
  const keys = getKeys();
  const symbolHistPe = cachedObj ? cachedObj.rawSymbolHistPe : null;
  const peerInfo = await discoverPeersAndMultiples(state.ticker, chosenSector, "", symbolHistPe, keys);

  state.histPe = peerInfo.histPe;
  state.peerCurrPe = peerInfo.peerCurrPe;

  el("histFwdPe").textContent = state.histPe.toFixed(1) + "x";
  el("histMethodNote").textContent = peerInfo.histMethodNote;
  el("peerCurrFwdPe").textContent = state.peerCurrPe.toFixed(1) + "x";
  el("peerMethodNote").textContent = peerInfo.peerMethodNote;

  syncSectorDropdown(chosenSector, true);
  renderPeers(peerInfo.peers);
  updateSliderBoundsAndButtons(false);
  updateValuation();

  if (cachedObj) {
    cachedObj.sector = chosenSector;
    cachedObj.matchedSectorName = chosenSector;
    cachedObj.manualSector = true;
    cachedObj.peers = peerInfo.peers;
    cachedObj.histPe = peerInfo.histPe;
    cachedObj.histMethodNote = peerInfo.histMethodNote;
    cachedObj.peerCurrPe = peerInfo.peerCurrPe;
    cachedObj.peerMethodNote = peerInfo.peerMethodNote;
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify(cachedObj));
    } catch (e) {}
  }

  setStatus("Updated peers & medians for " + chosenSector + ".", false);
}

async function evaluateStock(forceLive) {
  const rawInput = el("tickerInput").value.trim();
  if (!rawInput) return;

  const ticker = normalizeTicker(rawInput);
  el("tickerInput").value = ticker;

  const cacheKey = "sv_quote_" + ticker;
  if (!forceLive) {
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        applyData(JSON.parse(cached));
        setStatus("Loaded cached valuation for " + ticker + ". Tap ↻ for live.", false);
        return;
      }
    } catch (e) {}
  }

  setStatus("Evaluating " + ticker + " & live peer multiples...", false);
  const keys = getKeys();
  let data = null;
  let errors = [];

  if (isCanadianTicker(ticker)) {
    try {
      data = await fetchAlphaVantageCanadian(ticker, keys.av);
    } catch (e1) {
      errors.push("AV: " + e1.message);
      try {
        data = await fetchCloudflareWorker(ticker, keys.cfWorker);
      } catch (e2) {
        errors.push("CF: " + e2.message);
      }
    }
    if (data) {
      data = await enrichCanadianFundamentals(ticker, data, keys);
    }
  } else {
    try {
      data = await fetchFinnhub(ticker, keys.fh);
    } catch (e1) {
      errors.push("FH: " + e1.message);
      try {
        data = await fetchCloudflareWorker(ticker, keys.cfWorker);
      } catch (e2) {
        errors.push("CF: " + e2.message);
        try {
          data = await fetchTwelveData(ticker, keys.td);
        } catch (e3) {
          errors.push("TD: " + e3.message);
          try {
            data = await fetchFmp(ticker, keys.fmp);
          } catch (e4) {
            errors.push("FMP: " + e4.message);
          }
        }
      }
    }
    if (data) {
      data = await enrichUSFundamentals(ticker, data, keys);
    }
  }

  if (!data) {
    setStatus("Failed for " + ticker + " (" + errors.join(" | ") + ")", true);
    return;
  }

  data.ticker = ticker;
  data.rawSymbolHistPe = data.historicFwdPe || null;

  const peerInfo = await discoverPeersAndMultiples(
    ticker,
    data.sector,
    data.industry,
    data.rawSymbolHistPe,
    keys
  );

  data.matchedSectorName = peerInfo.matchedSectorName;
  data.manualSector = false;
  data.peers = peerInfo.peers;
  data.histPe = peerInfo.histPe;
  data.histMethodNote = peerInfo.histMethodNote;
  data.peerCurrPe = peerInfo.peerCurrPe;
  data.peerMethodNote = peerInfo.peerMethodNote;

  try {
    sessionStorage.setItem(cacheKey, JSON.stringify(data));
  } catch (e) {}

  applyData(data);
  setStatus("Updated " + ticker + " via " + data.provider + ".", false);
}

document.addEventListener("DOMContentLoaded", function() {
  loadKeys();

  el("saveKeysBtn").addEventListener("click", function() {
    const keys = getKeys();
    localStorage.setItem("sv_av_key", keys.av);
    localStorage.setItem("sv_fh_key", keys.fh);
    localStorage.setItem("sv_fmp_key", keys.fmp);
    localStorage.setItem("sv_td_key", keys.td);
    localStorage.setItem("sv_cf_worker_url", keys.cfWorker);
    setStatus("All settings saved locally.", false);
  });

  el("restoreKeysBtn").addEventListener("click", function() {
    localStorage.setItem("sv_av_key", DEFAULT_KEYS.av);
    localStorage.setItem("sv_fh_key", DEFAULT_KEYS.fh);
    localStorage.setItem("sv_fmp_key", DEFAULT_KEYS.fmp);
    localStorage.setItem("sv_td_key", DEFAULT_KEYS.td);
    localStorage.setItem("sv_cf_worker_url", DEFAULT_KEYS.cfWorker);
    loadKeys();
    setStatus("Default API keys and Worker URL restored.", false);
  });

  el("evaluateBtn").addEventListener("click", function() {
    evaluateStock(false);
  });

  el("refreshBtn").addEventListener("click", function() {
    evaluateStock(true);
  });

  el("tickerInput").addEventListener("keydown", function(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      evaluateStock(false);
    }
  });

  document.querySelectorAll(".quick-btn").forEach(function(btn) {
    btn.addEventListener("click", function() {
      el("tickerInput").value = btn.getAttribute("data-ticker");
      evaluateStock(false);
    });
  });

  el("sectorSelect").addEventListener("change", handleManualSectorChange);

  el("fwdEpsInput").addEventListener("input", function() {
    el("epsSourceNote").textContent = "Custom manual EPS";
    updateValuation();
  });

  el("multipleSlider").addEventListener("input", updateValuation);

  el("applyHistMedBtn").addEventListener("click", function() {
    el("multipleSlider").value = state.histPe.toFixed(1);
    updateValuation();
  });

  el("applyPeerMedBtn").addEventListener("click", function() {
    el("multipleSlider").value = state.peerCurrPe.toFixed(1);
    updateValuation();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(function() {});
  }

  evaluateStock(false);
});
