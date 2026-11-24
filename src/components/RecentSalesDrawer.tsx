import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  History,
  CheckCircle,
  RefreshCw,
  Download,
  Car,
  Hash,
  Mail,
} from 'lucide-react';
import { VentaRecord } from '../types';
import { formatCurrency, formatDateLegible } from '../utils/formatters';

const excelEscape = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const crc32 = (data: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

// XLSX es un archivo ZIP de documentos XML. Este generador compacto evita que
// Excel interprete los acentos y los separadores según la configuración regional.
const createXlsx = (rows: unknown[][]) => {
  const encoder = new TextEncoder();
  const sheetRows = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, columnIndex) => {
    const ref = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
    return `<c r="${ref}" t="inlineStr"><is><t>${excelEscape(value)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const files: Array<[string, string]> = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ventas" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>${sheetRows}</sheetData><cols>${rows[0].map((_, index) => `<col min="${index + 1}" max="${index + 1}" width="18" customWidth="1"/>`).join('')}</cols></worksheet>`],
  ];
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBytes = encoder.encode(name); const contentBytes = encoder.encode(content); const crc = crc32(contentBytes);
    const header = new Uint8Array(30 + nameBytes.length); const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint32(14, crc, true); view.setUint32(18, contentBytes.length, true); view.setUint32(22, contentBytes.length, true); view.setUint16(26, nameBytes.length, true); header.set(nameBytes, 30);
    chunks.push(header, contentBytes);
    const entry = new Uint8Array(46 + nameBytes.length); const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true); entryView.setUint16(4, 20, true); entryView.setUint16(6, 20, true); entryView.setUint32(16, crc, true); entryView.setUint32(20, contentBytes.length, true); entryView.setUint32(24, contentBytes.length, true); entryView.setUint16(28, nameBytes.length, true); entryView.setUint32(42, offset, true); entry.set(nameBytes, 46);
    directory.push(entry); offset += header.length + contentBytes.length;
  }
  const directorySize = directory.reduce((total, entry) => total + entry.length, 0);
  const end = new Uint8Array(22); const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true); endView.setUint16(8, files.length, true); endView.setUint16(10, files.length, true); endView.setUint32(12, directorySize, true); endView.setUint32(16, offset, true);
  const blobParts: BlobPart[] = [...chunks, ...directory, end].map((chunk) =>
    chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer
  );
  return new Blob(blobParts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

interface RecentSalesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  sales: VentaRecord[];
  allSales: VentaRecord[];
  onSyncPending: () => void;
  isSyncing: boolean;
}

