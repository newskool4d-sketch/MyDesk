'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
const root = path.resolve(process.argv[2]);
const executable = path.join(root, 'MyDesk.exe');
const binary = fs.readFileSync(executable);
assert.equal(binary.readUInt16LE(0), 0x5a4d);
const peOffset = binary.readUInt32LE(0x3c);
assert.equal(binary.readUInt32LE(peOffset), 0x4550);
assert.equal(binary.readUInt16LE(peOffset + 4), 0x8664);

const bridge = spawnSync(executable, ['--wireless-bridge'], {
    cwd: root,
    input: 'sample\nunknown-command\n',
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true
});
assert.ifError(bridge.error);
assert.equal(bridge.status, 0, bridge.stderr);
const [sample, denied] = bridge.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
assert(Number.isFinite(sample.stats?.ram));
assert(Array.isArray(sample.stats.running));
assert.deepEqual(denied, {ok: false});
console.log('Windows x64 executable and wireless bridge passed');
