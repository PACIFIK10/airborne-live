// Tickets show IATA flight numbers ("EY 206"), but aircraft broadcast ICAO
// callsigns ("ETD206"). This maps one to the other for common airlines.
const IATA_TO_ICAO = {
  '2L': 'OAW', '3K': 'JSA', '3U': 'CSC', '4U': 'GWI', '5J': 'CEB', '5X': 'UPS',
  '6E': 'IGO', '7C': 'JJA', '8M': 'MMA', '9C': 'CQH', '9W': 'JAI',
  A3: 'AEE', AA: 'AAL', AC: 'ACA', AD: 'AZU', AF: 'AFR', AI: 'AIC', AK: 'AXM',
  AM: 'AMX', AR: 'ARG', AS: 'ASA', AT: 'RAM', AV: 'AVA', AY: 'FIN', AZ: 'ITY',
  B6: 'JBU', BA: 'BAW', BG: 'BBC', BI: 'RBA', BR: 'EVA', BT: 'BTI', CA: 'CCA',
  CI: 'CAL', CM: 'CMP', CX: 'CPA', CZ: 'CSN', D8: 'NSZ', DL: 'DAL', DY: 'NOZ',
  EI: 'EIN', EK: 'UAE', ET: 'ETH', EW: 'EWG', EY: 'ETD', F9: 'FFT', FI: 'ICE',
  FJ: 'FJI', FR: 'RYR', FX: 'FDX', FZ: 'FDB', G3: 'GLO', G4: 'AAY', G9: 'ABY',
  GA: 'GIA', GF: 'GFA', HA: 'HAL', HU: 'CHH', HX: 'CRK', IB: 'IBE', IX: 'AXB',
  J2: 'AHY', J9: 'JZR', JL: 'JAL', JQ: 'JST', JU: 'ASL', KE: 'KAL', KL: 'KLM',
  KQ: 'KQA', KU: 'KAC', LA: 'LAN', LH: 'DLH', LO: 'LOT', LX: 'SWR', LY: 'ELY',
  ME: 'MEA', MF: 'CXA', MH: 'MAS', MS: 'MSR', MU: 'CES', NH: 'ANA', NK: 'NKS',
  NZ: 'ANZ', OD: 'MXD', OS: 'AUA', OU: 'CTN', OV: 'OMS', OZ: 'AAR', PC: 'PGT',
  PG: 'BKP', PK: 'PIA', PR: 'PAL', QF: 'QFA', QP: 'AKJ', QR: 'QTR', RJ: 'RJA',
  RO: 'ROT', S7: 'SBI', SA: 'SAA', SG: 'SEJ', SK: 'SAS', SN: 'BEL', SQ: 'SIA',
  SU: 'AFL', SV: 'SVA', TG: 'THA', TK: 'THY', TO: 'TVF', TP: 'TAP', TR: 'TGW',
  TS: 'TSC', U2: 'EZY', UA: 'UAL', UL: 'ALK', UX: 'AEA', VA: 'VOZ', VJ: 'VJC',
  VN: 'HVN', VS: 'VIR', VY: 'VLG', W6: 'WZZ', WF: 'WIF', WN: 'SWA', WS: 'WJA',
  WY: 'OMA', XY: 'KNE', ZH: 'CSZ',
};

/** "ey 206" -> "ETD206", "etd206" -> "ETD206", "" -> "". */
export function toCallsign(input) {
  const text = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const match = text.match(/^([A-Z0-9]{2})0*(\d{1,4}[A-Z]?)$/);
  if (match && IATA_TO_ICAO[match[1]]) return IATA_TO_ICAO[match[1]] + match[2];
  return text;
}

/** True when the text is specific enough to look up worldwide. */
export function isLookupable(input) {
  const callsign = toCallsign(input);
  return /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{4,8}$/.test(callsign);
}
