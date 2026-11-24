import { ReferenceData, VentaFormData, VentaRecord, SheetsConfig, ModeloPlanItem, UsadoPricingConfig, ModalidadCuotaHistorica } from '../types';
import { INITIAL_REFERENCE_DATA } from '../data/initialReferenceData';

const STORAGE_KEYS = {
  CONFIG: 'pdv_sheets_config_v1',
  REFERENCE: 'pdv_reference_data_v1',
  SALES_HISTORY: 'pdv_sales_history_v1',
};

// URL publicada para que una instalación nueva quede conectada sin configuración manual.
// Puede reemplazarse por VITE_GOOGLE_APPS_SCRIPT_URL al compilar la app.
export const DEFAULT_WEB_APP_URL =
  import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbzKh9PhBkGd4u4Xpdg2iuezywSun6Kk6E5E0KarsMBhsRewxstt53qCpjx04QHZy6Px/exec';

export const DEFAULT_CONFIG: SheetsConfig = {
  webAppUrl: DEFAULT_WEB_APP_URL,
  sheetNameDestino: 'ID Ventas',
};

export const DEFAULT_USADO_PRICING: UsadoPricingConfig = {
  anioCorte: 2016,
  descuentoHastaCorte: 0.3,
  descuentoDesdeCorte: 0.25,
};

export function getStoredConfig(): SheetsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SheetsConfig>;
      return {
        ...DEFAULT_CONFIG,
        webAppUrl: parsed.webAppUrl || DEFAULT_CONFIG.webAppUrl,
        sheetNameDestino: parsed.sheetNameDestino || DEFAULT_CONFIG.sheetNameDestino,
      };
    }
  } catch (e) {
    console.error('Error leyendo config local:', e);
  }
  return DEFAULT_CONFIG;
}

export function saveStoredConfig(config: SheetsConfig): void {
  try {
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify({
      ...config,
      sheetNameDestino: DEFAULT_CONFIG.sheetNameDestino,
    }));
  } catch (e) {
    console.error('Error guardando config:', e);
  }
}

export async function managerRequest<T extends Record<string, unknown>>(
  url: string,
  payload: Record<string, unknown>
): Promise<{ success: boolean; data?: T; error?: string }> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    const raw = await response.text();
    let json: { status?: string; data?: T; message?: string };
    try {
      json = JSON.parse(raw) as { status?: string; data?: T; message?: string };
    } catch {
      return { success: false, error: 'Google Apps Script devolvió una respuesta no válida. Actualizá la página e intentá nuevamente.' };
    }
    return json.status === 'success'
      ? { success: true, data: json.data }
      : { success: false, error: json.message || 'No se pudo completar la operación.' };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function getStoredReferenceData(): ReferenceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.REFERENCE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.modelosYPrecios && parsed.equiposDeVenta) {
        // La cuota de fábrica sólo puede proceder de su propio campo del catálogo.
        parsed.modelosYPrecios = parsed.modelosYPrecios.map((item: ModeloPlanItem) => {
          if (item.ctaFabrica === undefined || item.ctaFabrica === null || item.ctaFabrica <= 0) {
            return {
              ...item,
              ctaFabrica: Number(item.cuota1) > 0 ? Number(item.cuota1) : 0,
            };
          }
          return item;
        });
        return parsed;
      }
    }
  } catch (e) {
    console.error('Error leyendo datos de referencia locales:', e);
  }
  return INITIAL_REFERENCE_DATA;
}

export function saveStoredReferenceData(data: ReferenceData): void {
  try {
    localStorage.setItem(STORAGE_KEYS.REFERENCE, JSON.stringify(data));
  } catch (e) {
    console.error('Error guardando datos de referencia:', e);
  }
}

export function getSalesHistory(): VentaRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SALES_HISTORY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Error leyendo historial:', e);
  }
  return [];
}

export function saveSalesHistory(sales: VentaRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SALES_HISTORY, JSON.stringify(sales));
  } catch (e) {
    console.error('Error guardando historial:', e);
  }
}

