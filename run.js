import { randomUUID } from 'node:crypto';
import { apiRequest } from './api-request.js';
import { getUrls, prepareResults, safeCsv, save, today } from './files.js';
import { chunkArray } from './chunks.js';
import { median } from './median-math.js';

function fieldRow({ id, metrics }) {
  const cls = metrics.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
  return {
    'test url': id,
    fcp: metrics.FIRST_CONTENTFUL_PAINT_MS?.percentile,
    fid: metrics.FIRST_INPUT_DELAY_MS?.percentile,
    lcp: metrics.LARGEST_CONTENTFUL_PAINT_MS?.percentile,
    cls: Number.isFinite(cls) ? cls / 100 : null,
    date: today(),
  };
}

function labRow({ finalUrl, audits }) {
  const metrics = audits.metrics?.details?.items?.[0] ?? {};
  const bytes = audits['total-byte-weight']?.numericValue;
  return {
    testUrl: finalUrl,
    TTFB: audits['server-response-time']?.numericValue,
    labFCP: metrics.firstContentfulPaint,
    labLCP: metrics.largestContentfulPaint,
    labCLS: audits['cumulative-layout-shift']?.numericValue,
    TTI: metrics.interactive,
    speedIndex: metrics.speedIndex,
    TBT: metrics.totalBlockingTime,
    labMaxFID: metrics.maxPotentialFID,
    pageSize: Number.isFinite(bytes) ? Number((bytes / 1000000).toFixed(3)) : null,
    date: today(),
  };
}

function summarize(rows) {
  const summary = { ...rows[0] };
  for (const key of Object.keys(summary)) {
    if (key === 'date' || key === 'testUrl') continue;
    const values = rows.map(row => row[key]).filter(Number.isFinite);
    summary[key] = values.length ? median(values) : null;
  }
  return summary;
}

async function extract({ chunkNum, numTest = 1, device = 'mobile', basic = false }) {
  await prepareResults();
  if (![chunkNum, numTest].every(n => Number.isSafeInteger(n) && n > 0) ||
      !['mobile', 'desktop'].includes(device)) {
    console.error('Check chunkNum, numTest and device in index.js.');
    process.exitCode = 1;
    return;
  }
  const urls = await getUrls();
  const runId = randomUUID();
  const lab = [], field = [], origins = [], errors = [];
  const seenFieldRows = new Set();
  const seenOrigins = new Set();
  const groups = new Map();
  for (const [batch, chunk] of chunkArray(urls, chunkNum).entries()) {
    for (let round = 1; round <= numTest; round++) {
      console.log('Batch', batch + 1, 'round', round);
      const results = await Promise.allSettled(chunk.map(url => apiRequest(url, device)));
      for (const [index, result] of results.entries()) {
        const row = batch * chunkNum + index + 1;
        if (result.status === 'rejected') {
          errors.push({ row, round, reason: result.reason.message });
          continue;
        }
        const { loadingExperience: experience, lighthouseResult: report } = result.value ?? {};
        if (process.env.PSI_FULL_JSON === '1') {
          await save('resp-' + runId + '-' + row + '-' + round + '.json', JSON.stringify(result.value));
        }
        if (!seenFieldRows.has(row) && experience?.metrics &&
            Object.keys(experience.metrics).length > 0) {
          seenFieldRows.add(row);
          if (!experience.origin_fallback) field.push(fieldRow(experience));
          else if (basic || !seenOrigins.has(experience.id)) {
            seenOrigins.add(experience.id);
            origins.push(fieldRow(experience));
          }
        }
        if (!report?.audits || report.runtimeError) {
          errors.push({ row, round, reason: 'Missing Lighthouse report' });
          continue;
        }
        const entry = labRow(report);
        lab.push(entry);
        const group = JSON.stringify([row, entry.testUrl]);
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(entry);
      }
    }
  }

  const outputs = basic
    ? { 'client-lab': lab, 'client-field': field, 'client-origin-field': origins }
    : { 'results-test': lab, 'results-field': field, 'results-origin-field': origins };
  if (numTest > 1) outputs['results-median'] = Array.from(groups.values(), summarize);
  for (const [name, rows] of Object.entries(outputs)) {
    if (!rows.length) continue;
    await save(name + '.csv', safeCsv(rows));
    if (basic) await save(name + '.json', JSON.stringify(rows, null, 2));
  }
  if (errors.length) {
    await save('errors.csv', safeCsv(errors));
    process.exitCode = 1;
  }
  console.log(lab.length, 'lab results,', errors.length, 'errors');
}

export async function run(options) {
  try {
    await extract(options);
  } catch {
    // File and CSV parser errors can include private paths or input values.
    console.error('Cannot complete export. Check input CSV and results directory.');
    process.exitCode = 1;
  }
}
