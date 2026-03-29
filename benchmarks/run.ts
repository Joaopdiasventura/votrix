import autocannon, {
  type Options as AutocannonOptions,
  type Result as AutocannonResult,
} from "autocannon";
import { spawn, type ChildProcess } from "node:child_process";
import { cpus, totalmem } from "node:os";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import { once } from "node:events";
import { benchmarkScenarios, getBenchmarkScenario } from "./scenarios.ts";
import type {
  BenchmarkConfig,
  BenchmarkResult,
  BenchmarkScenario,
  FrameworkScenarioResult,
  ProcessMetricsSample,
  ScenarioRunMetrics,
  ScenarioSummary,
} from "./types.ts";

interface FrameworkImplementation {
  entry: string;
  logPath: string;
  name: string;
  port: number;
}

interface FrameworkProcessHandle {
  child: ChildProcess;
  samples: ProcessMetricsSample[];
}

function readNumberEnv(name: string, defaultValue: number): number {
  const value = process.env[name];
  if (!value) return defaultValue;

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0)
    throw new Error(`Invalid numeric environment variable ${name}: ${value}`);

  return parsed;
}

function readListEnv(name: string, defaults: string[]): string[] {
  const value = process.env[name];
  if (!value) return defaults;

  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function createConfig(): BenchmarkConfig {
  return {
    basePort: readNumberEnv("BENCH_BASE_PORT", 3100),
    connections: readNumberEnv("BENCH_CONNECTIONS", 100),
    duration: readNumberEnv("BENCH_DURATION", 5),
    frameworks: readListEnv("BENCH_FRAMEWORKS", [
      "votrix",
      "fastify",
      "express",
    ]),
    host: process.env.BENCH_HOST ?? "127.0.0.1",
    metricsIntervalMs: readNumberEnv("BENCH_METRICS_INTERVAL_MS", 250),
    outputDir: resolve(process.env.BENCH_OUTPUT_DIR ?? "benchmarks/results"),
    pipelining: readNumberEnv("BENCH_PIPELINING", 1),
    repetitions: readNumberEnv("BENCH_REPETITIONS", 2),
    scenarios: readListEnv(
      "BENCH_SCENARIOS",
      benchmarkScenarios.map((scenario) => scenario.name),
    ),
    warmupDuration: readNumberEnv("BENCH_WARMUP_DURATION", 2),
  };
}

function createImplementations(
  config: BenchmarkConfig,
): FrameworkImplementation[] {
  const definitions: FrameworkImplementation[] = [
    {
      entry: "benchmarks/frameworks/votrix.ts",
      logPath: "./logs/bench-votrix.log",
      name: "votrix",
      port: config.basePort,
    },
    {
      entry: "benchmarks/frameworks/fastify.ts",
      logPath: "./logs/bench-fastify.log",
      name: "fastify",
      port: config.basePort + 1,
    },
    {
      entry: "benchmarks/frameworks/express.ts",
      logPath: "./logs/bench-express.log",
      name: "express",
      port: config.basePort + 2,
    },
  ];

  return config.frameworks.map((name) => {
    const implementation = definitions.find(
      (candidate) => candidate.name == name,
    );

    if (!implementation)
      throw new Error(`Unknown benchmark framework: ${name}`);

    return implementation;
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForServer(host: string, port: number): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < 10_000) {
    try {
      const response = await fetch(`http://${host}:${port}/health`);
      if (response.ok) return;
    } catch {
      // The child process may still be booting.
    }

    await delay(100);
  }

  throw new Error(`Timeout waiting for server on port ${port}`);
}

async function startFrameworkProcess(
  implementation: FrameworkImplementation,
  config: BenchmarkConfig,
): Promise<FrameworkProcessHandle> {
  const child = spawn(
    process.execPath,
    ["--experimental-strip-types", implementation.entry],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        BENCH_METRICS_INTERVAL_MS: String(config.metricsIntervalMs),
        ENABLE_CONSOLE_LOGGER: "false",
        FRAMEWORK_NAME: implementation.name,
        HOST: config.host,
        LOG_PATH: implementation.logPath,
        PORT: String(implementation.port),
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  const samples: ProcessMetricsSample[] = [];
  let stderr = "";

  child.stderr?.on("data", (chunk: Buffer | string) => {
    stderr += chunk.toString();
  });
  child.on("message", (message: unknown) => {
    if (
      typeof message == "object" &&
      message != null &&
      "type" in message &&
      message.type == "process-metrics" &&
      "sample" in message &&
      typeof message.sample == "object" &&
      message.sample != null
    )
      samples.push(message.sample as ProcessMetricsSample);
  });

  try {
    await waitForServer(config.host, implementation.port);
  } catch (error) {
    child.kill("SIGTERM");
    await once(child, "exit");
    const details = stderr.trim();

    throw new Error(
      details
        ? `Failed to start ${implementation.name}: ${details}`
        : `Failed to start ${implementation.name}: ${String(error)}`,
      { cause: error },
    );
  }

  return {
    child,
    samples,
  };
}

async function stopFrameworkProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode != null || child.killed) return;

  child.kill("SIGTERM");
  await once(child, "exit");
}

function buildAutocannonOptions(
  implementation: FrameworkImplementation,
  scenario: BenchmarkScenario,
  config: BenchmarkConfig,
  duration: number,
): AutocannonOptions {
  return {
    body: scenario.body,
    connections: config.connections,
    duration,
    headers: scenario.headers,
    method: scenario.method,
    pipelining: config.pipelining,
    url: `http://${config.host}:${implementation.port}${scenario.path}`,
  };
}

async function runAutocannon(
  implementation: FrameworkImplementation,
  scenario: BenchmarkScenario,
  config: BenchmarkConfig,
  duration: number,
): Promise<AutocannonResult> {
  return await new Promise((resolve, reject) => {
    const instance = autocannon(
      buildAutocannonOptions(implementation, scenario, config, duration),
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(result);
      },
    );

    instance.on("error", reject);
  });
}

