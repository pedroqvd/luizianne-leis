/**
 * Leitor de planilhas .xlsx ZERO-dependência (roda só no navegador).
 *
 * - Lê o ZIP pelo central directory (sem libs), descomprime entradas deflate
 *   com DecompressionStream('deflate-raw') e entradas "store" (método 0) direto.
 * - Faz parse de workbook.xml, workbook.xml.rels, sharedStrings.xml, styles.xml
 *   e worksheets/sheetN.xml com DOMParser.
 * - Trata células inlineStr, shared strings, números, booleanos, datas seriais
 *   (via estilo de data) e colunas vazias (referência A1).
 *
 * Também normaliza cabeçalhos comuns do SIOP / planilha interna do gabinete
 * para linhas de emenda (mapPlanilhaToEmendas). Custo R$ 0: nada externo.
 */

import type { PlanilhaEmendaRow } from './emendas-v3.types';

export interface XlsxSheet {
  name: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface XlsxParseResult {
  sheets: XlsxSheet[];
}

/** Linha de emenda vinda de planilha (rascunho; compatível com PlanilhaEmendaRow). */
export interface PlanilhaEmendaRowDraft {
  codigo: string;
  ano: number | null;
  municipio: string | null;
  beneficiario: string | null;
  cnpj: string | null;
  valorIndicado: number | null;
  valorPago: number | null;
  area: string | null;
  objeto: string | null;
  modalidade: string | null;
  /** Autor/parlamentar, quando a planilha traz a coluna (útil p/ regra "100% Luizianne"). */
  autor?: string | null;
  /** Valor empenhado, quando a planilha traz a coluna. */
  valorEmpenhado?: number | null;
}

// ───────────────────────── ZIP ─────────────────────────

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  localOffset: number;
}

function readZipDirectory(buf: Uint8Array): Map<string, ZipEntry> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // End Of Central Directory: assinatura 0x06054b50, procurada de trás pra frente
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Arquivo inválido: não é um .xlsx (ZIP) reconhecível.');

  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, ZipEntry>();

  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = decoder.decode(buf.subarray(p + 46, p + 46 + nameLen));
    entries.set(name.replace(/\\/g, '/'), { name, method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readZipEntry(buf: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const lh = entry.localOffset;
  if (dv.getUint32(lh, true) !== 0x04034b50) throw new Error(`Entrada ZIP corrompida: ${entry.name}`);
  const nameLen = dv.getUint16(lh + 26, true);
  const extraLen = dv.getUint16(lh + 28, true);
  const start = lh + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + entry.compSize);

  if (entry.method === 0) return data;
  if (entry.method !== 8) throw new Error(`Compressão ZIP não suportada (método ${entry.method}).`);
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Navegador sem suporte a DecompressionStream — atualize o navegador.');
  }
  const copy = data.slice(); // ArrayBuffer próprio (evita offsets do buffer original)
  const stream = new Blob([copy.buffer as ArrayBuffer])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ───────────────────────── XML helpers ─────────────────────────

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('XML inválido dentro do .xlsx.');
  return doc;
}

const els = (node: Document | Element, local: string): Element[] =>
  Array.from(node.getElementsByTagNameNS('*', local));

const children = (node: Element, local: string): Element[] =>
  Array.from(node.children).filter((c) => c.localName === local);

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function relId(el: Element): string | null {
  return el.getAttributeNS(REL_NS, 'id') || el.getAttribute('r:id') || el.getAttribute('id');
}

/** Texto de um <si>/<is>, concatenando runs e ignorando guias fonéticos (rPh). */
function richText(el: Element): string {
  return els(el, 't')
    .filter((t) => {
      for (let p = t.parentElement; p && p !== el; p = p.parentElement) if (p.localName === 'rPh') return false;
      return true;
    })
    .map((t) => t.textContent ?? '')
    .join('');
}

// ───────────────────────── Datas ─────────────────────────