export const RecentSalesDrawer: React.FC<RecentSalesDrawerProps> = ({
  isOpen,
  onClose,
  sales,
  allSales,
  onSyncPending,
  isSyncing,
}) => {
  const [reportPeriod, setReportPeriod] = useState<'day' | 'month'>('day');
  const [reportEmail, setReportEmail] = useState('');
  // Cerrar con Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const reportSales = useMemo(() => {
    if (reportPeriod === 'day') return sales;
    const monthPrefix = new Date().toISOString().slice(0, 7);
    return allSales.filter((sale) => sale.fecha.startsWith(monthPrefix));
  }, [allSales, reportPeriod, sales]);

  // Los hooks deben ejecutarse siempre en el mismo orden. Si se retorna antes
  // del useMemo, React falla al abrir el historial por segunda vez.
  if (!isOpen) return null;

  const pendingSales = sales.filter((s) => s.syncStatus !== 'synced');

  const buildReportRows = (records: VentaRecord[]) => {
    const headers = [
      'N° Suscripción (PK)',
      'Fecha',
      'Cliente',
      'Marca',
      'Modelo',
      'Tipo de Plan',
      'Modalidad de cuota',
      'Seña o Completa',
      'Autorizó Descuento',
      'Valor Cuota #1',
      'Cta. Fábrica',
      'Monto Cobrado',
      'Sobrepauta',
      'Valor del auto',
      'Entrega Usado',
      'Modelo Usado',
      'Año Usado',
      'Valor Infoauto',
      'Cotización Sugerida',
      'Valor Toma',
      'Débito automático',
      'Equipo de Venta',
      'Vendedor',
      'Origen',
      'Estado Sync',
    ];

    const rows = records.map((s) => [
      s.numSuscripcion,
      s.fecha,
      s.cliente,
      s.marca,
      s.modelo,
      s.tipoPlan,
      s.modalidadCuota,
      s.senaOCompleta,
      s.autorizoDescuento || '',
      s.valorCuota1 || 0,
      s.ctaFabrica !== undefined ? s.ctaFabrica : (s.valorCuota1 || 0),
      s.montoCobrado || 0,
      s.sobrepauta !== undefined ? s.sobrepauta : (s.montoCobrado || 0) - (s.ctaFabrica || s.valorCuota1 || 0),
      s.valorAuto || '',
      s.entregaUsado,
      s.modeloUsado || '',
      s.anoUsado || '',
      s.valorInfoauto || '',
      s.cotizacionSugerida || (s.valorInfoauto ? Math.round(Number(s.valorInfoauto) * 0.7) : ''),
      s.valorToma || '',
      s.debitoAutomatico || '',
      s.equipoVenta,
      s.vendedor,
      s.origenDato,
      s.syncStatus,
    ]);

    return [headers, ...rows];
  };

  const buildCSV = (records: VentaRecord[]) => buildReportRows(records)
    .map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';'))
    .join('\n');

  const downloadFile = (blob: Blob, fileName: string) => {
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href; link.download = fileName;
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    URL.revokeObjectURL(href);
  };

  const exportToCSV = () => {
    if (reportSales.length === 0) return;
    downloadFile(new Blob(['\uFEFF' + buildCSV(reportSales)], { type: 'text/csv;charset=utf-8' }), `parte_diario_ventas_${reportPeriod === 'day' ? new Date().toISOString().slice(0, 10) : new Date().toISOString().slice(0, 7)}.csv`);
  };

  const exportToExcel = () => {
    if (reportSales.length === 0) return;
    const period = reportPeriod === 'day' ? new Date().toISOString().slice(0, 10) : new Date().toISOString().slice(0, 7);
    downloadFile(createXlsx(buildReportRows(reportSales)), `parte_diario_ventas_${period}.xlsx`);
  };

  const openEmail = () => {
    const periodLabel = reportPeriod === 'day' ? 'del día' : 'del mes';
    const subject = `Parte diario de ventas ${periodLabel}`;
    const body = `Adjunto el reporte de ventas ${periodLabel}.\n\nOperaciones: ${reportSales.length}\n\nEl archivo Excel se descarga desde la app para adjuntarlo a este correo.`;
    window.location.href = `mailto:${encodeURIComponent(reportEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-md bg-slate-900 border-l border-slate-800 p-5 shadow-2xl flex flex-col text-slate-100 animate-in slide-from-right duration-300"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <History className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                Ventas de Hoy ({sales.length})
              </h2>
              <p className="text-xs text-slate-400">
                Operaciones del día actual, compartidas desde Google Sheets
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action Bar */}
        <div className="mt-3 flex items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          {pendingSales.length > 0 ? (
            <button
              type="button"
              onClick={onSyncPending}
              disabled={isSyncing}
              id="btn-sincronizar-ventas"
              className="flex items-center gap-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/30 transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span>Sincronizar {pendingSales.length} Pendiente(s)</span>
            </button>
          ) : (
            <div
              id="badge-estado-sincronizado"
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-semibold text-emerald-400"
            >
              <CheckCircle className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Todo sincronizado</span>
            </div>
          )}

        </div>

        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-200">Enviar reporte</span><span className="text-[10px] text-slate-500">{reportSales.length} venta(s)</span></div>
          <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setReportPeriod('day')} className={`rounded-lg px-2 py-1.5 text-xs font-semibold ${reportPeriod === 'day' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>Día</button><button type="button" onClick={() => setReportPeriod('month')} className={`rounded-lg px-2 py-1.5 text-xs font-semibold ${reportPeriod === 'month' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}>Mes</button></div>
          <input value={reportEmail} onChange={(event) => setReportEmail(event.target.value)} type="email" placeholder="Destinatario (opcional)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs" />
          <button type="button" disabled={!reportSales.length} onClick={exportToExcel} id="btn-exportar-excel" className="flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-2 text-xs font-semibold text-white disabled:opacity-40"><Download className="h-3.5 w-3.5" />Descargar Excel (.xlsx)</button>
          <div className="grid grid-cols-2 gap-2"><button type="button" disabled={!reportSales.length} onClick={exportToCSV} id="btn-exportar-csv" className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-200 disabled:opacity-40"><Download className="h-3.5 w-3.5" />CSV alternativo</button><button type="button" disabled={!reportSales.length} onClick={openEmail} className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-200 disabled:opacity-40"><Mail className="h-3.5 w-3.5" />Abrir correo</button></div>
          <p className="text-[10px] leading-relaxed text-slate-500">Recomendado: descargá el Excel y adjuntalo al correo que se abre preparado.</p>
        </div>

        {/* List of Sales */}
        <div className="mt-3 flex-1 overflow-y-auto space-y-3 pr-1">
          {sales.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center text-slate-500">
              <Car className="h-10 w-10 mb-2 opacity-30" />
              <p className="text-xs">No hay ventas registradas aún.</p>
              <p className="text-[11px] text-slate-600 mt-1">
                Completa el formulario para registrar la primera venta.
              </p>
            </div>
          ) : (
            sales.map((sale) => (
              <div
                key={sale.idVenta || sale.numSuscripcion}
                className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs space-y-2 hover:border-slate-700 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-emerald-400 flex items-center gap-1">
                    <Hash className="h-3.5 w-3.5" />
                    {sale.numSuscripcion || 'Suscripción pendiente'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      sale.syncStatus === 'synced'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {sale.syncStatus === 'synced' ? 'Sincronizado' : 'Pendiente'}
                  </span>
                </div>

                {!sale.numSuscripcion && sale.idVenta && <p className="select-all text-slate-400">ID de venta · {sale.idVenta}</p>}
                <div className="font-semibold text-white text-sm">
                  {sale.cliente}
                </div>

                <div className="text-slate-300">
                  <span className="text-emerald-300 font-medium">
                    {sale.marca} {sale.modelo}
                  </span>{' '}
                  &bull; {sale.tipoPlan} ({sale.modalidadCuota || 'Sin modalidad'} · {sale.senaOCompleta}
                  {sale.autorizoDescuento ? ` - Aut: ${sale.autorizoDescuento}` : ''})
                </div>

                <div className="pt-1 border-t border-slate-800/80 space-y-1 text-[11px] text-slate-400">
                  <div className="flex items-center justify-between">
                    <span>
                      Cuota 1: <strong className="text-slate-200">{formatCurrency(sale.valorCuota1)}</strong>
                    </span>
                    <span className="font-mono font-bold text-emerald-400 text-xs">
                      Cobrado: {formatCurrency(sale.montoCobrado)}
                    </span>
                  </div>
                </div>

                {sale.entregaUsado === 'Sí' && (
                  <div className="text-[10px] text-amber-300/90 bg-amber-500/10 px-2 py-1.5 rounded space-y-0.5">
                    <div>
                      Usado: <strong>{sale.modeloUsado}</strong> ({sale.anoUsado}) &bull; Toma: <strong>{formatCurrency(sale.valorToma)}</strong>
                    </div>
                    <div className="text-[9px] text-amber-400/70">
                      Infoauto: {formatCurrency(sale.valorInfoauto || 0)} &bull; Cotiz. Sugerida: {formatCurrency(sale.cotizacionSugerida || Math.round(Number(sale.valorInfoauto || 0) * 0.7))}
                    </div>
                  </div>
                )}

                <div className="text-[10px] text-slate-400 flex items-center justify-between">
                  <span>Vendedor: {sale.vendedor} ({sale.equipoVenta})</span>
                  <span>{formatDateLegible(sale.fecha)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="mt-3 border-t border-slate-800 pt-3">
          <button
            onClick={onClose}
            className="w-full rounded-xl bg-slate-800 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 transition"
          >
            Cerrar Historial
          </button>
        </div>
      </div>
    </div>
  );
};
