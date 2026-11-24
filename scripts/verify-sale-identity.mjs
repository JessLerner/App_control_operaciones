import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';

const nave = process.argv[2];
assert.ok(nave, 'Indicar el checkout de NAVE.Plan con d9eb234.');
function importerSource(file) {
  return execFileSync('git', ['-C', nave, 'show', 'd9eb234:supabase/functions/sync-app-control-sales/' + file], { encoding: 'utf8' });
}
const utils = importerSource('sales-utils.ts').replace(/^export /gm, '');
const envelope = importerSource('index.ts').match(/function salesRows\([\s\S]*?\n}/)[0];
const importer = vm.createContext({});
vm.runInContext(stripTypeScriptTypes(utils + '\n' + envelope), importer);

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
const result = post(request);
const sales = importer.salesRows(result);
assert.equal(sales.length,3);
assert.deepEqual(Array.from(result.data.filasSinId),[4]);
for (const [index, expected] of [first,second].entries()) {
  const parsed = importer.parseSale(sales[index]).sale;
  assert.equal(parsed.sourceId,expected.idVenta);
  assert.equal(parsed.subscriptionNumber,expected.numSuscripcion || null);
  assert.equal(parsed.operationDate,first.fecha);
}
assert.equal(importer.parseSale(sales[2]).issue.code,'missing_external_sale_id');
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
console.log('Altas, reintentos, asignación, históricos, exportación sin escrituras y parser real d9eb234: OK');

