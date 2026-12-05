/**
 * Relatórios A4 de emendas — janelas imprimíveis (Imprimir / Salvar PDF), sem dependências.
 * Segue o padrão visual da Ficha de Viagem (territorio/travel-dossier.ts).
 *
 *  - openPautaSecretariaPdf: tabela executiva para audiência com Secretário(a) Estadual / Casa Civil
 *  - openExtratoInstitucionalPdf: extrato timbrado, versão limpa SEM notas internas
 */
import { formatBRL, formatDateBR } from '@/lib/utils';

export interface PautaSecretariaRow {
  codigoEmenda: string;
  numeroOb: string | null;
  dataOb: string | null;
  destinatario: string;
  valorEntrou: number;
  saldoPendente: number;
  diasNoEstado: number | null;
}

export interface ExtratoInstitucionalLinha {
  codigo: string;
  ano: number | null;
  objeto: string | null;
  valorIndicado: number;
  valorPago: number;
  entregas: string | null;
}

export interface ExtratoInstitucional {
  titulo: string;
  subtitulo?: string;
  linhas: ExtratoInstitucionalLinha[];
}

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const hojeBR = () => new Date().toLocaleDateString('pt-BR');

function logoUrl(): string {
  try {
    return `${window.location.origin}/LOGO-LUIZIANNE-03.png`;
  } catch {
    return '/LOGO-LUIZIANNE-03.png';
  }
}

const BASE_CSS = `
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;font-size:10.5pt;line-height:1.45;max-width:760px;margin:20px auto;padding:0 14px;background:#fff}
.toolbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:14px}
.btn{padding:7px 13px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer}
.btn.p{background:#7c3aed;border-color:#7c3aed;color:#fff}
header{border-bottom:2px solid #7c3aed;padding-bottom:10px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:flex-end;gap:12px}
header .brand{display:flex;align-items:center;gap:12px}
header img{height:46px;width:auto}
h1{margin:0;font-size:17pt;line-height:1.2}
.tag{font-size:8.5pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#475569}
.muted{color:#64748b;font-size:9.5pt}
.kpis{display:flex;gap:10px;margin:6px 0 14px}
.kpi{flex:1;border:1px solid #e2e8f0;border-radius:8px;padding:6px 10px}
.kpi b{display:block;font-size:13pt}.kpi span{font-size:8.5pt;color:#64748b}
table{width:100%;border-collapse:collapse;font-size:9.5pt}
thead th{background:#f5f3ff;color:#5b21b6;text-align:left;font-size:8.5pt;letter-spacing:.04em;text-transform:uppercase;padding:6px 6px;border-bottom:1.5px solid #7c3aed}
tbody td{padding:5px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top}
tbody tr{page-break-inside:avoid}
tfoot td{padding:7px 6px;border-top:2px solid #0f172a;font-weight:700}
.r{text-align:right;white-space:nowrap}.c{text-align:center;white-space:nowrap}
.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:9pt}
.warn{color:#b45309;font-weight:600}.crit{color:#dc2626;font-weight:700}
.empty{padding:18px;text-align:center;color:#64748b;border:1px dashed #cbd5e1;border-radius:8px}
footer{margin-top:20px;font-size:8.5pt;color:#64748b;border-top:1px solid #e2e8f0;padding-top:6px;display:flex;justify-content:space-between}
@media print{.toolbar{display:none}body{margin:0;max-width:none;padding:0}thead{display:table-header-group}tfoot{display:table-footer-group}}
`;

