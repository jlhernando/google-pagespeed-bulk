import { readFile, mkdir, writeFile } from 'node:fs/promises';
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

export async function save(name, contents) {
  await mkdir('results', { recursive: true, mode: 0o700 });
  await writeFile('results/' + name, contents, { mode: 0o600 });
}
