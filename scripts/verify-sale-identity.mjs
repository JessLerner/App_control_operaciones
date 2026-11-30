import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const nave = process.argv[2];
assert.ok(nave, 'Indicar el worktree de NAVE.Plan con el consumidor de ID Ventas.');
const consumer = pathToFileURL(resolve(nave, 'supabase/functions/sync-app-control-sales/export.ts'));
const { prepare, readExport, source } = await import(consumer.href);

let writes = 0;
const ctx = vm.createContext({
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({getProperty: key => key === 'NAVE_VENTAS_EXPORT_TOKEN' ? 'fixture' : null}) },
});
vm.runInContext(readFileSync('apps-script/Codigo.gs', 'utf8'), ctx);
const rows = [vm.runInContext('HEADERS.slice()', ctx)];
const sheet = {
  getLastRow: () => rows.length,
  getLastColumn: () => rows[0].length,
  getDataRange: () => ({ getValues: () => structuredClone(rows) }),
  getRange: (r, c, nr = 1, nc = 1) => ({
    getValues: () => rows.slice(r-1,r-1+nr).map(row => row.slice(c-1,c-1+nc)),
    setValue: value => { writes++; rows[r-1][c-1] = value; },
  }),
  appendRow: row => { writes++; rows.push(Array.from(row)); },
};
ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ({getSheetByName: name => name === 'ID Ventas' ? sheet : null}), flush() {} };
ctx.getUsadoPricing = () => ({anioCorte: 2016, descuentoHastaCorte: 0.3, descuentoDesdeCorte: 0.25});
ctx.managerSession = token => token === 'manager-fixture';
const post = body => ctx.doPost({postData:{contents: JSON.stringify(body)}});
const first = {idVenta: crypto.randomUUID(), fecha:'2026-11-23', cliente:'Prueba', marca:'Marca', vendedor:'Vendedor', equipoVenta:'Equipo', modalidadCuota:'normal_1', debitoAutomatico:'No'};
const second = {...first, idVenta:crypto.randomUUID(), numSuscripcion:'SX-2'};
assert.equal(post(first).idVenta, first.idVenta);
assert.equal(post(second).idVenta, second.idVenta);
assert.equal(post(first).idVenta, first.idVenta);
assert.equal(rows.length, 3);
assert.equal(post({...second,idVenta:crypto.randomUUID()}).status,'error');
assert.equal(post({...first,cliente:'Otro'}).status,'error');
rows.push(rows[2].map((cell,i) => rows[0][i] === 'ID Venta' ? '' : cell));
const before = writes;
const request = {action:'exportIdVentas',token:'fixture'};
assert.equal(post({...request,token:'wrong'}).status,'error');
const endpoint = 'https://script.google.com/macros/s/fixture/exec';
const redirect = 'https://script.googleusercontent.com/macros/echo';
const fetchExport = async (url, options) => {
  if (String(url) === endpoint) {
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), request);
    return new Response(null, { status: 302, headers: { location: redirect } });
  }
  assert.equal(String(url), redirect);
  assert.equal(options.body, undefined);
  assert.equal(options.headers, undefined);
  return Response.json(post(request));
};
const read = async () => {
  const { rows, legacy } = await readExport(endpoint, request.token, fetchExport);
  return prepare(rows, legacy);
};
const collision = await read();
assert.deepEqual(collision[1], { id: second.idVenta, code: 'ambiguous_subscription' });
rows[3][rows[0].indexOf('N° Suscripción')] = 'SX-HISTORICA';
const entries = await read();
assert.equal(entries.length, 3);
for (const [index, expected] of [first, second].entries()) {
  const { id, sale } = entries[index];
  assert.equal(id, expected.idVenta);
  assert.equal(sale.sourceKey, source + ':' + expected.idVenta);
  assert.equal(sale.subscriptionNumber, expected.numSuscripcion || null);
  assert.equal(sale.operationDate, first.fecha);
}
assert.deepEqual(entries[2], { code: 'historical_missing_id', sheetRow: 4 });
assert.equal(writes,before);
const assign = {action:'managerAssignSubscription',token:'manager-fixture',idVenta:first.idVenta,numSuscripcion:'SX-1'};
assert.equal(post({...assign,token:'invalid'}).status,'error');
assert.equal(post({...assign,numSuscripcion:'SX-2'}).status,'error');
assert.equal(post(assign).status,'success');
assert.equal(post(assign).status,'success');
assert.equal(post(first).numSuscripcion,'SX-1');
assert.equal(writes,before+1);
assert.equal(post(request).data.idVentas[0]['ID Venta'],first.idVenta);
assert.equal(rows.length,4);
const updated = await read();
assert.equal(updated[0].sale.sourceKey, entries[0].sale.sourceKey);
assert.equal(updated[0].sale.operationDate, entries[0].sale.operationDate);
assert.equal(updated[0].sale.subscriptionNumber, 'SX-1');
console.log('Apps Script versionado → POST privado → consumidor NAVE.Plan: identidad, colisión e históricos verificados.');

