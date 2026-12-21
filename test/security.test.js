import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, stat, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'csv-parse/sync';
import { apiRequest, targetUrl } from '../api-request.js';
import { safeCsv } from '../files.js';
import { run } from '../run.js';

test('rejects credentials, malformed addresses and non-web protocols', () => {
  for (const url of ['file:///tmp/x', 'https://user:pass@example.org', 'bad', 'https://a/\n', undefined]) {
    assert.throws(() => targetUrl(url));
  }
});

test('one target parameter, separate key, fixed destination and no redirects', async t => {
  process.env.PSI_API_KEY = 'test-secret';
  const url = 'https://example.org/?q=a&strategy=desktop#part';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  assert.deepEqual(await apiRequest(url), { ok: true });
  const [request, options] = fetch.mock.calls[0].arguments;
  assert.equal(request.origin, 'https://pagespeedonline.googleapis.com');
  assert.deepEqual([...request.searchParams], [['url', url], ['strategy', 'mobile']]);
  assert.equal(options.headers['x-goog-api-key'], 'test-secret');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
  delete process.env.PSI_API_KEY;
  await apiRequest(url);
  assert.deepEqual(fetch.mock.calls[1].arguments[1].headers, {});
});

test('does not echo upstream errors or transport details', async t => {
  const url = 'https://example.org/';
  t.mock.method(globalThis, 'fetch', async () => new Response('private', { status: 429 }));
  await assert.rejects(apiRequest(url), { message: 'PageSpeed HTTP 429' });
  fetch.mock.mockImplementation(async () => { throw new Error('private'); });
  await assert.rejects(apiRequest(url), { message: 'PageSpeed connection failed or timed out' });
  fetch.mock.mockImplementation(async () => new Response('private'));
  await assert.rejects(apiRequest(url), { message: 'Invalid PageSpeed response' });
});

test('spreadsheet protection handles whitespace, quotes and Unicode without changing numbers', () => {
  const inputs = ['=1', '+2', '-3', '@a', '\ttext', '\rtext', '\ntext', '  =1', '＝1', '＝","'];
  const rows = parse(safeCsv([...inputs, -1, 0, 'a,"b"'].map(value => ({ value }))), { columns: true });
  assert.deepEqual(rows.map(row => row.value), [...inputs.map(v => "'" + v), '-1', '0', 'a,"b"']);
});

async function setup(t, urls) {
  const dir = await mkdtemp(join(tmpdir(), 'psi-test-'));
  const cwd = process.cwd();
  const exitCode = process.exitCode;
  const env = { ...process.env };
  t.after(async () => {
    process.chdir(cwd);
    process.exitCode = exitCode;
    process.env = env;
    await rm(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  delete process.env.PSI_INPUT;
  delete process.env.PSI_FULL_JSON;
  process.env.PSI_API_KEY = 'test-secret';
  await writeFile('urls.csv', 'url\n' + urls.join('\n'));
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    loadingExperience: { id: 'https://example.org', metrics: {} },
    lighthouseResult: { finalUrl: 'https://example.org', audits: {
      'cumulative-layout-shift': { numericValue: 0 },
      metrics: { details: { items: [{ firstContentfulPaint: 123 }] } },
    } },
  }));
}

for (const script of ['basic', 'index']) {
  test(script + ' exports safely and identifies errors by row', async t => {
    await setup(t, [...Array(10).fill('https://example.org/?token=private'), 'https://private@a.org']);
    t.mock.method(console, 'log', () => {});
    await import('../' + script + '.js');
    assert.equal(process.exitCode, 1);
    assert.equal(fetch.mock.callCount(), 10);
    assert.doesNotMatch(JSON.stringify(console.log.mock.calls.map(c => c.arguments)), /private|test-secret/);
    const files = await readdir('results');
    assert.ok(!files.some(name => name.startsWith('resp-')));
    for (const name of files) assert.doesNotMatch(await readFile('results/' + name, 'utf8'), /private|test-secret/);
    const lab = script === 'basic' ? 'client-lab' : 'results-test';
    assert.equal(parse(await readFile('results/' + lab + '.csv'), { columns: true }).length, 10);
    assert.match(await readFile('results/errors.csv', 'utf8'), /11,1,Credentials in URL/);
  });
}