function subscriptionKey(value: string): string {
  return String(value || '').trim().toLocaleLowerCase();
}

function numberValue(value: unknown): number | '' {
  if (value === '' || value === null || value === undefined) return '';
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : '';
}

function mapRemoteSale(raw: Record<string, unknown>): VentaRecord | null {
  const numSuscripcion = String(raw.numSuscripcion || '').trim();
  const idVenta = String(raw.idVenta || '').trim();
  if (!numSuscripcion && !idVenta) return null;
  return {
    idVenta, fecha: String(raw.fecha || ''), cliente: String(raw.cliente || ''), numSuscripcion,
    marca: String(raw.marca || '') as VentaRecord['marca'], vehiculo: String(raw.vehiculo || ''), modelo: String(raw.modelo || ''),
    tipoPlan: String(raw.tipoPlan || ''),
    // No se normalizan registros existentes: "Normal", "Ultra" y vacío siguen visibles.
    modalidadCuota: String(raw.modalidadCuota || '') as ModalidadCuotaHistorica,
    senaOCompleta: (String(raw.senaOCompleta || 'Completa') as VentaRecord['senaOCompleta']),
    autorizoDescuento: String(raw.autorizoDescuento || ''), valorCuota1: numberValue(raw.valorCuota1),
    valorAuto: numberValue(raw.valorAuto), debitoAutomatico: String(raw.debitoAutomatico || '') === 'Sí' ? 'Sí' : String(raw.debitoAutomatico || '') === 'No' ? 'No' : undefined,
    ctaFabrica: numberValue(raw.ctaFabrica), sobrepauta: numberValue(raw.sobrepauta),
    montoCobrado: numberValue(raw.montoCobrado), entregaUsado: String(raw.entregaUsado || 'No') === 'Sí' ? 'Sí' : 'No',
    modeloUsado: String(raw.modeloUsado || ''), anoUsado: numberValue(raw.anoUsado),
    valorInfoauto: numberValue(raw.valorInfoauto), cotizacionSugerida: numberValue(raw.cotizacionSugerida),
    valorToma: numberValue(raw.valorToma), equipoVenta: String(raw.equipoVenta || ''),
    vendedor: String(raw.vendedor || ''), origenDato: String(raw.origenDato || ''),
    timestamp: Number(raw.timestamp) || Date.now(), syncStatus: 'synced',
  };
}

export function mergeRemoteSales(remoteSales: Array<Record<string, unknown>>): VentaRecord[] {
  const localByKey = new Map(getSalesHistory().map((sale) => [sale.idVenta || subscriptionKey(sale.numSuscripcion), sale]));
  const merged = remoteSales.map(mapRemoteSale).filter((sale): sale is VentaRecord => sale !== null).map((remote) => {
    localByKey.delete(remote.idVenta || subscriptionKey(remote.numSuscripcion));
    return remote;
  });
  // Las cargas aún no confirmadas no se pierden aunque el dispositivo esté sin conexión.
  for (const local of localByKey.values()) if (local.syncStatus !== 'synced' || !local.numSuscripcion) merged.push(local);
  merged.sort((a, b) => b.timestamp - a.timestamp);
  saveSalesHistory(merged);
  return merged;
}

/**
 * Verifica si un N° de Suscripción ya existe en el historial local o en la base descargada
 */
export function checkSubscriptionExists(numSuscripcion: string): boolean {
  if (!numSuscripcion) return false;
  const cleanNum = numSuscripcion.trim().toLowerCase();
  
  // 1. Verificar en historial local
  const history = getSalesHistory();
  const existsInHistory = history.some(
    (h) => h.numSuscripcion.trim().toLowerCase() === cleanNum
  );
  if (existsInHistory) return true;

  // 2. Verificar en suscripciones sincronizadas de Sheets
  const refData = getStoredReferenceData();
  if (refData.suscripcionesExistentes && refData.suscripcionesExistentes.length > 0) {
    return refData.suscripcionesExistentes.some(
      (s) => String(s).trim().toLowerCase() === cleanNum
    );
  }

  return false;
}