function openPrintWindow(title: string, bodyHtml: string, extraCss = ''): void {
  const win = window.open('', '_blank', 'width=900,height=960');
  if (!win) {
    alert('Não foi possível abrir a janela de impressão. Libere pop-ups para este site.');
    return;
  }
  win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/>
<title>${esc(title)}</title>
<style>${BASE_CSS}${extraCss}</style></head><body>
<div class="toolbar"><button class="btn" onclick="window.close()">Fechar</button><button class="btn p" onclick="window.print()">Imprimir / Salvar PDF (A4)</button></div>
${bodyHtml}
</body></html>`);
  win.document.close();
}

function headerHtml(tag: string, titulo: string, subtitulo?: string): string {
  return `<header><div class="brand"><img src="${esc(logoUrl())}" alt="" onerror="this.style.display='none'"/><div><div class="tag">${esc(tag)}</div><h1>${esc(titulo)}</h1>${subtitulo ? `<div class="muted">${esc(subtitulo)}</div>` : ''}</div></div>
<div class="muted" style="text-align:right">Gabinete da Senadora<br/>Luizianne Lins<br/>${esc(hojeBR())}</div></header>`;
}

/** Pauta executiva para audiência com Secretaria Estadual / Casa Civil: o que entrou e o que falta. */
export function openPautaSecretariaPdf(orgao: string, rows: PautaSecretariaRow[]): void {
  const linhas = [...rows].sort((a, b) => num(b.diasNoEstado) - num(a.diasNoEstado));
  const totalEntrou = linhas.reduce((s, r) => s + num(r.valorEntrou), 0);
  const totalPendente = linhas.reduce((s, r) => s + num(r.saldoPendente), 0);
  const dias = linhas.map((r) => r.diasNoEstado).filter((d): d is number => d != null && Number.isFinite(Number(d)));
  const mediaDias = dias.length ? Math.round(dias.reduce((s, d) => s + Number(d), 0) / dias.length) : null;
  const maxDias = dias.length ? Math.max(...dias.map(Number)) : null;
  const paradas30 = dias.filter((d) => d > 30).length;

  const diasCell = (d: number | null) => {
    if (d == null || !Number.isFinite(Number(d))) return '<span class="muted">—</span>';
    const cls = d > 60 ? 'crit' : d > 30 ? 'warn' : '';
    return `<span class="${cls}">${esc(Number(d).toLocaleString('pt-BR'))}</span>`;
  };

  const body = linhas.length
    ? `<table>
<thead><tr><th>Emenda</th><th>OB</th><th>Data OB</th><th>Destinatário</th><th class="r">Valor entrou</th><th class="r">Saldo pendente</th><th class="c">Dias no Estado</th></tr></thead>
<tbody>${linhas
        .map(
          (r) => `<tr>
<td class="mono">${esc(r.codigoEmenda)}</td>
<td class="mono">${r.numeroOb ? esc(r.numeroOb) : '<span class="muted">—</span>'}</td>
<td class="c">${esc(formatDateBR(r.dataOb))}</td>
<td>${esc(r.destinatario)}</td>
<td class="r">${esc(formatBRL(num(r.valorEntrou)))}</td>
<td class="r${num(r.saldoPendente) > 0 ? ' warn' : ''}">${esc(formatBRL(num(r.saldoPendente)))}</td>
<td class="c">${diasCell(r.diasNoEstado)}</td>
</tr>`,
        )
        .join('')}</tbody>
<tfoot><tr><td colspan="4">Total · ${esc(linhas.length.toLocaleString('pt-BR'))} ${linhas.length === 1 ? 'emenda' : 'emendas'}</td><td class="r">${esc(formatBRL(totalEntrou))}</td><td class="r">${esc(formatBRL(totalPendente))}</td><td class="c">${mediaDias != null ? `média ${esc(mediaDias.toLocaleString('pt-BR'))}` : '—'}</td></tr></tfoot>
</table>`
    : '<div class="empty">Nenhuma emenda com recurso pendente neste órgão.</div>';

  const html = `${headerHtml('Pauta de audiência', orgao || 'Secretaria Estadual', 'Recursos federais já transferidos ao Estado e saldo a executar')}
<div class="kpis">
<div class="kpi"><b>${esc(formatBRL(totalEntrou))}</b><span>Valor que entrou no Estado</span></div>
<div class="kpi"><b>${esc(formatBRL(totalPendente))}</b><span>Saldo pendente de execução</span></div>
<div class="kpi"><b>${maxDias != null ? esc(maxDias.toLocaleString('pt-BR')) : '—'}</b><span>Maior tempo parado (dias)${paradas30 ? ` · ${esc(paradas30)} acima de 30 dias` : ''}</span></div>
</div>
${body}
<footer><span>Gabinete da Senadora Luizianne Lins · Pauta para audiência</span><span>Gerado em ${esc(hojeBR())}</span></footer>`;

  openPrintWindow(`Pauta — ${orgao || 'Secretaria Estadual'}`, html);
}

/** Extrato institucional timbrado: versão limpa (sem notas internas, entraves ou observações reservadas). */
export function openExtratoInstitucionalPdf(extrato: ExtratoInstitucional): void {
  const linhas = [...(extrato.linhas ?? [])].sort(
    (a, b) => num(b.ano) - num(a.ano) || String(a.codigo).localeCompare(String(b.codigo)),
  );
  const totalIndicado = linhas.reduce((s, l) => s + num(l.valorIndicado), 0);
  const totalPago = linhas.reduce((s, l) => s + num(l.valorPago), 0);
  const pct = totalIndicado > 0 ? Math.round((totalPago / totalIndicado) * 100) : null;

  const body = linhas.length
    ? `<table>
<thead><tr><th>Emenda</th><th class="c">Ano</th><th>Objeto</th><th class="r">Indicado</th><th class="r">Pago</th><th>Entregas</th></tr></thead>
<tbody>${linhas
        .map(
          (l) => `<tr>
<td class="mono">${esc(l.codigo)}</td>
<td class="c">${l.ano != null ? esc(l.ano) : '—'}</td>
<td>${l.objeto ? esc(l.objeto) : '<span class="muted">—</span>'}</td>
<td class="r">${esc(formatBRL(num(l.valorIndicado)))}</td>
<td class="r">${esc(formatBRL(num(l.valorPago)))}</td>
<td>${l.entregas ? esc(l.entregas) : '<span class="muted">—</span>'}</td>
</tr>`,
        )
        .join('')}</tbody>
<tfoot><tr><td colspan="3">Total · ${esc(linhas.length.toLocaleString('pt-BR'))} ${linhas.length === 1 ? 'emenda' : 'emendas'}</td><td class="r">${esc(formatBRL(totalIndicado))}</td><td class="r">${esc(formatBRL(totalPago))}</td><td></td></tr></tfoot>
</table>`
    : '<div class="empty">Nenhuma emenda para exibir.</div>';

  const html = `${headerHtml('Extrato institucional', extrato.titulo, extrato.subtitulo)}
<div class="kpis">
<div class="kpi"><b>${esc(formatBRL(totalIndicado))}</b><span>Total indicado pela Senadora</span></div>
<div class="kpi"><b>${esc(formatBRL(totalPago))}</b><span>Total pago${pct != null ? ` · ${esc(pct)}% do indicado` : ''}</span></div>
<div class="kpi"><b>${esc(linhas.length.toLocaleString('pt-BR'))}</b><span>Emendas</span></div>
</div>
${body}
<footer><span>Gabinete da Senadora Luizianne Lins · Dados de fontes públicas oficiais</span><span>${esc(hojeBR())}</span></footer>`;

  openPrintWindow(extrato.titulo || 'Extrato institucional', html);
}