test('multiple batches and rounds preserve separate files and medians', async t => {
  await setup(t, ['https://a.org', 'https://b.org']);
  process.env.PSI_FULL_JSON = '1';
  await run({ chunkNum: 1, numTest: 2 });
  assert.equal((await readdir('results')).filter(name => name.endsWith('.json')).length, 4);
  const rows = parse(await readFile('results/results-median.csv'), { columns: true });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].labCLS, '0');
  assert.equal(rows[0].labFCP, '123');
});

function sample(finalUrl, fcp) {
  return Response.json({
    loadingExperience: { id: finalUrl, metrics: { FIRST_CONTENTFUL_PAINT_MS: { percentile: fcp } } },
    lighthouseResult: { finalUrl, audits: {
      metrics: { details: { items: [{ firstContentfulPaint: fcp }] } },
    } },
  });
}

test('existing public directory and report are replaced with private output', async t => {
  await setup(t, ['https://example.org']);
  await mkdir('results');
  await chmod('results', 0o755);
  await writeFile('results/results-test.csv', 'old');
  await chmod('results/results-test.csv', 0o644);
  await run({ chunkNum: 1 });
  assert.equal((await stat('results/results-test.csv')).mode & 0o777, 0o600);
  assert.equal((await stat('results')).mode & 0o777, 0o700);
});

test('failed and successful runs isolate previous output and keep unrelated files', async t => {
  await setup(t, ['https://example.org']);
  process.env.PSI_FULL_JSON = '1';
  await run({ chunkNum: 1, numTest: 2 });
  await writeFile('results/notes.txt', 'keep');
  fetch.mock.mockImplementation(async () => new Response('', { status: 429 }));
  await run({ chunkNum: 1 });
  const files = await readdir('results');
  assert.deepEqual(files.filter(name => /\.(csv|json)$/.test(name)), ['errors.csv']);
  const archive = files.find(name => name.startsWith('previous-'));
  assert.match(await readFile('results/' + archive + '/results-test.csv', 'utf8'), /example.org/);
  assert.equal(await readFile('results/notes.txt', 'utf8'), 'keep');
  fetch.mock.mockImplementation(async () => sample('https://new.example', 42));
  await run({ chunkNum: 1 });
  assert.ok(!(await readdir('results')).includes('errors.csv'));
  await writeFile('urls.csv', 'bad header');
  await run({ chunkNum: 1 });
  assert.ok(!(await readdir('results')).includes('results-test.csv'));
});

test('different final destinations have independent medians within one input row', async t => {
  await setup(t, ['https://example.org']);
  const responses = [sample('https://a.org', 100), sample('https://b.org', 900), sample('https://a.org', 300)];
  fetch.mock.mockImplementation(async () => responses.shift());
  await run({ chunkNum: 1, numTest: 3 });
  const rows = parse(await readFile('results/results-median.csv'), { columns: true });
  assert.deepEqual(rows.map(r => [r.testUrl, r.labFCP]), [['https://a.org', '200'], ['https://b.org', '900']]);
});

test('first available CrUX sample survives an initial failure without duplicates', async t => {
  await setup(t, ['https://example.org']);
  const responses = [new Response('', { status: 429 }), Response.json({
    loadingExperience: { metrics: {} }, lighthouseResult: { audits: {} },
  }), sample('https://a.org', 200), sample('https://a.org', 300)];
  fetch.mock.mockImplementation(async () => responses.shift());
  await run({ chunkNum: 1, numTest: 4 });
  const rows = parse(await readFile('results/results-field.csv'), { columns: true });
  assert.deepEqual(rows.map(row => row.fcp), ['200']);
  assert.match(await readFile('results/errors.csv', 'utf8'), /1,1,PageSpeed HTTP 429/);
});
