import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicHost, privateAddress} from './public-host.mjs';

test('public names pass; local names, single labels and IP literals do not', () => {
  for (const h of ['en.wikipedia.org', 'sre.google', 'a-b.example.com', 'EXAMPLE.Com.']) assert.equal(publicHost(h), true, h);
  for (const h of ['localhost', 'printer', 'mac.local', 'db.internal', 'router.lan', 'x.localhost', '127.0.0.1', '192.168.1.1', '10.0.0.5', '169.254.169.254', '2130706433', '0x7f.0.0.1', '[::1]', '::1', '', 'a..b', '-a.com']) assert.equal(publicHost(h), false, h);
});

test('addresses off the public internet are private', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.10', '169.254.169.254', '100.64.0.1', '100.127.255.255', '0.0.0.0', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fe80::1%en0', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:192.168.1.1', '::ffff:7f00:1', '64:ff9b::10.0.0.1', 'not an address', '']) assert.equal(privateAddress(a), true, a);
  for (const a of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '100.128.0.1', '208.80.154.224', '2606:4700:4700::1111', '2a00:1450:4001::200e', '::ffff:8.8.8.8']) assert.equal(privateAddress(a), false, a);
});