async function validateScenario(
  implementation: FrameworkImplementation,
  scenario: BenchmarkScenario,
  config: BenchmarkConfig,
): Promise<void> {
  const response = await fetch(
    `http://${config.host}:${implementation.port}${scenario.path}`,
    {
      body: scenario.body,
      headers: scenario.headers,
      method: scenario.method,
    },
  );

  if (response.status != scenario.expectedStatus)
    throw new Error(
      `${implementation.name}/${scenario.name} returned ${response.status}, expected ${scenario.expectedStatus}`,
    );

  const contentType = response.headers.get("content-type") ?? undefined;
  if (
    scenario.expectedContentType &&
    contentType != scenario.expectedContentType
  )
    throw new Error(
      `${implementation.name}/${scenario.name} returned content-type ${contentType ?? "<missing>"}, expected ${scenario.expectedContentType}`,
    );

  const body = (await response.json()) as unknown;
  if (JSON.stringify(body) != JSON.stringify(scenario.expectedBody))
    throw new Error(
      `${implementation.name}/${scenario.name} returned unexpected body ${JSON.stringify(body)}`,
    );
}

function sliceSamples(
  samples: ProcessMetricsSample[],
  startedAt: number,
  endedAt: number,
): ProcessMetricsSample[] {
  return samples.filter(
    (sample) => sample.timestamp >= startedAt && sample.timestamp <= endedAt,
  );
}

function summarizeCpu(samples: ProcessMetricsSample[]): {
  averagePercent?: number;
  peakPercent?: number;
} {
  if (samples.length < 2) return {};

  const utilizationValues: number[] = [];

  for (let index = 1; index < samples.length; index++) {
    const current = samples[index];
    const previous = samples[index - 1];
    const elapsedMicros = (current.timestamp - previous.timestamp) * 1_000;

    if (elapsedMicros <= 0) continue;

    const currentCpu = current.cpuSystemMicros + current.cpuUserMicros;
    const previousCpu = previous.cpuSystemMicros + previous.cpuUserMicros;
    const cpuMicros = currentCpu - previousCpu;
    utilizationValues.push((cpuMicros / elapsedMicros) * 100);
  }

  if (utilizationValues.length == 0) return {};

  const averagePercent =
    utilizationValues.reduce((total, value) => total + value, 0) /
    utilizationValues.length;

  return {
    averagePercent,
    peakPercent: Math.max(...utilizationValues),
  };
}

