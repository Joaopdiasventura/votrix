# Votrix

Versão em inglês: [README.md](./README.md).

## 1. Arquitetura

`App` encapsula `node:http.createServer`, instala middlewares opcionais e encaminha `(req, res)` para `Router.handleRequest()`.

`Router` é responsável por:

- decorar a requisição
- executar middlewares
- encontrar a rota
- fazer o parse da query string
- despachar o handler
- propagar erros
- responder com fallback `404` e `500`

`sendResponse` é o serializador terminal. Ele lida com `undefined`, `Uint8Array`, `string` e valores serializáveis em JSON.

`createParseBodyMiddleware` e `createRequestLoggerMiddleware` são componentes opcionais de runtime. Eles são instalados por `App` e permanecem fora do núcleo do router.

O armazenamento das rotas é dividido em duas estruturas:

- rotas estáticas: `Record<HttpMethod, Map<string, RegisteredRoute>>`
- rotas dinâmicas: uma árvore de objetos `RouteNode` com `children`, `dynamicChild` e handlers terminais por método

Rotas exatas como `GET /health` são resolvidas com uma única chamada `Map.get(pathname)`. Rotas dinâmicas como `GET /users/:id` percorrem a árvore de rotas segmento por segmento.

O fluxo de middleware é explícito:

- middleware padrão: `(req, res, next)`
- middleware de erro: `(req, res, next, error)`

Middlewares de erro são selecionados pela aridade da função. Handlers que não usam `next` executam sem fluxo delegado de middleware.

```mermaid
graph TD
  A[Incoming Request] --> B[App Server Callback]
  B --> C[Router.handleRequest]
  C --> D[Middleware Execution]
  D --> E[Route Match]
  E --> F[Handler Execution]
  F --> G[sendResponse]
  G --> H[Socket Write]
```

## 2. Pipeline da Requisição

1. `createServer` recebe `(req, res)`.
2. `App.listen()` encaminha o par para `router.handleRequest(req, res)`.
3. `Router.decorateRequest()` converte a requisição do Node em `FrameworkRequest` e inicializa `req.params = {}` e `req.query = {}`.
4. `Router.handle()` lê `req.url`, calcula o limite da query e escolhe entre despacho direto de rota e execução de middlewares.
5. Se houver middlewares, `Router.runMiddlewares()` executa a cadeia na ordem de registro.
6. `createParseBodyMiddleware()` ignora `GET` e `DELETE`, ignora requisições sem headers de body, faz parse de JSON quando há body e trata JSON inválido como `400 Invalid JSON`.
7. `createRequestLoggerMiddleware()` registra timestamps e faz log da conclusão ou do fechamento antecipado do socket sem alterar o comportamento de roteamento.
8. `Router.dispatchRoute()` normaliza o pathname e chama `matchRoute(req.method, pathname)`.
9. `matchRoute()` verifica primeiro o mapa estático específico do método.
10. Se nenhuma rota estática casar, `matchRoute()` percorre a árvore `RouteNode`, priorizando filhos estáticos e usando `dynamicChild` como fallback.
11. O parse da query só acontece após uma rota ser encontrada e apenas quando `?` existe na URL bruta.
12. Os params da rota só são materializados para matches dinâmicos.
13. O handler resolvido é executado.
14. Se o handler retorna um valor e a resposta ainda está aberta, `sendResponse()` serializa o resultado.
15. Se o handler lança um erro ou chama `next(error)`, `runErrorMiddlewares()` executa middlewares de erro ou cai no fallback `500 Internal Server Error`.
16. Se nenhuma rota casar, o router retorna `404 Not Found`.

### Fluxo da Requisição

```mermaid
graph TD
  A[Incoming Request] --> B[Decorate Request]
  B --> C[Run Middleware]
  C --> D[Normalize Path]
  D --> E[Static Route Lookup]
  E --> F{Matched?}
  F -- Yes --> G[Optional Query Parse]
  F -- No --> H[Dynamic Tree Walk]
  H --> I{Matched?}
  I -- No --> J[404]
  I -- Yes --> G
  G --> K[Handler Execution]
  K --> L[sendResponse]
  L --> M[res.end]
```

## 3. Caminho Quente

Rota de referência:

- método: `GET`
- caminho: `/health`
- resposta: `{ "status": "ok" }`

Caminho de execução:

