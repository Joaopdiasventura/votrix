# Benchmark Results

Generated at: 2026-04-03T03:18:21.722Z
Environment: Node v24.13.1, win32, AMD Ryzen 5 5625U with Radeon Graphics         , 12 threads
Methodology: 2 repetitions, 5s measurement, 2s warmup, 100 connections, pipelining 1

## votrix

| Scenario | RPS | Avg Latency | p95 | p99 | Duration | Throughput | Avg CPU | Peak CPU | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| health | 30124.80 | 3.04 ms | 3.33 ms | 4.50 ms | 5012 ms | 5.31 MiB/s | 101.32% | 118.33% | 110.70 MiB |
| user-detail | 27075.20 | 3.12 ms | 3.83 ms | 4.00 ms | 5013 ms | 5.45 MiB/s | 100.80% | 111.51% | 112.61 MiB |
| create-user | 20324.80 | 4.26 ms | 5.67 ms | 7.50 ms | 5011 ms | 5.23 MiB/s | 101.22% | 112.40% | 109.53 MiB |
| bulk-create-users | 12635.20 | 7.55 ms | 11.17 ms | 12.00 ms | 5016 ms | 3.88 MiB/s | 100.94% | 117.39% | 113.58 MiB |

## fastify

| Scenario | RPS | Avg Latency | p95 | p99 | Duration | Throughput | Avg CPU | Peak CPU | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| health | 27430.40 | 3.10 ms | 4.33 ms | 5.50 ms | 5011 ms | 4.87 MiB/s | 100.71% | 118.80% | 104.21 MiB |
| user-detail | 22908.80 | 3.90 ms | 7.67 ms | 10.00 ms | 5012 ms | 4.63 MiB/s | 100.91% | 123.32% | 106.68 MiB |
| create-user | 12754.40 | 7.38 ms | 15.17 ms | 21.50 ms | 5009 ms | 3.30 MiB/s | 120.38% | 156.40% | 254.25 MiB |
| bulk-create-users | 10367.20 | 9.26 ms | 18.50 ms | 24.50 ms | 5012 ms | 3.19 MiB/s | 119.46% | 154.37% | 270.40 MiB |

## express

| Scenario | RPS | Avg Latency | p95 | p99 | Duration | Throughput | Avg CPU | Peak CPU | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| health | 16486.81 | 5.40 ms | 6.00 ms | 7.00 ms | 5003 ms | 3.55 MiB/s | 100.72% | 128.63% | 110.13 MiB |
| user-detail | 15361.60 | 6.07 ms | 6.67 ms | 7.50 ms | 5008 ms | 3.71 MiB/s | 101.12% | 118.80% | 119.92 MiB |
| create-user | 11772.80 | 8.12 ms | 8.83 ms | 9.50 ms | 5009 ms | 3.50 MiB/s | 101.36% | 121.79% | 108.48 MiB |
| bulk-create-users | 9812.81 | 9.61 ms | 10.33 ms | 11.50 ms | 5008 ms | 3.41 MiB/s | 102.14% | 123.81% | 113.37 MiB |

## Scenario Deltas

| Scenario | Leader | Framework | RPS | Delta vs Leader | Run Spread |
| --- | --- | --- | ---: | ---: | ---: |
| health | votrix | votrix | 30124.80 | 0.00% | 3.01% |
| health | votrix | fastify | 27430.40 | -8.94% | 1.95% |
| health | votrix | express | 16486.81 | -45.27% | 0.30% |
| user-detail | votrix | votrix | 27075.20 | 0.00% | 3.13% |
| user-detail | votrix | fastify | 22908.80 | -15.39% | 15.99% |
| user-detail | votrix | express | 15361.60 | -43.26% | 1.28% |
| create-user | votrix | votrix | 20324.80 | 0.00% | 2.49% |
| create-user | votrix | fastify | 12754.40 | -37.25% | 13.07% |
| create-user | votrix | express | 11772.80 | -42.08% | 2.13% |
| bulk-create-users | votrix | votrix | 12635.20 | 0.00% | 19.29% |
| bulk-create-users | votrix | fastify | 10367.20 | -17.95% | 9.69% |
| bulk-create-users | votrix | express | 9812.81 | -22.34% | 2.66% |

## Ranking by Scenario

- health: votrix (30124.80 rps) > fastify (27430.40 rps) > express (16486.81 rps)
- user-detail: votrix (27075.20 rps) > fastify (22908.80 rps) > express (15361.60 rps)
- create-user: votrix (20324.80 rps) > fastify (12754.40 rps) > express (11772.80 rps)
- bulk-create-users: votrix (12635.20 rps) > fastify (10367.20 rps) > express (9812.81 rps)
