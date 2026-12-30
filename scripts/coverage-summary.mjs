#!/usr/bin/env node
/**
 * Prints the coverage numbers, how far they are from the 90% goal, and a
 * page-by-page view of the Angular pages.
 *
 * The *enforced* numbers live in `vitest.config.ts` (the ratchet floor plus the
 * 90% bar on `src/app/core/utils`); this script is the visible part: it writes a
 * table into the GitHub Actions job summary and raises a warning annotation on
 * every run that is still below the goal, so the distance to 90% is never a
 * number somebody has to go looking for. The page table keeps the page-level
 * gap visible as well, so an overall percentage cannot hide an untested screen.
 *
 * Usage: `npm run test:coverage && npm run coverage:summary`
 */

import { existsSync, readFileSync } from 'node:fs';
import { appendFileSync } from 'node:fs';

/** The bar the project is aiming at. */
const GOAL = 90;

const SUMMARY_FILE = 'coverage/coverage-summary.json';
const METRICS = ['statements', 'branches', 'functions', 'lines'];
const PAGE_COMPONENT = /[\\/]src[\\/]app[\\/]pages[\\/]([^\\/]+)[\\/][^\\/]*\.component\.ts$/;

if (!existsSync(SUMMARY_FILE)) {
  console.log(`No ${SUMMARY_FILE} — run \`npm run test:coverage\` first.`);
  process.exit(0);
}

const summary = JSON.parse(readFileSync(SUMMARY_FILE, 'utf8'));
const { total } = summary;
const percent = (metric, entry = total) => Number(entry[metric].pct);
const missing = (metric) =>
  Math.max(0, Math.ceil((GOAL / 100) * total[metric].total) - total[metric].covered);

const pages = Object.entries(summary)
  .map(([file, entry]) => ({ file, match: file.match(PAGE_COMPONENT), entry }))
  .filter((item) => item.match)
  .map((item) => ({ page: item.match[1], entry: item.entry }))
  .sort((a, b) => a.page.localeCompare(b.page));

function pageTotals() {
  const totals = {};
  for (const metric of METRICS) {
    const totalCount = pages.reduce((sum, page) => sum + page.entry[metric].total, 0);
    const covered = pages.reduce((sum, page) => sum + page.entry[metric].covered, 0);
    totals[metric] = totalCount ? Number(((covered / totalCount) * 100).toFixed(2)) : 0;
  }
  return totals;
}

const pageTable = [
  `### Page components (${pages.length})`,
  '',
  '| Page | Statements | Branches | Functions | Lines |',
  '| ---- | ---------- | -------- | --------- | ----- |',
  ...pages.map(
    ({ page, entry }) =>
      `| ${page} | ${percent('statements', entry).toFixed(2)}% | ${percent('branches', entry).toFixed(2)}% | ${percent('functions', entry).toFixed(2)}% | ${percent('lines', entry).toFixed(2)}% |`,
  ),
  ...(() => {
    if (!pages.length) return [];
    const totals = pageTotals();
    return [
      '',
      `All page components together: statements ${totals.statements.toFixed(2)}%, branches ${totals.branches.toFixed(2)}%, functions ${totals.functions.toFixed(2)}%, lines ${totals.lines.toFixed(2)}%.`,
    ];
  })(),
];

const lines = [
  '## Coverage',
  '',
  `| Metric | Now | ${GOAL}% goal | Still to cover |`,
  '| ------ | --- | ---------- | -------------- |',
  ...METRICS.map(
    (metric) =>
      `| ${metric[0].toUpperCase()}${metric.slice(1)} | ${percent(metric).toFixed(2)}% | ${GOAL}% | ${missing(metric)} ${metric} |`,
  ),
  '',
  `The gate itself is in \`vitest.config.ts\`: nothing may drop below the floor the suite`,
  `reaches today, and \`src/app/core/utils\` has to stay at ${GOAL}%. The pages are also`,
  `covered by the Playwright suite — see the E2E job — and the table below keeps the`,
  `per-page unit coverage visible so an overall percentage cannot hide an untested screen.`,
  '',
  ...pageTable,
  '',
];

const report = lines.join('\n');
console.log(report);

if (process.env['GITHUB_STEP_SUMMARY']) {
  appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${report}\n`);
}

if (process.env['GITHUB_ACTIONS'] && percent('statements') < GOAL) {
  console.log(
    `::warning title=Coverage goal::Statements are ${percent('statements').toFixed(2)}% — ${missing(
      'statements',
    )} statements short of the ${GOAL}% goal.`,
  );
}
