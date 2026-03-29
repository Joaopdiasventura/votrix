import process from "node:process";

process.env.BENCH_OUTPUT_DIR ??= "benchmarks/.runs";

await import("./run.ts");