/**
 * Consulta a la Google Apps Script Web App para sincronizar las 3 tablas de referencia
 * y la lista de suscripciones existentes (Primary Key)
 */
export async function fetchRemoteReferenceData(url: string): Promise<{ success: boolean; data?: ReferenceData; sales?: VentaRecord[]; error?: string }> {
  if (!url || !url.startsWith('http')) {
    return { success: false, error: 'URL no configurada o inválida' };
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const fetchUrl = url + (url.includes('?') ? '&' : '?') + 'action=getReference&t=' + Date.now();
    const res = await fetch(fetchUrl, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const json = await res.json();
    if (json.status === 'success' && json.data) {
      const rawModelos: ModeloPlanItem[] = json.data.modelosYPrecios || [];
      const enrichedModelos: ModeloPlanItem[] = rawModelos.map((item) => {
        const normal1 = Number(item.normal1);
        const normal3 = Number(item.normal3);
        const ultra = Number(item.ultra);
        const cuota1 = Number(item.cuota1 ?? item.ctaFabrica);
        return {
          ...item,
          normal1: Number.isFinite(normal1) && normal1 > 0 ? normal1 : undefined,
          normal3: Number.isFinite(normal3) && normal3 > 0 ? normal3 : undefined,
          ultra: Number.isFinite(ultra) && ultra > 0 ? ultra : undefined,
          cuota1: Number.isFinite(cuota1) && cuota1 > 0 ? cuota1 : undefined,
          ctaFabrica: Number.isFinite(cuota1) && cuota1 > 0 ? cuota1 : undefined,
          // No se usa como respaldo comercial; sólo conserva compatibilidad visual.
          valorCuota1: 0,
        };
      });

      const refData: ReferenceData = {
        modelosYPrecios: enrichedModelos,
        equiposDeVenta: json.data.equiposDeVenta || [],
        origenesDatos: json.data.origenesDatos || [],
        suscripcionesExistentes: json.data.suscripcionesExistentes || [],
        lastUpdated: new Date().toISOString(),
        isCustomUrl: true,
        usadoPricing: {
          anioCorte: Number(json.data.usadoPricing?.anioCorte) || DEFAULT_USADO_PRICING.anioCorte,
          descuentoHastaCorte: Number(json.data.usadoPricing?.descuentoHastaCorte) || DEFAULT_USADO_PRICING.descuentoHastaCorte,
          descuentoDesdeCorte: Number(json.data.usadoPricing?.descuentoDesdeCorte) || DEFAULT_USADO_PRICING.descuentoDesdeCorte,
        },
      };
      saveStoredReferenceData(refData);
      // Solo reemplazamos el historial local si el backend confirmó que incluyó ventas.
      // Así una versión anterior o una respuesta parcial nunca borra lo ya visible.
      const sales = Array.isArray(json.data.ventas)
        ? mergeRemoteSales(json.data.ventas)
        : getSalesHistory();
      return { success: true, data: refData, sales };
    } else {
      throw new Error(json.message || 'Estructura de respuesta no válida desde Google Sheets');
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}

/**
 * Verifica remotamente si una Primary Key (N° de Suscripción) ya existe en Google Sheets
 */
export async function verifySubscriptionInRemoteSheets(numSuscripcion: string): Promise<boolean> {
  if (!numSuscripcion) return false;
  const config = getStoredConfig();
  if (!config.webAppUrl) return false;

  try {
    const res = await fetchRemoteReferenceData(config.webAppUrl);
    if (res.success && res.data?.suscripcionesExistentes) {
      const cleanNum = numSuscripcion.trim().toLowerCase();
      const exists = res.data.suscripcionesExistentes.some(
        (s) => String(s).trim().toLowerCase() === cleanNum
      );
      if (exists) {
        // Asegurar que el registro local refleje 'synced'
        const history = getSalesHistory().map((item) =>
          !item.idVenta && item.numSuscripcion.trim().toLowerCase() === cleanNum
            ? { ...item, syncStatus: 'synced' as const, errorMessage: undefined }
            : item
        );
        saveSalesHistory(history);
        return true;
      }
    }
  } catch (e) {
    console.warn('Error verificando suscripción en Google Sheets:', e);
  }
  return false;
}

/**
 * Envía una venta a la hoja 'ID Ventas' en Google Sheets a través del Web App
 * Utiliza 'numSuscripcion' como PRIMARY KEY único e irrepetible
 */
export async function submitVentaRecord(
  formData: VentaFormData,
  isRetry: boolean = false
): Promise<{ success: boolean; numSuscripcion: string; syncedToRemote: boolean; message: string }> {
  const numSuscripcion = formData.numSuscripcion.trim();
  const config = getStoredConfig();

  // Validación de duplicados si no es reintento de sincronización del mismo ítem
  const sameSale = (item: VentaRecord) => formData.idVenta
    ? item.idVenta === formData.idVenta
    : item.numSuscripcion === numSuscripcion;
  const alreadyQueued = formData.idVenta && getSalesHistory().some(item => sameSale(item) && item.numSuscripcion === numSuscripcion);
  if (!isRetry && !alreadyQueued && checkSubscriptionExists(numSuscripcion)) {
    return {
      success: false,
      numSuscripcion,
      syncedToRemote: false,
      message: `El N° de Suscripción "${numSuscripcion}" ya fue registrado previamente en la base de datos (Clave Duplicada).`,
    };
  }

  const record: VentaRecord = {
    ...formData,
    numSuscripcion,
    timestamp: Date.now(),
    syncStatus: 'pending',
  };

  // Guardar primero localmente en el dispositivo
  const history = getSalesHistory();
  const existingIndex = history.findIndex(sameSale);
  if (existingIndex >= 0) {
    history[existingIndex] = { ...record, syncStatus: history[existingIndex].syncStatus };
  } else {
    history.unshift(record);
  }
  saveSalesHistory(history);

  // Si no hay URL configurada, se guarda localmente en modo Demo
  if (!config.webAppUrl) {
    // Agregar al listado de suscripciones conocidas localmente
    const refData = getStoredReferenceData();
    const updatedSubs = new Set(refData.suscripcionesExistentes || []);
    if (numSuscripcion) updatedSubs.add(numSuscripcion);
    refData.suscripcionesExistentes = Array.from(updatedSubs);
    saveStoredReferenceData(refData);

    return {
      success: false,
      numSuscripcion,
      syncedToRemote: false,
      message: `No se registró la venta #${numSuscripcion} en Google Sheets: la app no está conectada. Quedó pendiente sólo en este dispositivo.`,
    };
  }

  // Intentar sincronización remota con Google Sheets
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    const ctaFabricaNum = Number(record.cuota1 ?? record.ctaFabrica) || 0;

    const montoCobradoNum = typeof record.montoCobrado === 'number' ? record.montoCobrado : 0;
    const sobrepautaNum =
      typeof record.sobrepauta === 'number'
        ? record.sobrepauta
        : montoCobradoNum - ctaFabricaNum;

    const cotizacionSugeridaNum =
      record.entregaUsado === 'Sí' && record.valorInfoauto
        ? (typeof record.cotizacionSugerida === 'number' ? record.cotizacionSugerida : Math.round(Number(record.valorInfoauto) * 0.7))
        : '';

    const payload = {
      idVenta: record.idVenta,
      numSuscripcion: record.numSuscripcion,
      fecha: record.fecha,
      cliente: record.cliente,
      marca: record.marca,
      vehiculo: record.vehiculo,
      modelo: record.modelo,
      tipoPlan: record.tipoPlan,
      modalidadCuota: record.modalidadCuota,
      senaOCompleta: record.senaOCompleta,
      autorizoDescuento: record.senaOCompleta === 'Descuento Aprobado' ? (record.autorizoDescuento || '') : '',
      valorCuota1: Number(record.valorCuota1) || 0,
      cuota1: Number(record.cuota1 ?? record.ctaFabrica) || 0,
      valorAuto: Number(record.valorAuto) || 0,
      ctaFabrica: ctaFabricaNum,
      cta_fabrica: ctaFabricaNum,
      cuotaFabrica: ctaFabricaNum,
      sobrepauta: sobrepautaNum,
      sobrePauta: sobrepautaNum,
      montoCobrado: montoCobradoNum,
      entregaUsado: record.entregaUsado,
      modeloUsado: record.entregaUsado === 'Sí' ? record.modeloUsado : '',
      anoUsado: record.entregaUsado === 'Sí' ? record.anoUsado : '',
      valorInfoauto: record.entregaUsado === 'Sí' ? (Number(record.valorInfoauto) || '') : '',
      cotizacionSugerida: cotizacionSugeridaNum,
      debitoAutomatico: record.debitoAutomatico,
      valorToma: record.entregaUsado === 'Sí' ? (Number(record.valorToma) || '') : '',
      equipoVenta: record.equipoVenta,
      vendedor: record.vendedor,
      origenDato: record.origenDato,
    };

    const res = await fetch(config.webAppUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const text = await res.text();
    let json: { status?: string; idVenta?: string; message?: string } = {};
    try {
      json = JSON.parse(text);
    } catch {
      // Un HTTP 200 no confirma una escritura: Apps Script puede responder errores con 200.
      json = {};
    }

    // Solo una confirmación explícita del backend permite marcar la venta como sincronizada.
    if (res.ok && json.status === 'success' && (!record.idVenta || record.idVenta === json.idVenta)) {
      record.syncStatus = 'synced';
      record.errorMessage = undefined;
      const updatedHistory = getSalesHistory().map((item) =>
        sameSale(item)
          ? { ...item, syncStatus: 'synced' as const, errorMessage: undefined }
          : item
      );
      saveSalesHistory(updatedHistory);

      // Agregar a suscripciones conocidas de referencia
      const refData = getStoredReferenceData();
      const updatedSubs = new Set(refData.suscripcionesExistentes || []);
      if (numSuscripcion) updatedSubs.add(numSuscripcion);
      refData.suscripcionesExistentes = Array.from(updatedSubs);
      saveStoredReferenceData(refData);

      return {
        success: true,
        numSuscripcion,
        syncedToRemote: true,
        message: `¡Venta #${numSuscripcion} registrada y guardada exitosamente en Google Sheets!`,
      };
    } else {
      // Ante una respuesta ambigua o de error, comprobar el origen antes de dejarla pendiente.
      const isActuallyInSheet = !record.idVenta && await verifySubscriptionInRemoteSheets(numSuscripcion);
      if (isActuallyInSheet) {
        return {
          success: true,
          numSuscripcion,
          syncedToRemote: true,
          message: `¡Venta #${numSuscripcion} confirmada y registrada en Google Sheets!`,
        };
      }

      record.syncStatus = 'pending';
      record.errorMessage = json.message;
      const updatedHistory = getSalesHistory().map((item) =>
        sameSale(item)
          ? { ...item, syncStatus: 'pending' as const, errorMessage: json.message }
          : item
      );
      saveSalesHistory(updatedHistory);

      return {
        success: false,
        numSuscripcion,
        syncedToRemote: false,
        message: `No se confirmó el registro de la venta #${numSuscripcion} en Google Sheets.${json.message ? ` Motivo: ${json.message}` : ' Quedó pendiente sólo en este dispositivo.'}`,
      };
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('Error en la llamada directa a Google Sheets, verificando estado remoto:', errorMsg);

    // Verificación de respaldo: comprobar si la Primary Key sí quedó asentada en Google Sheets
    const isActuallyInSheet = !record.idVenta && await verifySubscriptionInRemoteSheets(numSuscripcion);
    if (isActuallyInSheet) {
      return {
        success: true,
        numSuscripcion,
        syncedToRemote: true,
        message: `¡Venta #${numSuscripcion} confirmada y guardada exitosamente en Google Sheets!`,
      };
    }

    const updatedHistory = getSalesHistory().map((item) =>
      sameSale(item)
        ? { ...item, syncStatus: 'pending' as const, errorMessage: errorMsg }
        : item
    );
    saveSalesHistory(updatedHistory);

    return {
      success: false,
      numSuscripcion,
      syncedToRemote: false,
      message: `No se registró la venta #${numSuscripcion} en Google Sheets. Quedó pendiente sólo en este dispositivo.${errorMsg ? ` Motivo: ${errorMsg}` : ''}`,
    };
  }
}

/**
 * Reintenta sincronizar todas las ventas pendientes con Google Sheets
 * y verifica la existencia de Primary Keys remotas
 */
export async function syncPendingSales(): Promise<{ total: number; synced: number; remainingPending: number }> {
  const config = getStoredConfig();
  let history = getSalesHistory();
  let pending = history.filter((h) => h.syncStatus !== 'synced');

  if (pending.length === 0) {
    return { total: 0, synced: 0, remainingPending: 0 };
  }

  // 1. Si hay Web App URL, consultar la planilla remota para ver si alguna ya existe
  if (config.webAppUrl) {
    try {
      const refCheck = await fetchRemoteReferenceData(config.webAppUrl);
      if (refCheck.success && refCheck.data?.suscripcionesExistentes) {
        const remoteSubs = new Set(
          refCheck.data.suscripcionesExistentes.map((s) => String(s).trim().toLowerCase())
        );

        history = history.map((item) => {
          if (!item.idVenta && item.syncStatus !== 'synced' && remoteSubs.has(item.numSuscripcion.trim().toLowerCase())) {
            return { ...item, syncStatus: 'synced' as const, errorMessage: undefined };
          }
          return item;
        });
        saveSalesHistory(history);
      }
    } catch (e) {
      console.warn('Error consultando suscripciones previas en syncPendingSales:', e);
    }
  }

  // 2. Re-evaluar registros que siguen no sincronizados
  history = getSalesHistory();
  pending = history.filter((h) => h.syncStatus !== 'synced');

  let syncedCount = 0;
  for (const item of pending) {
    // Sólo las nuevas modalidades tienen contrato de reintento con el backend actualizado.
    // Las filas históricas no se reclasifican ni se reenvían con otro valor.
    if (item.modalidadCuota !== 'normal_1' && item.modalidadCuota !== 'normal_3' && item.modalidadCuota !== 'ultra') continue;
    const res = await submitVentaRecord(item as VentaFormData, true);
    if (res.syncedToRemote) {
      syncedCount++;
    }
  }

  // 3. Verificación final de respaldo
  if (config.webAppUrl) {
    try {
      const refFinal = await fetchRemoteReferenceData(config.webAppUrl);
      if (refFinal.success && refFinal.data?.suscripcionesExistentes) {
        const remoteSubs = new Set(
          refFinal.data.suscripcionesExistentes.map((s) => String(s).trim().toLowerCase())
        );
        history = getSalesHistory().map((item) => {
          if (!item.idVenta && item.syncStatus !== 'synced' && remoteSubs.has(item.numSuscripcion.trim().toLowerCase())) {
            return { ...item, syncStatus: 'synced' as const, errorMessage: undefined };
          }
          return item;
        });
        saveSalesHistory(history);
      }
    } catch (e) {
      console.warn('Error en verificación final de syncPendingSales:', e);
    }
  }

  const finalHistory = getSalesHistory();
  const remaining = finalHistory.filter((h) => h.syncStatus !== 'synced').length;

  return { total: pending.length, synced: syncedCount, remainingPending: remaining };
}
