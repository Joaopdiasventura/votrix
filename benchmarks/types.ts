export interface BenchmarkScenario {
  name: string;
  method: "GET" | "POST";
  path: string;
  headers?: Record<string, string>;
  body?: string;
  expectedStatus: number;
  expectedContentType?: string;
  expectedBody: unknown;
}

export interface BenchmarkConfig {
  basePort: number;
  connections: number;
  duration: number;
  frameworks: string[];
  host: string;
  metricsIntervalMs: number;
  outputDir: string;
  pipelining: number;
  repetitions: number;
  scenarios: string[];
  warmupDuration: number;
}

export interface ProcessMetricsSample {
  cpuSystemMicros: number;
  cpuUserMicros: number;
  heapUsedBytes: number;
  rssBytes: number;
  timestamp: number;
}

export interface ScenarioRunMetrics {
  cpuAveragePercent?: number;
  cpuPeakPercent?: number;
  durationMs: number;
  latencyAverageMs: number;
  latencyP95Ms: number;
  latencyP99Ms: number;
  memoryPeakRssBytes?: number;
  requestsPerSecond: number;
  throughputBytesPerSecond: number;
  warmupRequestsPerSecond: number;
}

export interface ScenarioSummary extends ScenarioRunMetrics {
  runs: ScenarioRunMetrics[];
}

export interface FrameworkScenarioResult {
  scenario: string;
  summary: ScenarioSummary;
}

export interface BenchmarkResult {
  generatedAt: string;
  environment: {
    cpuModel: string;
    cpuThreads: number;
    nodeVersion: string;
    platform: NodeJS.Platform;
    totalMemoryBytes: number;
  };
  configuration: BenchmarkConfig;
  frameworks: Array<{
    name: string;
    scenarios: FrameworkScenarioResult[];
  }>;
  comparisons: Array<{
    scenario: string;
    leader: {
      framework: string;
      requestsPerSecond: number;
    };
    votrix?: {
      deltaToLeaderPercent: number;
      requestsPerSecond: number;
    };
    frameworkDeltas: Array<{
      deltaToLeaderPercent: number;
      framework: string;
      requestsPerSecond: number;
      spreadPercent: number;
    }>;
  }>;
  rankings: Array<{
    scenario: string;
    order: Array<{
      framework: string;
      requestsPerSecond: number;
    }>;
  }>;
}