1. O Node invoca o callback do servidor.
2. `App` encaminha a requisição para `Router.handleRequest()`.
3. `decorateRequest()` aloca objetos vazios para `params` e `query`.
4. O middleware de body parser sai imediatamente porque o método é `GET`.
5. `dispatchRoute()` calcula o pathname e detecta que não há query string.
6. `matchRoute()` resolve o handler a partir de `staticRoutes.GET.get("/health")`.
7. Nenhum percurso na árvore dinâmica acontece.
8. Nenhum parse de query acontece.
9. Nenhuma materialização de params acontece.
10. O handler retorna um pequeno objeto de forma síncrona.
11. `sendResponse()` define `Content-Type: application/json; charset=utf-8`.
12. `JSON.stringify()` serializa o objeto.
13. `res.end()` escreve o payload.

Custo computacional por etapa:

- decoração da requisição: duas atribuições de objeto
- parse do body: uma verificação de método e retorno antecipado
- roteamento: uma busca exata em `Map`
- despacho do handler: chamada direta de função
- serialização: uma chamada `JSON.stringify()`
- escrita da resposta: uma chamada `res.end()`

Não há varredura de rotas. O parser de query não roda. A extração dinâmica de params não roda. Não há cadeia obrigatória de promises para um handler síncrono.

### Diagrama do Caminho Quente

```mermaid
graph LR
  Req[GET /health] --> Router[Static Map Lookup]
  Router --> Handler[Sync Handler]
  Handler --> Res[sendResponse + res.end]
```

## 4. Performance

A performance vem da redução de trabalho no caminho da requisição.

### Caminho rápido para rotas estáticas

Rotas estáticas evitam a travessia dinâmica. `matchRoute()` lê `staticRoutes[method].get(pathname)` antes de tocar na árvore de rotas. Endpoints simples pagam por uma busca em hash map em vez de iteração por rota ou lógica de captura por segmento.

### Parsing adiado

O parsing é condicional:

- query strings só são processadas após uma rota ser encontrada
- params de rota só são construídos para matches dinâmicos
- o body parser ignora `GET` e `DELETE`
- o body parser ignora requisições sem `content-length` ou `transfer-encoding`

Requisições que não usam esses recursos não pagam por eles.

### Menor pressão de alocação

O comportamento de alocação é limitado, não eliminado:

- definições de rota são compiladas em estruturas estáveis de lookup durante o registro
- o body parser mantém um caminho rápido com `singleChunk` e só recorre a `Buffer.concat()` para bodies com múltiplos chunks
- handlers síncronos retornam diretamente sem normalização obrigatória por promise

As alocações ainda existem em `req.params`, `req.query`, serialização JSON e buffering da resposta. A redução está no overhead do framework, não em zerar completamente a contagem total de alocações.

### Menos transições assíncronas obrigatórias

O router verifica se o resultado do handler é promise-like antes de fazer `await`. Handlers síncronos permanecem em um caminho de controle mais curto do que desenhos que forçam todos os handlers a passar pela mesma abstração assíncrona.

### Comparação de pipeline

`votrix` remove partes do pipeline padrão que são comuns em frameworks mais amplos. A redução é estrutural: menos camadas de runtime, menos transformações obrigatórias e menos maquinaria condicional em requisições simples.

```mermaid
graph TD
  subgraph Votrix
    A1[Req] --> B1[Direct Router]
    B1 --> C1[Handler]
    C1 --> D1[Serializer]
    D1 --> E1[Res]
  end

  subgraph Broader Runtime
    A2[Req] --> B2[General Middleware]
    B2 --> C2[Route Resolution]
    C2 --> D2[Handler]
    D2 --> E2[Serialization Layer]
    E2 --> F2[Res]
  end
```

### Comparação com Fastify e Express

Os dados de benchmark mostram quatro resultados consistentes:

- `votrix` lidera Fastify e Express em RPS em todos os cenários medidos
- a vantagem é maior em caminhos pequenos de JSON e roteamento direto
- Fastify permanece mais próximo na rota mais simples
- Express fica atrás em todos os quatro cenários

A comparação sustenta uma afirmação técnica: um runtime mais enxuto, com menos etapas embutidas, pode superar frameworks mais amplos sob contratos equivalentes de requisição e resposta.

## 5. Benchmarks

Executor dos benchmarks: `benchmarks/run.ts`

Gerador de carga: `autocannon`

Modelo de execução:

- cada framework roda em um processo filho isolado
- cada cenário é validado antes da medição
- CPU e RSS do processo são amostrados a cada `250 ms`
- os artefatos são gravados em `benchmarks/results`

Conjunto de cenários:

- `health`: `GET /health`
- `user-detail`: `GET /users/42?active=true`
- `create-user`: `POST /users` com um pequeno body JSON
- `bulk-create-users`: `POST /users/bulk` com um body JSON maior