function summarizeMemory(samples: ProcessMetricsSample[]): number | undefined {
  if (samples.length == 0) return undefined;

  return Math.max(...samples.map((sample) => sample.rssBytes));
}

function readLatencyP95(result: AutocannonResult): number {
  const direct = result.latency.p95;
  if (Number.isFinite(direct)) return direct;

  const p90 = result.latency.p90;
  const p97_5 = result.latency.p97_5;

  if (!Number.isFinite(p90) || !Number.isFinite(p97_5))
    return result.latency.p99;

  const percentileDistance = 97.5 - 90;
  const targetDistance = 95 - 90;

  return p90 + ((p97_5 - p90) * targetDistance) / percentileDistance;
}

async function runScenarioRepetition(
  implementation: FrameworkImplementation,
  scenario: BenchmarkScenario,
  config: BenchmarkConfig,
  samples: ProcessMetricsSample[],
): Promise<ScenarioRunMetrics> {
  const warmupResult = await runAutocannon(
    implementation,
    scenario,
    config,
    config.warmupDuration,
  );
  const startedAt = Date.now();
  const result = await runAutocannon(
    implementation,
    scenario,
    config,
    config.duration,
  );
  const endedAt = Date.now();
  const runSamples = sliceSamples(samples, startedAt, endedAt);
  const cpuSummary = summarizeCpu(runSamples);

  return {
    cpuAveragePercent: cpuSummary.averagePercent,
    cpuPeakPercent: cpuSummary.peakPercent,
    durationMs: endedAt - startedAt,
    latencyAverageMs: result.latency.average,
    latencyP95Ms: readLatencyP95(result),
    latencyP99Ms: result.latency.p99,
    memoryPeakRssBytes: summarizeMemory(runSamples),
    requestsPerSecond: result.requests.average,
    throughputBytesPerSecond: result.throughput.average,
    warmupRequestsPerSecond: warmupResult.requests.average,
  };
}

