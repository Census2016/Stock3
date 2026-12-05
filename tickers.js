const DEFAULT_KEYS = {
  av: "ETC5ILM82TVY22KU",
  fh: "dc9odehr01qrej0rsf30dc9odehr01qrej0rsf3g",
  fmp: "K8Mt6D5GMju7ewmwKBMC9Wj7LjmtORxi",
  td: "596fa882df7a4387b30f745ba56ad264",
  cfWorker: "https://stock-proxy.census2016survey.workers.dev"
};

const TSX_META = {
  "T.TRT": { name: "TELUS Corporation", sector: "Communication Services", usPeer: "TU", peers: ["BCE.TRT", "RCI-B.TRT", "QBR-B.TRT"] },
  "BCE.TRT": { name: "BCE Inc.", sector: "Communication Services", usPeer: "BCE", peers: ["T.TRT", "RCI-B.TRT", "QBR-B.TRT"] },
  "RCI-B.TRT": { name: "Rogers Communications Inc.", sector: "Communication Services", usPeer: "RCI", peers: ["T.TRT", "BCE.TRT", "QBR-B.TRT"] },
  "RY.TRT": { name: "Royal Bank of Canada", sector: "Financials", usPeer: "RY", peers: ["TD.TRT", "BMO.TRT", "BNS.TRT", "CM.TRT"] },
  "TD.TRT": { name: "Toronto-Dominion Bank", sector: "Financials", usPeer: "TD", peers: ["RY.TRT", "BMO.TRT", "BNS.TRT", "CM.TRT"] },
  "BMO.TRT": { name: "Bank of Montreal", sector: "Financials", usPeer: "BMO", peers: ["RY.TRT", "TD.TRT", "BNS.TRT", "CM.TRT"] },
  "BNS.TRT": { name: "Bank of Nova Scotia", sector: "Financials", usPeer: "BNS", peers: ["RY.TRT", "TD.TRT", "BMO.TRT", "CM.TRT"] },
  "CM.TRT": { name: "Canadian Imperial Bank of Commerce", sector: "Financials", usPeer: "CM", peers: ["RY.TRT", "TD.TRT", "BMO.TRT", "BNS.TRT"] },
  "SHOP.TRT": { name: "Shopify Inc.", sector: "Technology", usPeer: "SHOP", peers: ["CSU.TRT", "OTEX.TRT", "DSG.TRT", "LSPD.TRT"] },
  "CSU.TRT": { name: "Constellation Software Inc.", sector: "Technology", usPeer: "", peers: ["SHOP.TRT", "OTEX.TRT", "DSG.TRT"] },
  "ENB.TRT": { name: "Enbridge Inc.", sector: "Energy", usPeer: "ENB", peers: ["TRP.TRT", "CNQ.TRT", "SU.TRT", "PPL.TRT"] },
  "TRP.TRT": { name: "TC Energy Corporation", sector: "Energy", usPeer: "TRP", peers: ["ENB.TRT", "PPL.TRT", "KEY.TRT"] },
  "CNQ.TRT": { name: "Canadian Natural Resources", sector: "Energy", usPeer: "CNQ", peers: ["SU.TRT", "CVE.TRT", "IMO.TRT", "ENB.TRT"] },
  "SU.TRT": { name: "Suncor Energy Inc.", sector: "Energy", usPeer: "SU", peers: ["CNQ.TRT", "CVE.TRT", "IMO.TRT"] },
  "CNR.TRT": { name: "Canadian National Railway", sector: "Industrials", usPeer: "CNI", peers: ["CP.TRT", "WCN.TRT", "TFII.TRT"] },
  "CP.TRT": { name: "Canadian Pacific Kansas City", sector: "Industrials", usPeer: "CP", peers: ["CNR.TRT", "WCN.TRT", "TFII.TRT"] },
  "ATD.TRT": { name: "Alimentation Couche-Tard", sector: "Consumer Staples", usPeer: "", peers: ["DOL.TRT", "L.TRT", "MRU.TRT", "EMP-A.TRT"] },
  "DOL.TRT": { name: "Dollarama Inc.", sector: "Consumer Discretionary", usPeer: "", peers: ["ATD.TRT", "L.TRT", "CTC-A.TRT"] },
  "AQN.TRT": { name: "Algonquin Power & Utilities Corp.", sector: "Utilities", usPeer: "AQN", peers: ["FTS.TRT", "EMA.TRT", "H.TRT", "CU.TRT", "NPI.TRT"] },
  "NPI.TRT": { name: "Northland Power Inc.", sector: "Utilities", usPeer: "", peers: ["FTS.TRT", "EMA.TRT", "H.TRT", "CU.TRT", "BEP-UN.TRT"] },
  "FTS.TRT": { name: "Fortis Inc.", sector: "Utilities", usPeer: "FTS", peers: ["EMA.TRT", "H.TRT", "CU.TRT", "NPI.TRT"] },
  "EMA.TRT": { name: "Emera Incorporated", sector: "Utilities", usPeer: "", peers: ["FTS.TRT", "H.TRT", "CU.TRT", "NPI.TRT"] },
  "H.TRT": { name: "Hydro One Limited", sector: "Utilities", usPeer: "", peers: ["FTS.TRT", "EMA.TRT", "CU.TRT", "NPI.TRT"] },
  "CU.TRT": { name: "Canadian Utilities Limited", sector: "Utilities", usPeer: "", peers: ["FTS.TRT", "EMA.TRT", "H.TRT", "NPI.TRT"] }
};