/** Converte data serial do Excel (sistema 1900; ou 1904 se `date1904`) para ISO (AAAA-MM-DD ou com hora). */
export function excelSerialToISO(serial: number, date1904 = false): string {
  if (!Number.isFinite(serial)) return '';
  // Época 1899-12-30 já compensa o bug do "29/02/1900" do Lotus para seriais > 60.
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const ms = Math.round(serial * 86400000);
  const d = new Date(epoch + ms);
  const iso = d.toISOString();
  const hasTime = Math.abs(serial % 1) > 1e-9;
  return hasTime ? iso.slice(0, 19) : iso.slice(0, 10);
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function isDateFormatCode(code: string): boolean {
  const clean = code
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .toLowerCase();
  return /[dmyhs]/.test(clean) && !/[0#?]/.test(clean.replace(/[dmyhs]/g, ''));
}

/** Retorna, por índice de estilo (atributo s da célula), se é formato de data. */
function parseDateStyles(stylesXml: string | null): boolean[] {
  if (!stylesXml) return [];
  const doc = parseXml(stylesXml);
  const custom = new Map<number, string>();
  for (const nf of els(doc, 'numFmt')) {
    custom.set(Number(nf.getAttribute('numFmtId')), nf.getAttribute('formatCode') ?? '');
  }
  const cellXfs = els(doc, 'cellXfs')[0];
  if (!cellXfs) return [];
  return children(cellXfs, 'xf').map((xf) => {
    const id = Number(xf.getAttribute('numFmtId') ?? 0);
    if (BUILTIN_DATE_FMTS.has(id)) return true;
    const code = custom.get(id);
    return code ? isDateFormatCode(code) : false;
  });
}

// ───────────────────────── Células ─────────────────────────

/** "BC12" → índice de coluna 0-based (54). */
function colIndexFromRef(ref: string): number {
  const m = /^([A-Z]+)/i.exec(ref);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function colLetter(idx: number): string {
  let s = '';
  let n = idx + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellValue(
  c: Element,
  shared: string[],
  dateStyles: boolean[],
  date1904: boolean,
): string {
  const t = c.getAttribute('t') ?? 'n';
  const vEl = children(c, 'v')[0];
  const v = vEl?.textContent ?? '';
  switch (t) {
    case 's':
      return shared[Number(v)] ?? '';
    case 'inlineStr': {
      const is = children(c, 'is')[0];
      return is ? richText(is) : v;
    }
    case 'str':
    case 'e':
      return v;
    case 'b':
      return v === '1' ? 'VERDADEIRO' : v === '0' ? 'FALSO' : v;
    case 'd':
      return v.slice(0, 10);
    default: {
      if (v === '') return '';
      const s = Number(c.getAttribute('s') ?? 0);
      const num = Number(v);
      if (dateStyles[s] && Number.isFinite(num)) return excelSerialToISO(num, date1904);
      return v;
    }
  }
}

function parseSheet(
  xml: string,
  shared: string[],
  dateStyles: boolean[],
  date1904: boolean,
): string[][] {
  const doc = parseXml(xml);
  const grid: string[][] = [];
  const sheetData = els(doc, 'sheetData')[0];
  if (!sheetData) return grid;

  let nextRow = 0;
  for (const r of children(sheetData, 'row')) {
    const rAttr = Number(r.getAttribute('r'));
    const rowIdx = Number.isFinite(rAttr) && rAttr > 0 ? rAttr - 1 : nextRow;
    nextRow = rowIdx + 1;
    const row: string[] = [];
    let nextCol = 0;
    for (const c of children(r, 'c')) {
      const ref = c.getAttribute('r');
      const ci = ref ? colIndexFromRef(ref) : nextCol;
      const col = ci >= 0 ? ci : nextCol;
      nextCol = col + 1;
      row[col] = cellValue(c, shared, dateStyles, date1904).trim();
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
    grid[rowIdx] = row;
  }
  for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
  return grid;
}

function gridToSheet(name: string, grid: string[][]): XlsxSheet {
  const isEmpty = (r: string[]) => !r.some((v) => v !== '');
  const hIdx = grid.findIndex((r) => !isEmpty(r));
  if (hIdx < 0) return { name, headers: [], rows: [] };

  const width = Math.max(...grid.slice(hIdx).map((r) => r.length));
  const seen = new Map<string, number>();
  const headers: string[] = [];
  for (let i = 0; i < width; i++) {
    let h = (grid[hIdx][i] ?? '').replace(/\s+/g, ' ').trim() || colLetter(i);
    const count = seen.get(h) ?? 0;
    seen.set(h, count + 1);
    if (count > 0) h = `${h} (${count + 1})`;
    headers.push(h);
  }

  const rows: Record<string, string>[] = [];
  for (const r of grid.slice(hIdx + 1)) {
    if (isEmpty(r)) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? '';
    });
    rows.push(obj);
  }
  return { name, headers, rows };
}

function resolveTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `xl/${target}`.split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

// ───────────────────────── API pública ─────────────────────────

export async function parseXlsxFile(file: File | ArrayBuffer): Promise<XlsxParseResult> {
  const ab = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  const buf = new Uint8Array(ab);
  const zip = readZipDirectory(buf);
  const decoder = new TextDecoder('utf-8');

  const readText = async (path: string): Promise<string | null> => {
    const entry = zip.get(path);
    if (!entry) return null;
    return decoder.decode(await readZipEntry(buf, entry));
  };

  const workbookXml = await readText('xl/workbook.xml');
  if (!workbookXml) throw new Error('Planilha inválida: xl/workbook.xml não encontrado (é um .xlsx?).');
  const wb = parseXml(workbookXml);
  const date1904 = els(wb, 'workbookPr').some((p) => /^(1|true)$/i.test(p.getAttribute('date1904') ?? ''));

  const rels = new Map<string, string>();
  const relsXml = await readText('xl/_rels/workbook.xml.rels');
  if (relsXml) {
    for (const rel of els(parseXml(relsXml), 'Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) rels.set(id, resolveTarget(target));
    }
  }

  const shared: string[] = [];
  const ssXml = await readText('xl/sharedStrings.xml');
  if (ssXml) {
    const ss = parseXml(ssXml);
    const sst = ss.documentElement;
    for (const si of children(sst, 'si')) shared.push(richText(si));
  }

  const dateStyles = parseDateStyles(await readText('xl/styles.xml'));

  const sheets: XlsxSheet[] = [];
  const sheetEls = els(wb, 'sheet');
  for (let i = 0; i < sheetEls.length; i++) {
    const s = sheetEls[i];
    const name = s.getAttribute('name') ?? `Planilha ${i + 1}`;
    const rid = relId(s);
    const path = (rid && rels.get(rid)) || `xl/worksheets/sheet${i + 1}.xml`;
    const xml = await readText(path);
    if (!xml) continue;
    sheets.push(gridToSheet(name, parseSheet(xml, shared, dateStyles, date1904)));
  }
  return { sheets };
}

// ───────────────────────── Normalização p/ emendas ─────────────────────────

/** Converte número em formato BR ("R$ 1.234,56", "1.234.567") ou do Excel ("1234.56"). */
export function parseNumeroBR(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  let s = String(raw).replace(/R\$|\s| /gi, '').trim();
  if (!s || s === '-' || s === '—') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

const normHeader = (h: string) =>
  h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

type Campo =
  | 'codigo'
  | 'ano'
  | 'autor'
  | 'municipio'
  | 'beneficiario'
  | 'cnpj'
  | 'valorIndicado'
  | 'valorEmpenhado'
  | 'valorPago'
  | 'area'
  | 'objeto'
  | 'modalidade';

// Ordem importa: o primeiro padrão que casa define o campo do cabeçalho.
const PADROES: Array<[Campo, RegExp]> = [
  ['cnpj', /\bcnpj\b/],
  ['valorPago', /\bpag(o|os|a|as|amento)\b|\bvalor pago\b|\bliquidado e pago\b/],
  ['valorEmpenhado', /\bempenhad|\bempenho\b/],
  [
    'valorIndicado',
    /\bindicad|\bvalor (da )?emenda\b|\bdotacao\b|\baprovad|\bautorizad|\bsolicitad|\bvalor total\b|^valor$|^valor rs$/,
  ],
  [
    'codigo',
    /^(cod|codigo|n|no|nr|num|numero)( da| de)? emenda\b|^emenda( parlamentar)?$|^codigo$|^cod$|\bidentificador\b/,
  ],
  ['ano', /^ano\b|\bexercicio\b/],
  ['autor', /\bautor|\bparlamentar\b/],
  ['municipio', /\bmunicipio|\bcidade\b|\blocalidade\b/],
  ['beneficiario', /\bbeneficiari|\bfavorecid|\bentidade\b|\bdestinatari|\bproponente\b|\brecebedor|\bconvenente\b/],
  ['area', /\barea\b|\bfuncao\b|\bsetor\b|\beixo\b|\btema\b/],
  ['objeto', /\bobjeto\b|\bdescricao\b|\bfinalidade\b/],
  ['modalidade', /\bmodalidade\b|\btransferencia\b|\binstrumento\b/],
];

function mapearCabecalhos(headers: string[]): Partial<Record<Campo, string>> {
  const out: Partial<Record<Campo, string>> = {};
  for (const h of headers) {
    const n = normHeader(h);
    if (!n) continue;
    for (const [campo, re] of PADROES) {
      if (re.test(n)) {
        if (!out[campo]) out[campo] = h;
        break;
      }
    }
  }
  return out;
}

function normalizarModalidade(v: string | null): string | null {
  if (!v) return null;
  const n = normHeader(v);
  if (/\bpix\b|transferencia especial|especial/.test(n)) return 'PIX';
  if (/fundo a fundo/.test(n)) return 'Fundo a fundo';
  if (/convenio|contrato de repasse/.test(n)) return 'Convênio';
  return v.trim();
}

function normalizarCnpj(v: string | null): string | null {
  if (!v) return null;
  const d = v.replace(/\D/g, '');
  if (d.length === 14) return d;
  if (d.length > 0 && d.length < 14 && /^\d+$/.test(v.trim())) return d.padStart(14, '0'); // CNPJ numérico sem zeros à esquerda
  return v.trim() || null;
}

function extrairAno(anoRaw: string | null, codigo: string): number | null {
  const fromCol = anoRaw ? Number(String(anoRaw).replace(/\D/g, '').slice(0, 4)) : NaN;
  if (Number.isFinite(fromCol) && fromCol >= 1990 && fromCol <= 2100) return fromCol;
  const m = /^(20\d{2})/.exec(codigo.replace(/\D/g, ''));
  return m ? Number(m[1]) : null;
}

/**
 * Normaliza cabeçalhos comuns do SIOP / planilha interna para linhas de emenda.
 * Linhas sem código e sem dados descritivos (ou linhas de "Total") são ignoradas.
 * CNPJ volta só com dígitos. Valores aceitam formato BR (1.234,56).
 */
export function mapPlanilhaToEmendas(
  headers: string[],
  rows: Record<string, string>[],
): PlanilhaEmendaRowDraft[] {
  const map = mapearCabecalhos(headers);
  const get = (row: Record<string, string>, campo: Campo): string | null => {
    const h = map[campo];
    if (!h) return null;
    const v = (row[h] ?? '').trim();
    return v ? v : null;
  };

  const out: PlanilhaEmendaRowDraft[] = [];
  for (const row of rows) {
    const firstCell = (row[headers[0]] ?? '').trim();
    if (/^total\b/i.test(normHeader(firstCell))) continue;

    const codigo = (get(row, 'codigo') ?? '').replace(/\s+/g, '');
    const municipio = get(row, 'municipio');
    const beneficiario = get(row, 'beneficiario');
    const objeto = get(row, 'objeto');
    if (!codigo && !municipio && !beneficiario && !objeto) continue;

    out.push({
      codigo,
      ano: extrairAno(get(row, 'ano'), codigo),
      municipio,
      beneficiario,
      cnpj: normalizarCnpj(get(row, 'cnpj')),
      valorIndicado: parseNumeroBR(get(row, 'valorIndicado')),
      valorPago: parseNumeroBR(get(row, 'valorPago')),
      area: get(row, 'area'),
      objeto,
      modalidade: normalizarModalidade(get(row, 'modalidade')),
      autor: get(row, 'autor'),
      valorEmpenhado: parseNumeroBR(get(row, 'valorEmpenhado')),
    });
  }
  return out;
}

/**
 * Converte o rascunho para o tipo PlanilhaEmendaRow (emendas-v3.types.ts).
 * Retorna null quando falta o ano (obrigatório) e não há `anoPadrao`.
 * Código com "/" ou só dígitos curtos é tratado como número; demais como código SIOP.
 */
export function draftToPlanilhaEmendaRow(
  d: PlanilhaEmendaRowDraft,
  anoPadrao: number | null = null,
): PlanilhaEmendaRow | null {
  const ano = d.ano ?? anoPadrao;
  if (ano == null) return null;
  const pareceNumero = !!d.codigo && d.codigo.replace(/\D/g, '').length < 8;
  return {
    ano,
    codigoEmenda: d.codigo && !pareceNumero ? d.codigo : null,
    numeroEmenda: d.codigo && pareceNumero ? d.codigo : null,
    objeto: d.objeto ?? '',
    municipio: d.municipio,
    entidadeNome: d.beneficiario,
    entidadeCnpj: d.cnpj,
    setor: d.area,
    modalidade: d.modalidade,
    autoriaVinculo: d.autor ?? null,
    valorIndicado: d.valorIndicado ?? 0,
    valorEmpenhado: d.valorEmpenhado ?? null,
    valorPago: d.valorPago ?? null,
  };
}

/** Atalho: cabeçalhos + linhas da planilha → PlanilhaEmendaRow[] (descarta linhas sem ano). */
export function mapPlanilhaToEmendaRows(
  headers: string[],
  rows: Record<string, string>[],
  anoPadrao: number | null = null,
): PlanilhaEmendaRow[] {
  return mapPlanilhaToEmendas(headers, rows)
    .map((d) => draftToPlanilhaEmendaRow(d, anoPadrao))
    .filter((r): r is PlanilhaEmendaRow => r !== null);
}