function average(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function averageDefined(values: Array<number | undefined>): number | undefined {
  const defined = values.filter((value): value is number => value != undefined);
  if (defined.length == 0) return undefined;

  return average(defined);
}

function maxDefined(values: Array<number | undefined>): number | undefined {
  const defined = values.filter((value): value is number => value != undefined);
  if (defined.length == 0) return undefined;

  return Math.max(...defined);
}

function summarizeRuns(runs: ScenarioRunMetrics[]): ScenarioSummary {
  return {
    cpuAveragePercent: averageDefined(runs.map((run) => run.cpuAveragePercent)),
    cpuPeakPercent: maxDefined(runs.map((run) => run.cpuPeakPercent)),
    durationMs: average(runs.map((run) => run.durationMs)),
    latencyAverageMs: average(runs.map((run) => run.latencyAverageMs)),
    latencyP95Ms: average(runs.map((run) => run.latencyP95Ms)),
    latencyP99Ms: average(runs.map((run) => run.latencyP99Ms)),
    memoryPeakRssBytes: maxDefined(runs.map((run) => run.memoryPeakRssBytes)),
    requestsPerSecond: average(runs.map((run) => run.requestsPerSecond)),
    runs,
    throughputBytesPerSecond: average(
      runs.map((run) => run.throughputBytesPerSecond),
    ),
    warmupRequestsPerSecond: average(
      runs.map((run) => run.warmupRequestsPerSecond),
    ),
  };
}

function buildRankings(
  results: BenchmarkResult["frameworks"],
): BenchmarkResult["rankings"] {
  const scenarioNames =
    results[0]?.scenarios.map((scenario) => scenario.scenario) ?? [];

  return scenarioNames.map((scenarioName) => ({
    order: results
      .map((framework) => {
        const scenario = framework.scenarios.find(
          (entry) => entry.scenario == scenarioName,
        );
        if (!scenario)
          throw new Error(
            `Missing scenario ${scenarioName} for framework ${framework.name}`,
          );

        return {
          framework: framework.name,
          requestsPerSecond: scenario.summary.requestsPerSecond,
        };
      })
      .sort((left, right) => right.requestsPerSecond - left.requestsPerSecond),
    scenario: scenarioName,
  }));
}

function buildComparisons(
  results: BenchmarkResult["frameworks"],
): BenchmarkResult["comparisons"] {
  const scenarioNames =
    results[0]?.scenarios.map((scenario) => scenario.scenario) ?? [];

  return scenarioNames.map((scenarioName) => {
    const entries = results
      .map((framework) => {
        const scenario = framework.scenarios.find(
          (candidate) => candidate.scenario == scenarioName,
        );
        if (!scenario)
          throw new Error(
            `Missing scenario ${scenarioName} for framework ${framework.name}`,
          );

        const requestsPerSecond = scenario.summary.requestsPerSecond;
        const runValues = scenario.summary.runs.map((run) => run.requestsPerSecond);
        const minRps = Math.min(...runValues);
        const maxRps = Math.max(...runValues);
        const spreadPercent =
          requestsPerSecond == 0 ? 0 : ((maxRps - minRps) / requestsPerSecond) * 100;

        return {
          framework: framework.name,
          requestsPerSecond,
          spreadPercent,
        };
      })
      .sort((left, right) => right.requestsPerSecond - left.requestsPerSecond);

    const leader = entries[0];
    const votrix = entries.find((entry) => entry.framework == "votrix");

    return {
      frameworkDeltas: entries.map((entry) => ({
        deltaToLeaderPercent:
          leader.requestsPerSecond == 0
            ? 0
            : ((entry.requestsPerSecond - leader.requestsPerSecond) /
                leader.requestsPerSecond) *
              100,
        framework: entry.framework,
        requestsPerSecond: entry.requestsPerSecond,
        spreadPercent: entry.spreadPercent,
      })),
      leader: {
        framework: leader.framework,
        requestsPerSecond: leader.requestsPerSecond,
      },
      scenario: scenarioName,
      votrix: votrix
        ? {
            deltaToLeaderPercent:
              leader.requestsPerSecond == 0
                ? 0
                : ((votrix.requestsPerSecond - leader.requestsPerSecond) /
                    leader.requestsPerSecond) *
                  100,
            requestsPerSecond: votrix.requestsPerSecond,
          }
        : undefined,
    };
  });
}

function formatBytesPerSecond(value: number): string {
  return `${(value / 1024 / 1024).toFixed(2)} MiB/s`;
}

function formatBytes(value: number | undefined): string {
  if (value == undefined) return "n/a";

  return `${(value / 1024 / 1024).toFixed(2)} MiB`;
}

function formatPercent(value: number | undefined): string {
  if (value == undefined) return "n/a";

  return `${value.toFixed(2)}%`;
}

function formatSignedPercent(value: number): string {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}%`;
}

function buildMarkdownReport(result: BenchmarkResult): string {
  const lines: string[] = [];

  lines.push("# Benchmark Results");
  lines.push("");
  lines.push(`Generated at: ${result.generatedAt}`);
  lines.push(
    `Environment: Node ${result.environment.nodeVersion}, ${result.environment.platform}, ${result.environment.cpuModel}, ${result.environment.cpuThreads} threads`,
  );
  lines.push(
    `Methodology: ${result.configuration.repetitions} repetitions, ${result.configuration.duration}s measurement, ${result.configuration.warmupDuration}s warmup, ${result.configuration.connections} connections, pipelining ${result.configuration.pipelining}`,
  );
  lines.push("");

  for (const framework of result.frameworks) {
    lines.push(`## ${framework.name}`);
    lines.push("");
    lines.push(
      "| Scenario | RPS | Avg Latency | p95 | p99 | Duration | Throughput | Avg CPU | Peak CPU | Peak RSS |",
    );
    lines.push(
      "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    );

    for (const scenario of framework.scenarios) {
      lines.push(
        `| ${scenario.scenario} | ${scenario.summary.requestsPerSecond.toFixed(2)} | ${scenario.summary.latencyAverageMs.toFixed(2)} ms | ${scenario.summary.latencyP95Ms.toFixed(2)} ms | ${scenario.summary.latencyP99Ms.toFixed(2)} ms | ${scenario.summary.durationMs.toFixed(0)} ms | ${formatBytesPerSecond(scenario.summary.throughputBytesPerSecond)} | ${formatPercent(scenario.summary.cpuAveragePercent)} | ${formatPercent(scenario.summary.cpuPeakPercent)} | ${formatBytes(scenario.summary.memoryPeakRssBytes)} |`,
      );
    }

    lines.push("");
  }

  lines.push("## Scenario Deltas");
  lines.push("");
  lines.push(
    "| Scenario | Leader | Framework | RPS | Delta vs Leader | Run Spread |",
  );
  lines.push("| --- | --- | --- | ---: | ---: | ---: |");

  for (const comparison of result.comparisons) {
    for (const entry of comparison.frameworkDeltas) {
      lines.push(
        `| ${comparison.scenario} | ${comparison.leader.framework} | ${entry.framework} | ${entry.requestsPerSecond.toFixed(2)} | ${formatSignedPercent(entry.deltaToLeaderPercent)} | ${formatPercent(entry.spreadPercent)} |`,
      );
    }
  }

  lines.push("");
  lines.push("## Ranking by Scenario");
  lines.push("");

  for (const ranking of result.rankings) {
    const order = ranking.order
      .map(
        (entry) =>
          `${entry.framework} (${entry.requestsPerSecond.toFixed(2)} rps)`,
      )
      .join(" > ");
    lines.push(`- ${ranking.scenario}: ${order}`);
  }

  return lines.join("\n");
}

