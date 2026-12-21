import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

export async function getUrls() {
  const input = process.env.PSI_INPUT || 'urls.csv';
  const records = parse(await readFile(input), { bom: true, skip_empty_lines: true });
  const column = records.shift()?.indexOf('url');
  if (column == null || column < 0 || !records.length) throw new Error('Invalid input');
  return records.map(row => row[column]);
}

export function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function safeCsv(rows) {
  return stringify(rows, {
    header: true,
    cast: {
      string: value => /^[\t\r\n]|^[\s\p{Cf}]*[=+@＝＋－＠-]/u.test(value) ? "'" + value : value,
    },
  });
}

const reports = /^(?:results-(?:test|field|origin-field|median)\.csv|errors\.csv|client-(?:lab|field|origin-field)\.(?:csv|json)|resp-(?:[0-9a-f-]{36}-\d+-)?\d+\.json)$/;

export async function prepareResults() {
  await mkdir('results', { recursive: true, mode: 0o700 });
  if (!(await lstat('results')).isDirectory()) throw new Error('Invalid output directory');
  await chmod('results', 0o700);

  // Archive only generated files, including raw responses from older versions.
  const entries = await readdir('results', { withFileTypes: true });
  const previous = entries.filter(entry => entry.isFile() && reports.test(entry.name));
  if (!previous.length) return;
  const archive = await mkdtemp('results/previous-');
  for (const { name } of previous) {
    await rename('results/' + name, archive + '/' + name);
  }
}

export async function save(name, contents) {
  await writeFile('results/' + name, contents, { flag: 'wx', mode: 0o600 });
}
