// Unit tests for the checks on what deploy.mjs passes to the `sam` command line.
// No AWS or dev server needed:  node --test aws/tests/deploy.unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { deployInputError } from '../scripts/deploy-input.mjs';

const ok = { stack: 'quibble', region: 'eu-west-1', secret: 'ab12'.repeat(24), params: [] };

test('normal deploy inputs pass, with or without a region', () => {
  assert.equal(deployInputError(ok), null);
  assert.equal(deployInputError({ ...ok, region: undefined }), null);
  assert.equal(deployInputError({ ...ok, params: ['LateGraceMs=5000', 'AlarmEmail=me@example.com'] }), null);
  assert.equal(deployInputError({ ...ok, secret: `${'aB3+/'.repeat(8)}==` }), null); // base64
});

test('values a shell would interpret are refused', () => {
  for (const c of ['&', '|', '^', '%', '<', '>', '"', ' ', ';', '$', '\n']) {
    assert.match(deployInputError({ ...ok, secret: ok.secret + c }), /JWT secret/, JSON.stringify(c));
    assert.match(deployInputError({ ...ok, stack: `quibble${c}x` }), /QUIBBLE_STACK/, JSON.stringify(c));
    assert.match(deployInputError({ ...ok, region: `eu-west-1${c}` }), /AWS_REGION/, JSON.stringify(c));
    assert.match(deployInputError({ ...ok, params: [`LateGraceMs=1${c}`] }), /Unexpected argument/, JSON.stringify(c));
  }
});

test('a short secret is refused without printing it', () => {
  const message = deployInputError({ ...ok, secret: 'hunter2' });
  assert.match(message, /at least 32/);
  assert.ok(!message.includes('hunter2'));
});