async function persistArtifacts(result: BenchmarkResult): Promise<{
  jsonPath: string;
  markdownPath: string;
}> {
  await mkdir(result.configuration.outputDir, { recursive: true });
  const stamp = result.generatedAt.replace(/[:.]/g, "-");
  const baseName = `reference-${stamp}`;
  const jsonPath = join(result.configuration.outputDir, `${baseName}.json`);
  const markdownPath = join(result.configuration.outputDir, `${baseName}.md`);
  const latestJsonPath = join(result.configuration.outputDir, "latest.json");
  const latestMarkdownPath = join(result.configuration.outputDir, "latest.md");
  const json = `${JSON.stringify(result, null, 2)}\n`;
  const markdown = `${buildMarkdownReport(result)}\n`;

  await writeFile(jsonPath, json, "utf8");
  await writeFile(markdownPath, markdown, "utf8");
  await writeFile(latestJsonPath, json, "utf8");
  await writeFile(latestMarkdownPath, markdown, "utf8");

  return {
    jsonPath,
    markdownPath,
  };
}

async function main(): Promise<void> {
  const config = createConfig();
  const implementations = createImplementations(config);
  const scenarios = config.scenarios.map(getBenchmarkScenario);
  const frameworks: BenchmarkResult["frameworks"] = [];

  for (const implementation of implementations) {
    const scenarioResults: FrameworkScenarioResult[] = [];

    console.log(`\n## ${implementation.name}`);

    for (const scenario of scenarios) {
      console.log(`\nScenario: ${scenario.name}`);
      const handle = await startFrameworkProcess(implementation, config);

      try {
        await validateScenario(implementation, scenario, config);

        const runs: ScenarioRunMetrics[] = [];

        for (
          let repetition = 0;
          repetition < config.repetitions;
          repetition++
        ) {
          console.log(`  repetition ${repetition + 1}/${config.repetitions}`);
          runs.push(
            await runScenarioRepetition(
              implementation,
              scenario,
              config,
              handle.samples,
            ),
          );
        }

        scenarioResults.push({
          scenario: scenario.name,
          summary: summarizeRuns(runs),
        });
      } finally {
        await stopFrameworkProcess(handle.child);
      }
    }

    frameworks.push({
      name: implementation.name,
      scenarios: scenarioResults,
    });
  }

  const result: BenchmarkResult = {
    configuration: config,
    environment: {
      cpuModel: cpus()[0]?.model ?? "unknown",
      cpuThreads: cpus().length,
      nodeVersion: process.version,
      platform: process.platform,
      totalMemoryBytes: totalmem(),
    },
    frameworks,
    generatedAt: new Date().toISOString(),
    comparisons: buildComparisons(frameworks),
    rankings: buildRankings(frameworks),
  };

  const artifacts = await persistArtifacts(result);
  const summary = buildMarkdownReport(result);

  console.log("");
  console.log(summary);
  console.log("");
  console.log(`JSON artifact: ${basename(artifacts.jsonPath)}`);
  console.log(`Markdown artifact: ${basename(artifacts.markdownPath)}`);
}

await main();