const SECTOR_BENCHMARKS = [
  { name: "Utilities", keys: ["utility", "utilities", "electric", "water", "gas", "renewable", "power"], pe: 16.5, cadPeers: ["FTS.TRT", "EMA.TRT", "H.TRT", "CU.TRT", "NPI.TRT"], usPeers: ["NEE", "DUK", "SO", "AEP", "EXC"] },
  { name: "Communication Services", keys: ["telecom", "communication", "wireless", "media", "broadcasting"], pe: 13.5, cadPeers: ["T.TRT", "BCE.TRT", "RCI-B.TRT", "QBR-B.TRT"], usPeers: ["VZ", "T", "TMUS", "CMCSA", "DIS"] },
  { name: "Financials", keys: ["financial", "bank", "insurance", "capital markets", "credit"], pe: 13.5, cadPeers: ["RY.TRT", "TD.TRT", "BMO.TRT", "BNS.TRT", "CM.TRT"], usPeers: ["JPM", "BAC", "WFC", "C", "GS"] },
  { name: "Consumer Staples", keys: ["consumer defensive", "consumer staples", "food", "beverage", "household", "tobacco", "grocery"], pe: 20.5, cadPeers: ["ATD.TRT", "L.TRT", "MRU.TRT", "EMP-A.TRT", "SAP.TRT"], usPeers: ["PG", "KO", "PEP", "WMT", "COST"] },
  { name: "Consumer Discretionary", keys: ["consumer cyclical", "consumer discretionary", "retail", "gaming", "gambling", "hospitality", "apparel", "auto"], pe: 19.5, cadPeers: ["DOL.TRT", "QSR.TRT", "CTC-A.TRT", "GIL.TRT", "ATZ.TRT"], usPeers: ["AMZN", "HD", "MCD", "NKE", "LOW"] },
  { name: "Technology", keys: ["technology", "software", "semiconductor", "it services", "hardware"], pe: 26.5, cadPeers: ["SHOP.TRT", "CSU.TRT", "OTEX.TRT", "DSG.TRT", "LSPD.TRT"], usPeers: ["MSFT", "AAPL", "ORCL", "CRM", "ADBE"] },
  { name: "Healthcare", keys: ["healthcare", "biotech", "pharmaceutical", "medical"], pe: 18.5, cadPeers: ["BHC.TRT", "SIA.TRT", "EXE.TRT", "WELL.TRT"], usPeers: ["UNH", "JNJ", "LLY", "ABBV", "MRK"] },
  { name: "Industrials", keys: ["industrial", "aerospace", "defense", "machinery", "transportation", "railroad"], pe: 19.0, cadPeers: ["CNR.TRT", "CP.TRT", "WCN.TRT", "TFII.TRT", "WSP.TRT"], usPeers: ["UNP", "CAT", "HON", "GE", "UPS"] },
  { name: "Energy", keys: ["energy", "oil", "gas & consumable", "pipeline", "midstream"], pe: 12.0, cadPeers: ["ENB.TRT", "TRP.TRT", "CNQ.TRT", "SU.TRT", "CVE.TRT"], usPeers: ["XOM", "CVX", "COP", "SLB", "EOG"] },
  { name: "Real Estate", keys: ["real estate", "reit"], pe: 17.5, cadPeers: ["REI-UN.TRT", "CAR-UN.TRT", "GRT-UN.TRT", "AP-UN.TRT", "SRU-UN.TRT"], usPeers: ["PLD", "AMT", "EQIX", "SPG", "O"] },
  { name: "Materials", keys: ["basic materials", "materials", "chemicals", "mining", "metals", "gold", "fertilizer"], pe: 15.5, cadPeers: ["NTR.TRT", "AEM.TRT", "ABX.TRT", "FNV.TRT", "TECK-B.TRT"], usPeers: ["LIN", "APD", "NEM", "FCX", "NUE"] }
];