Condições compartilhadas dos benchmarks:

- host `127.0.0.1`
- 2 repetições por cenário
- 2 segundos de aquecimento
- 5 segundos de duração medida
- 100 conexões
- pipelining `1`

Timestamp do artefato mais recente: `2026-04-03T03:18:21.722Z`

Ambiente:

- Node `v24.13.1`
- Windows 64-bit
- AMD Ryzen 5 5625U with Radeon Graphics
- 12 threads de CPU
- `16540803072` bytes de memória total

O artefato persistido armazena `process.platform = "win32"`. Esse valor é o identificador de plataforma do Node para Windows e não indica um sistema operacional 32-bit.

Métricas registradas:

- requests per second
- latência média
- latência p95
- latência p99
- throughput
- CPU média
- CPU de pico
- RSS de pico

`p95` é derivado por interpolação entre `p90` e `p97.5` quando não é exposto diretamente pelo `autocannon`. O artefato persistido não inclui `p50`. Nenhuma mediana é inferida.

### Requests per second

| Scenario | Votrix | Fastify | Express |
| --- | ---: | ---: | ---: |
| `health` | 30124.80 | 27430.40 | 16486.81 |
| `user-detail` | 27075.20 | 22908.80 | 15361.60 |
| `create-user` | 20324.80 | 12754.40 | 11772.80 |
| `bulk-create-users` | 12635.20 | 10367.20 | 9812.81 |

### Latência

| Scenario | Framework | Avg Latency | p95 | p99 |
| --- | --- | ---: | ---: | ---: |
| `health` | Votrix | 3.04 ms | 3.33 ms | 4.50 ms |
| `health` | Fastify | 3.10 ms | 4.33 ms | 5.50 ms |
| `health` | Express | 5.40 ms | 6.00 ms | 7.00 ms |
| `user-detail` | Votrix | 3.12 ms | 3.83 ms | 4.00 ms |
| `user-detail` | Fastify | 3.90 ms | 7.67 ms | 10.00 ms |
| `user-detail` | Express | 6.07 ms | 6.67 ms | 7.50 ms |
| `create-user` | Votrix | 4.26 ms | 5.67 ms | 7.50 ms |
| `create-user` | Fastify | 7.38 ms | 15.17 ms | 21.50 ms |
| `create-user` | Express | 8.12 ms | 8.83 ms | 9.50 ms |
| `bulk-create-users` | Votrix | 7.55 ms | 11.17 ms | 12.00 ms |
| `bulk-create-users` | Fastify | 9.26 ms | 18.50 ms | 24.50 ms |
| `bulk-create-users` | Express | 9.61 ms | 10.33 ms | 11.50 ms |

### Diferença para o líder

| Scenario | Leader | Fastify vs Leader | Express vs Leader |
| --- | --- | ---: | ---: |
| `health` | Votrix | -8.94% | -45.27% |
| `user-detail` | Votrix | -15.39% | -43.26% |
| `create-user` | Votrix | -37.25% | -42.08% |
| `bulk-create-users` | Votrix | -17.95% | -22.34% |

### Leitura dos resultados

- `votrix` lidera nos quatro cenários medidos
- as maiores diferenças aparecem nos caminhos `POST` mais carregados de JSON
- Fastify é o mais próximo em `GET /health`
- Express tem o menor throughput em todos os cenários

O escopo do benchmark é HTTP local em loopback, sem TLS, proxies reversos ou latência de rede externa.

## 6. Trade-offs

A performance é obtida excluindo comportamentos mais amplos de framework do caminho padrão.

- menos abstrações embutidas
- menos controle ergonômico de ciclo de vida do que frameworks maiores
- sem runtime de plugins
- sem camada de validação por schema
- sem subsistema especializado de serialização
- body parser JSON mínimo que não inspeciona `Content-Type`

O tratamento de erros segue a mesma restrição. A aridade do middleware dirige o fluxo de controle. Isso mantém o runtime compacto e explícito, mas menos expressivo do que os ciclos de vida de frameworks maiores.

## 7. Conclusão Técnica

O runtime é centrado em três decisões de baixo nível:

- rotas estáticas são resolvidas com lookups diretos em `Map`
- o trabalho com query e params é adiado até ser necessário
- os resultados dos handlers passam por um pequeno serializador terminal

O artefato de benchmark datado de `2026-04-03T03:18:21.722Z` mostra throughput maior do que Fastify e Express nos cenários medidos sob os mesmos contratos de requisição e configurações de carga. O ganho observado é consistente com a implementação: menos overhead de roteamento, menos parsing condicional e menos etapas obrigatórias de runtime por requisição.
