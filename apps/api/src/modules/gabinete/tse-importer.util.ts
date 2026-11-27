export interface TseParsedRow {
  ibgeCode?: string;
  municipalityName?: string;
  electionYear: number;
  office: 'senador' | 'deputado_federal';
  candidateName?: string;
  candidateNumber?: string;
  nominalVotes: number;
  validVotesTotal?: number | null;
  voteSharePct?: number | null;
  cityRank?: number | null;
}

export function normalizeMunicipalityKey(raw?: string | null): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['"`]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

function parseInteger(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : null;
  const cleaned = String(val).replace(/[^\d-]/g, '');
  if (!cleaned) return null;
  const n = Number.parseInt(cleaned, 10);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

function parseNumericPct(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
  const cleaned = String(val).trim().replace('%', '').replace(/\./g, '').replace(',', '.');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Faz o parse de arquivos CSV oficiais do TSE (delimitados por ';' ou ',') ou listas JSON
 * contendo a votação nominal por município do Ceará.
 */
export function parseTseImportPayload(
  input: {
    csv?: string;
    rows?: Array<Record<string, any>>;
    defaultYear?: number;
    defaultOffice?: 'senador' | 'deputado_federal';
    candidateFilter?: string;
  },
): TseParsedRow[] {
  const defaultYear = input.defaultYear ?? 2026;
  const defaultOffice = input.defaultOffice ?? 'senador';
  const candidateNeedle = normalizeMunicipalityKey(input.candidateFilter ?? 'luizianne');

  let rawObjects: Array<Record<string, any>> = [];

  if (Array.isArray(input.rows) && input.rows.length > 0) {
    rawObjects = input.rows;
  } else if (typeof input.csv === 'string' && input.csv.trim().length > 0) {
    const lines = input.csv
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];

    const first = lines[0];
    const delimiter = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ',';
    const headers = splitCsvLine(first, delimiter).map((h) =>
      h.replace(/^"|"$/g, '').trim().toLowerCase(),
    );

    for (let idx = 1; idx < lines.length; idx++) {
      const cols = splitCsvLine(lines[idx], delimiter);
      const obj: Record<string, any> = {};
      headers.forEach((h, colIdx) => {
        obj[h] = cols[colIdx]?.replace(/^"|"$/g, '').trim() ?? '';
      });
      rawObjects.push(obj);
    }
  }

  // Agrupa por município + ano + cargo (caso o CSV do TSE venha por zona/seção eleitoral!)
  const aggregated = new Map<string, TseParsedRow>();

  for (const r of rawObjects) {
    const uf = String(r.sg_uf ?? r.uf ?? 'CE').trim().toUpperCase();
    if (uf && uf !== 'CE') continue;

    const candName = String(
      r.nm_votavel ?? r.nm_urna_candidato ?? r.nm_candidato ?? r.candidate_name ?? r.candidato ?? '',
    ).trim();

    if (candName && candidateNeedle && !normalizeMunicipalityKey(candName).includes(candidateNeedle)) {
      continue;
    }

    const rawOffice = normalizeMunicipalityKey(
      r.ds_cargo ?? r.cargo ?? r.office ?? defaultOffice,
    );
    const office: 'senador' | 'deputado_federal' = rawOffice.includes('deputad')
      ? 'deputado_federal'
      : 'senador';

    const year =
      parseInteger(r.ano_eleicao ?? r.election_year ?? r.ano) ?? defaultYear;

    const ibgeRaw = String(
      r.cd_municipio_ibge ?? r.ibge_code ?? r.ibge ?? r.codigo_ibge ?? '',
    ).trim();
    const munName = String(
      r.nm_municipio ?? r.municipality_name ?? r.municipio ?? r.cidade ?? '',
    ).trim();

    if (!ibgeRaw && !munName) continue;

    const votes =
      parseInteger(
        r.qt_votos_nominais ??
          r.qt_votos_nominais_validos ??
          r.qt_votos ??
          r.nominal_votes ??
          r.votos ??
          0,
      ) ?? 0;

    const validTotal = parseInteger(
      r.qt_votos_validos ?? r.valid_votes_total ?? r.votos_validos,
    );
    const pct = parseNumericPct(
      r.pc_votos ?? r.vote_share_pct ?? r.percentual ?? r.pct,
    );
    const rank = parseInteger(
      r.nr_colocacao ?? r.city_rank ?? r.colocacao ?? r.rank,
    );
    const candNum = String(
      r.nr_votavel ?? r.nr_candidato ?? r.candidate_number ?? '',
    ).trim() || undefined;

    const key = `${ibgeRaw || normalizeMunicipalityKey(munName)}:${year}:${office}`;
    const existing = aggregated.get(key);
    if (existing) {
      existing.nominalVotes += votes;
      if (validTotal != null) existing.validVotesTotal = validTotal;
      if (pct != null) existing.voteSharePct = pct;
      if (rank != null) existing.cityRank = rank;
    } else {
      aggregated.set(key, {
        ibgeCode: ibgeRaw || undefined,
        municipalityName: munName || undefined,
        electionYear: year,
        office,
        candidateName: candName || 'LUIZIANNE LINS',
        candidateNumber: candNum,
        nominalVotes: votes,
        validVotesTotal: validTotal,
        voteSharePct: pct,
        cityRank: rank,
      });
    }
  }

  return [...aggregated.values()];
}
