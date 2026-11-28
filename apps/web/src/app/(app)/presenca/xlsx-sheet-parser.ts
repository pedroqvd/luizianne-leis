import type { AttendeeInput } from '@/app/(app)/actions/presenca';

export interface ParsedSheetMeeting {
  date: string;
  pauta?: string;
  encaminhamento?: string;
  attended_by: string[];
  attendees: AttendeeInput[];
}

function colToIdx(col: string): number {
  let n = 0;
  for (let i = 0; i < col.length; i++) {
    n = n * 26 + (col.charCodeAt(i) - 64);
  }
  return n - 1;
}

function parseExcelOrTextDate(raw: string, fallbackYear = new Date().getFullYear()): string | null {
  const s = (raw ?? '').trim();
  if (!s || /^(s\/\s*data|x|-)$/i.test(s)) return null;
  const num = Number(s);
  if (Number.isFinite(num) && num >= 40000 && num <= 55000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(num) * 86400000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (br) {
    const d = br[1].padStart(2, '0');
    const m = br[2].padStart(2, '0');
    let y = br[3];
    if (y.length === 2) y = `20${y}`;
    if (y.length === 3) y = `${fallbackYear}`;
    return `${y}-${m}-${d}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return null;
}

function extractAdvisors(enc: string, obs: string, pauta: string): string[] {
  const txt = `${enc} ${obs} ${pauta}`.toLowerCase();
  const list: string[] = [];
  const pairs: Array<[string, string]> = [
    ['marinete', 'Marinete'],
    ['afonso', 'Afonso'],
    ['karla', 'Karla Karam'],
    ['nágela', 'Nágela'],
    ['nagela', 'Nágela'],
    ['pedro', 'Pedro'],
    ['wladia', 'Wladia'],
    ['benedito', 'Benedito'],
  ];
  for (const [needle, label] of pairs) {
    if (txt.includes(needle) && !list.includes(label)) list.push(label);
  }
  if (txt.includes('com a deputada') || txt.includes('com a senadora') || txt.includes('com luizianne')) {
    list.unshift('Senadora Luizianne');
  }
  return list;
}

async function readZipEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const out = new Map<string, string>();

  // Localiza End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Arquivo .xlsx inválido.');

  const totalEntries = view.getUint16(eocd + 10, true);
  let cdOffset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');

  for (let e = 0; e < totalEntries; e++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);
    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue;

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      out.set(name, decoder.decode(rawSlice));
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(rawSlice);
      writer.close();
      const decompressed = await new Response(ds.readable).arrayBuffer();
      out.set(name, decoder.decode(new Uint8Array(decompressed)));
    }
  }
  return out;
}

export async function parseCabinetAttendanceFile(file: File): Promise<{
  meetings: ParsedSheetMeeting[];
  skippedCalls: number;
}> {
  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const delim = (lines[0]?.match(/;/g)?.length ?? 0) >= (lines[0]?.match(/,/g)?.length ?? 0) ? ';' : ',';
    const rows = lines.map((l) => l.split(delim).map((c) => c.replace(/^"|"$/g, '').trim()));
    return groupSpreadsheetRows(rows);
  }

  const buf = await file.arrayBuffer();
  const entries = await readZipEntries(buf);
  const dom = new DOMParser();

  const shared: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml');
  if (ssXml) {
    const doc = dom.parseFromString(ssXml, 'application/xml');
    const sis = Array.from(doc.getElementsByTagName('si'));
    for (const si of sis) {
      const ts = Array.from(si.getElementsByTagName('t'));
      shared.push(ts.map((t) => t.textContent ?? '').join(''));
    }
  }

  const sheetXml = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('Aba principal não encontrada no arquivo .xlsx.');
  const ws = dom.parseFromString(sheetXml, 'application/xml');

  const grid = new Map<string, string>();
  let maxRow = 0;
  const rowEls = Array.from(ws.getElementsByTagName('row'));
  for (const rEl of rowEls) {
    const rNum = Number(rEl.getAttribute('r') ?? 0);
    if (rNum > maxRow) maxRow = rNum;
    const cEls = Array.from(rEl.getElementsByTagName('c'));
    for (const cEl of cEls) {
      const ref = cEl.getAttribute('r') ?? '';
      const colMatch = ref.match(/^([A-Z]+)/);
      if (!colMatch) continue;
      const cIdx = colToIdx(colMatch[1]);
      const t = cEl.getAttribute('t');
      const vEl = cEl.getElementsByTagName('v')[0];
      const isEl = cEl.getElementsByTagName('is')[0];
      let val = '';
      if (t === 's' && vEl?.textContent != null) {
        val = shared[Number(vEl.textContent)] ?? '';
      } else if (t === 'inlineStr' && isEl) {
        val = Array.from(isEl.getElementsByTagName('t'))
          .map((x) => x.textContent ?? '')
          .join('');
      } else if (vEl?.textContent != null) {
        val = vEl.textContent;
      }
      if (val.trim()) grid.set(`${rNum}:${cIdx}`, val.trim());
    }
  }

  // Propaga células mescladas em DATA, PAUTA e ENCAMINHAMENTO (colunas 0, 1, 2)
  const mergeLeaders = new Map<number, number>();
  const mergeEls = Array.from(ws.getElementsByTagName('mergeCell'));
  for (const mEl of mergeEls) {
    const ref = mEl.getAttribute('ref') ?? '';
    const m = ref.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!m) continue;
    const c1 = colToIdx(m[1]);
    const r1 = Number(m[2]);
    const c2 = colToIdx(m[3]);
    const r2 = Number(m[4]);
    if (c1 === 0 && c2 === 0 && r2 > r1) {
      for (let r = r1; r <= r2; r++) mergeLeaders.set(r, r1);
    }
    for (let c = c1; c <= Math.min(c2, 2); c++) {
      const top = grid.get(`${r1}:${c}`) ?? '';
      for (let r = r1 + 1; r <= r2; r++) {
        if (!grid.get(`${r}:${c}`)) grid.set(`${r}:${c}`, top);
      }
    }
  }

  const rows: Array<string[]> = [];
  const leaders: Array<number | undefined> = [];
  for (let r = 1; r <= maxRow; r++) {
    const arr = Array.from({ length: 10 }, (_, c) => grid.get(`${r}:${c}`) ?? '');
    if (arr.some(Boolean)) {
      rows.push(arr);
      leaders.push(mergeLeaders.get(r));
    }
  }

  return groupSpreadsheetRows(rows, leaders);
}

function groupSpreadsheetRows(
  rows: Array<string[]>,
  leaders?: Array<number | undefined>,
): { meetings: ParsedSheetMeeting[]; skippedCalls: number } {
  const meetings: ParsedSheetMeeting[] = [];
  let skippedCalls = 0;
  let cur: (ParsedSheetMeeting & { leader?: number; origDt: string | null }) | null = null;
  const todayIso = new Date().toISOString().slice(0, 10);

  for (let i = 0; i < rows.length; i++) {
    const vals = rows[i];
    const f0 = (vals[0] ?? '').toUpperCase();
    if (
      f0.includes('LISTA DE PRESENTES') ||
      f0 === '2025' ||
      f0 === '2026' ||
      f0 === '2027' ||
      (f0 === 'DATA' && (vals[1] ?? '').toUpperCase().includes('PAUTA'))
    ) {
      continue;
    }
    if (
      /JANEIRO|FEVEREIRO|MARÇO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO/.test(
        f0,
      ) &&
      !vals.slice(1).some(Boolean)
    ) {
      continue;
    }

    const obs = vals[9] ?? '';
    if (/liga[çc][ãa]o/i.test(obs)) {
      skippedCalls += 1;
      continue;
    }

    const clean = (v?: string) => {
      const t = (v ?? '').trim();
      return t.toUpperCase() === 'X' ? '' : t.replace(/\s+/g, ' ');
    };

    const rawDate = vals[0] ?? '';
    const pauta = clean(vals[1]);
    const enc = clean(vals[2]);
    const nome = clean(vals[3]);
    const orgao = clean(vals[4]);
    const cargo = clean(vals[5]);
    const tel = clean(vals[6]);
    const loc = clean(vals[7]);
    const redes = clean(vals[8]);
    const cleanObs = clean(obs);
    if (!nome && !pauta && !orgao) continue;

    const dt = parseExcelOrTextDate(rawDate);
    const leader = leaders?.[i];
    const isEmail = redes.includes('@') && redes.split('@')[1]?.includes('.');

    const person: AttendeeInput = {
      attendee_name: nome || 'Visitante s/ nome',
      organization_name: orgao || undefined,
      role_title: cargo || undefined,
      phone: tel || undefined,
      email: isEmail ? redes.toLowerCase() : undefined,
      social_handle: !isEmail && redes ? redes : undefined,
      locality_raw: loc || undefined,
      observations: cleanObs || undefined,
    };

    const sameAsPrev =
      cur !== null &&
      ((leader !== undefined && cur.leader === leader) ||
        (!rawDate.trim() && !pauta && !enc) ||
        (dt !== null && cur.origDt === dt && Boolean(pauta) && cur.pauta === pauta));

    if (sameAsPrev && cur) {
      if (enc && !cur.encaminhamento) cur.encaminhamento = enc;
      cur.attendees.push(person);
    } else {
      cur = {
        leader,
        origDt: dt,
        date: dt ?? todayIso,
        pauta: pauta || undefined,
        encaminhamento: enc || undefined,
        attended_by: extractAdvisors(enc, cleanObs, pauta),
        attendees: [person],
      };
      meetings.push(cur);
    }
  }

  return { meetings, skippedCalls };
}
