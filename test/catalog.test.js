import { services } from '../catalog.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url));
const sites = JSON.parse(read('sites.json'));

test('cada sonda tiene una web conocida y un identificador único', () => {
  assert.equal(new Set(services.map(service => service.id)).size, services.length);
  for (const service of services) {
    assert.ok(Object.hasOwn(sites, service.siteId), service.id);
    assert.equal(new URL(service.url).protocol, 'https:', service.id);
    if (service.kind !== undefined) {
      // Browser checks name a script in checks/ instead of a content marker.
      assert.equal(service.kind, 'browser', service.id);
      assert.match(service.check, /^[a-z0-9-]+$/, service.id);
      assert.ok(read(`checks/${service.check}.js`).length, service.id);
      assert.equal(service.marker, undefined, service.id);
      assert.equal(service.markerType, undefined, service.id);
      continue;
    }
    assert.equal(service.check, undefined, service.id);
    assert.ok(service.marker.trim(), service.id);
    if (service.markerType !== undefined) {
      assert.equal(service.markerType, 'hex-prefix', service.id);
      assert.match(service.marker, /^[0-9a-f]{2}( [0-9a-f]{2})*$/i, service.id);
    }
  }
});

test('cada web tiene un servicio y cada icono configurado es un PNG local', () => {
  for (const [id, site] of Object.entries(sites)) {
    assert.ok(services.some(service => service.siteId === id), id);
    assert.equal(new URL(site.url).protocol, 'https:');
    if (site.logo === undefined) continue;
    assert.match(site.logo, /^\/assets\/logos\/[a-z0-9-]+\.png$/);
    assert.equal(read(site.logo.slice(1)).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
});
