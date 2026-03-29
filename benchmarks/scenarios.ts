import type { BenchmarkScenario } from "./types.ts";

const smallUserPayload = {
  email: "jane@example.com",
  name: "Jane Doe",
  tags: ["author", "beta"],
};

const bulkUsersPayload = {
  source: "benchmark",
  users: Array.from({ length: 32 }, (_, index) => ({
    age: 20 + (index % 10),
    email: `person-${index + 1}@example.com`,
    id: index + 1,
    name: `Person ${index + 1}`,
    roles: index % 2 == 0 ? ["reader", "writer"] : ["reader"],
  })),
};

export const benchmarkScenarios: BenchmarkScenario[] = [
  {
    expectedBody: {
      status: "ok",
    },
    expectedContentType: "application/json; charset=utf-8",
    expectedStatus: 200,
    method: "GET",
    name: "health",
    path: "/health",
  },
  {
    expectedBody: {
      active: "true",
      id: "42",
      role: "user",
    },
    expectedContentType: "application/json; charset=utf-8",
    expectedStatus: 200,
    method: "GET",
    name: "user-detail",
    path: "/users/42?active=true",
  },
  {
    body: JSON.stringify(smallUserPayload),
    expectedBody: {
      created: true,
      user: smallUserPayload,
    },
    expectedContentType: "application/json; charset=utf-8",
    expectedStatus: 201,
    headers: {
      "content-type": "application/json",
      "x-benchmark-client": "votrix-bench",
    },
    method: "POST",
    name: "create-user",
    path: "/users",
  },
  {
    body: JSON.stringify(bulkUsersPayload),
    expectedBody: {
      acceptedIds: bulkUsersPayload.users.map((user) => user.id),
      count: bulkUsersPayload.users.length,
      source: bulkUsersPayload.source,
      totalAge: bulkUsersPayload.users.reduce(
        (total, user) => total + user.age,
        0,
      ),
    },
    expectedContentType: "application/json; charset=utf-8",
    expectedStatus: 200,
    headers: {
      "content-type": "application/json",
      "x-benchmark-client": "votrix-bench",
    },
    method: "POST",
    name: "bulk-create-users",
    path: "/users/bulk",
  },
];

export function getBenchmarkScenario(name: string): BenchmarkScenario {
  const scenario = benchmarkScenarios.find(
    (candidate) => candidate.name == name,
  );

  if (!scenario) throw new Error(`Unknown benchmark scenario: ${name}`);

  return scenario;
}
