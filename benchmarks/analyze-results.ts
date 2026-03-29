import { readdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import process from "node:process";
import type { BenchmarkResult } from "./types.ts";

interface AggregateRow {
  framework: string;
  scenario: string;
  requestsPerSecond: number;
  latencyP95Ms: number;
  latencyP99Ms: number;
  throughputBytesPerSecond: number;
}

function average(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function min(values: number[]): number {
  return Math.min(...values);
}

function max(values: number[]): number {
  return Math.max(...values);
}

async function readBenchmarkResults(directory: string): Promise<BenchmarkResult[]> {
  const files = (await readdir(directory))
    .filter((file) => file.endsWith(".json") && file != "latest.json")
    .sort();

  const results: BenchmarkResult[] = [];

  for (const file of files) {
    const content = await readFile(join(directory, file), "utf8");
    results.push(JSON.parse(content) as BenchmarkResult);
  }

  return results;
}

function flattenResults(results: BenchmarkResult[]): AggregateRow[] {
  return results.flatMap((result) =>
    result.frameworks.flatMap((framework) =>
      framework.scenarios.map((scenario) => ({
        framework: framework.name,
        latencyP95Ms: scenario.summary.latencyP95Ms,
        latencyP99Ms: scenario.summary.latencyP99Ms,
        requestsPerSecond: scenario.summary.requestsPerSecond,
        scenario: scenario.scenario,
        throughputBytesPerSecond: scenario.summary.throughputBytesPerSecond,
      })),
    ),
  );
}

async function main(): Promise<void> {
  const directory = resolve(process.env.BENCH_ANALYZE_DIR ?? "benchmarks/results");
  const results = await readBenchmarkResults(directory);

  if (results.length == 0) {
    console.log(`No benchmark result JSON files found in ${directory}`);
    return;
  }

  const rows = flattenResults(results);
  const keys = new Set(rows.map((row) => `${row.framework}/${row.scenario}`));

  console.log(`# Benchmark History Analysis`);
  console.log(`Directory: ${directory}`);
  console.log(`Artifacts: ${results.length}`);
  console.log("");
  console.log("| Framework | Scenario | Avg RPS | Min RPS | Max RPS | Avg p95 | Avg p99 | Avg Throughput |");
  console.log("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");

  for (const key of [...keys].sort()) {
    const [framework, scenario] = key.split("/");
    const group = rows.filter(
      (row) => row.framework == framework && row.scenario == scenario,
    );

    console.log(
      `| ${framework} | ${scenario} | ${average(group.map((row) => row.requestsPerSecond)).toFixed(2)} | ${min(group.map((row) => row.requestsPerSecond)).toFixed(2)} | ${max(group.map((row) => row.requestsPerSecond)).toFixed(2)} | ${average(group.map((row) => row.latencyP95Ms)).toFixed(2)} ms | ${average(group.map((row) => row.latencyP99Ms)).toFixed(2)} ms | ${(average(group.map((row) => row.throughputBytesPerSecond)) / 1024 / 1024).toFixed(2)} MiB/s |`,
    );
  }
}

await main();
