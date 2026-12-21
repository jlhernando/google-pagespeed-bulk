# Google PageSpeed Insights API for Node.js

Run PageSpeed Insights on a CSV of public pages and export Lighthouse results,
per-input medians and available Chrome UX Report data.

## Install

Use Node.js 24 or newer. From a fresh checkout:

```sh
npm ci --ignore-scripts
```

## Run

Copy the tracked sample to a private file. Replace the sample URLs with your
own, keeping the header named `url`. Use one public HTTP(S) URL per row.
Google receives the full URL. Do not include signed links, tokens or personal
data. The scripts reject embedded usernames and passwords.

```sh
cp urls.csv urls.private.csv
```

For authenticated requests, set `PSI_API_KEY` through your environment or
secret manager. Restrict it to the PageSpeed Insights API in Google Cloud.
Both scripts send it in a header. Without a key, requests are anonymous
and may be quota limited. In Bash or Zsh, read the key without shell history:

```sh
read -rs PSI_API_KEY
export PSI_API_KEY
PSI_INPUT=urls.private.csv npm start
unset PSI_API_KEY
```

Without `PSI_INPUT`, both scripts read the tracked `urls.csv`.
Set positive integer values for `numTest` and `chunkNum` in `index.js`.
Choose `mobile` or `desktop` for `device`. Each round makes one request
per row. The sequential example, `node basic.js`, uses one mobile request
per row for both lab and field data.

## Results

Before reading the input, both scripts move previous reports and raw responses
into a private `results/previous-*` directory. Other files stay in place.
On POSIX systems the results directory uses mode 0700 and new files use 0600.
Keep separate working directories for concurrent runs. Review and remove
old archives when you no longer need them.

- `results/results-test.csv` contains lab measurements for successful tests.
  Times are in milliseconds, CLS is unitless and page size is in decimal MB.
  Missing metrics are blank.
- `results/results-median.csv` contains medians of available numeric values
  per input row and final URL when running multiple rounds.
- `results/results-field.csv` and `results/results-origin-field.csv` contain
  available page and origin data, respectively. Each input row uses the first
  round with nonempty CrUX metrics, even if an earlier request failed.
- `results/errors.csv` lists the input record number (first data row is 1),
  round and failure reason instead of logging private URLs. Failed requests
  set exit code 1. Successful rows are still exported.
- The sequential example writes client-lab, client-field and client-origin-field
  summaries in CSV and JSON when available.

Results can contain full URLs and site content. Keep them private.
Set `PSI_FULL_JSON=1` only if you need raw responses in `results/resp-*.json`.
CSV output prefixes potential spreadsheet formulas with an apostrophe.
Treat JSON as untrusted data when importing it elsewhere.

## Checks

```sh
npm run lint
npm test
npm audit
```

Tests use simulated responses and require no credentials. See [SECURITY.md](SECURITY.md).
