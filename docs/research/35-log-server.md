## Summary

- **PostgreSQL and replicated SQLite files both meet the core requirements.** PostgreSQL provides one queryable history; SQLite requires no additional database service on hub.
- A durable local outbox remains necessary regardless of the remote store. OpenTelemetry explicitly allows duplicate delivery. [OTLP specification](https://github.com/open-telemetry/opentelemetry-proto/blob/main/docs/specification.md)
- Langfuse’s current deployment calls for 16 GiB RAM. Phoenix supports a single-user SQLite deployment. [Langfuse](https://langfuse.com/self-hosting/deployment/docker-compose.md) · [Phoenix](https://arize.com/docs/phoenix/self-hosting/architecture.md)
- At 52,000–520,000 events/year, an illustrative **10 KiB average event means 0.50–4.96 GiB/year**, before compression, indexes and backups. Actual average size is unknown.
- Several log stores reject delayed events by default.

## Findings per option

### 1. PostgreSQL

One append-only table can hold `event_id` (primary key), machine, episode, actor, timestamp, event type, related event ID and a `jsonb` payload. PostgreSQL supports JSON indexing and conflict handling. Preserve prompts and replies as strings: `jsonb` normalizes JSON structure and rejects `\u0000`. [JSON types](https://www.postgresql.org/docs/18/datatype-json.html) · [INSERT](https://www.postgresql.org/docs/18/sql-insert.html)

Two dependency-free write paths:

- **`psql`**: spawn once per batch; feed CSV through `COPY FROM STDIN` into a temporary staging table, then insert with `ON CONFLICT DO NOTHING`, in one transaction. Enable `ON_ERROR_STOP` and check exit status. [psql](https://www.postgresql.org/docs/18/app-psql.html) · [COPY](https://www.postgresql.org/docs/18/sql-copy.html)
- **PostgREST**: `fetch` POSTs a JSON array to `/events` with `Prefer: resolution=ignore-duplicates`. Adds an HTTP process and connection pool. Requests commit on success by default. [Bulk insertion](https://docs.postgrest.org/en/stable/references/api/tables_views.html) · [Transactions](https://docs.postgrest.org/en/stable/references/transactions.html)

Neither client provides the offline outbox. `pg_dump` produces consistent exports during concurrent use. [Backup](https://www.postgresql.org/docs/18/app-pgdump.html)

### 2. OpenTelemetry

Node can POST OTLP-encoded JSON to a Collector’s `/v1/logs` and `/v1/traces`, normally port 4318. No SDK required. OTLP JSON has prescribed field names, ID and integer encodings. [Receiver](https://github.com/open-telemetry/opentelemetry-collector/tree/main/receiver/otlpreceiver) · [Protocol](https://github.com/open-telemetry/opentelemetry-proto/blob/main/docs/specification.md)

Compact backend candidates:

- **OpenObserve** handles both signals in one deployment.
- **VictoriaLogs + VictoriaTraces** require two binaries for native logs and spans respectively. [Logs](https://docs.victoriametrics.com/victorialogs/data-ingestion/opentelemetry/) · [Traces](https://docs.victoriametrics.com/victoriatraces/data-ingestion/opentelemetry/)

A laptop Collector can persist its sending queue using `file_storage`. Default retry duration is five minutes; queue exhaustion, retry expiry and disk exhaustion can lose data. A hub-only Collector cannot buffer disconnected laptops. [Resiliency](https://opentelemetry.io/docs/collector/resiliency/) · [File storage](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/extension/storage/filestorage)

**GenAI conventions remain Development**, separately published as `v0.1.0`. They define inference spans, operation/provider, requested and returned model, token usage, duration and opt-in input/output messages. A standard monetary-cost attribute was not found. [Release](https://github.com/open-telemetry/semantic-conventions-genai/releases/tag/v0.1.0) · [Inference](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/client-inference.md) · [Attributes](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/registry/spans/gen_ai.client.inference.md)

### 3. Model-trace viewers

- **Langfuse v4.101.0:** web, worker, PostgreSQL, ClickHouse, Redis and S3-compatible storage; optional AI Gateway included in Compose. Receives OTLP/HTTP JSON at `/api/public/otel/v1/traces`. Incoming events go to blob storage before asynchronous processing. [Compose](https://github.com/langfuse/langfuse/blob/v4.101.0/docker-compose.yml) · [Architecture](https://langfuse.com/self-hosting.md) · [Ingestion](https://langfuse.com/integrations/native/opentelemetry.md)
- **Phoenix v23.2.0:** one Python server/container, SQLite by default or PostgreSQL ≥14. Its OTLP endpoint accepts **Protobuf only**. The alternative JSON REST endpoint `/v1/projects/{project_identifier}/spans` rejects batches containing existing span IDs; HTTP 202 means queued, not committed. [Architecture](https://arize.com/docs/phoenix/self-hosting/architecture.md) · [OTLP source](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.2.0/src/phoenix/server/api/routers/v1/traces.py) · [REST source](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.2.0/src/phoenix/server/api/routers/v1/spans.py)
- **MLflow v3.18.2:** tracking server, SQLite and local artifact directory suffice. Four web workers by default; job execution is separately configurable. `/v1/traces` accepts JSON with `x-mlflow-experiment-id`. SQL storage upserts spans. [Hosting](https://mlflow.org/docs/latest/self-hosting.md) · [Server](https://github.com/mlflow/mlflow/blob/v3.18.2/mlflow/server/__init__.py) · [Ingestion](https://github.com/mlflow/mlflow/blob/v3.18.2/mlflow/server/otel_api.py) · [Upserts](https://github.com/mlflow/mlflow/blob/v3.18.2/mlflow/store/tracking/sqlalchemy_store.py)

### 4. Log stores

- **Loki:** default maximum sample age one week; out-of-order cutoff one hour behind the newest entry in a stream. Default line limit 256 KB. [Configuration](https://grafana.com/docs/loki/latest/configure/) · [Cutoff implementation](https://github.com/grafana/loki/blob/v3.7.11/pkg/ingester/stream.go#L442-L444)
- **VictoriaLogs:** seven-day default retention; drops older records. JSONL ingestion skips malformed lines. Maximum record 2 MB. [Retention](https://docs.victoriametrics.com/victorialogs/) · [Ingestion](https://docs.victoriametrics.com/victorialogs/data-ingestion/) · [Limits](https://docs.victoriametrics.com/victorialogs/faq/)
- **OpenObserve:** default `ZO_INGEST_ALLOWED_UPTO=5` hours. JSON batch responses report successful and failed counts. Native OTLP JSON supported. [JSON API](https://openobserve.ai/docs/reference/api/ingestion/logs/json/) · [Traces](https://openobserve.ai/docs/reference/api/ingestion/traces/otlp/)

None documents application-selected unique event keys equivalent to a PostgreSQL primary key.

### 5. Files without a database server

Node 24 includes `node:sqlite` and `sqlite.backup()`; current 24.x documentation marks the module Release Candidate. SQLite can query multiple databases with `ATTACH`. DuckDB reads JSONL file globs directly. [Node](https://nodejs.org/docs/latest-v24.x/api/sqlite.html) · [ATTACH](https://sqlite.org/lang_attach.html) · [DuckDB](https://duckdb.org/docs/2.0/data/json/loading_json.html)

- **rsync:** transfer completed snapshots or immutable JSONL segments over SSH. `--fsync` flushes received files. Never copy a live SQLite database without its transactional state. [rsync](https://download.samba.org/pub/rsync/rsync.1) · [SQLite backup](https://sqlite.org/backup.html)
- **Litestream:** background incremental WAL replication to SFTP, with retry backoff. Restore each replica for querying. [SFTP](https://litestream.io/guides/sftp/) · [Retry implementation](https://github.com/benbjohnson/litestream/blob/v0.5.19/replica.go) · [Restore](https://litestream.io/reference/restore/)
- **restic:** scheduled snapshots over SFTP; restore before querying. [Backup](https://restic.readthedocs.io/en/stable/040_backup.html) · [Restore](https://restic.readthedocs.io/en/stable/050_restore.html)

## Comparison table

NixOS names below omit `services.`. **NF** = not found. Memory figures distinguish configuration defaults from requirements; none is measured idle usage on hub. Package and licence evidence: [Nix sources](#sources).

| Option | Runtime and documented memory | nixpkgs package / NixOS module | Write, viewing and querying | Backup | Licence |
|---|---|---|---|---|---|
| PostgreSQL | Server, background workers, process per connection; [128 MB default shared buffers](https://www.postgresql.org/docs/18/runtime-config-resource.html), plus other memory | `postgresql` / `postgresql`, `postgresqlBackup` | `psql`; SQL, JSONB, joins | Dump → restic | PostgreSQL |
| PostgREST | Additional [HTTP connection pool](https://docs.postgrest.org/en/stable/references/connection_pool.html); RAM NF | `postgrest` / `postgrest` | JSON HTTP; filters, SQL views | Same database | MIT |
| OTel Collector | One agent or gateway; [512 MiB example limit](https://github.com/open-telemetry/opentelemetry-helm-charts/blob/main/charts/opentelemetry-collector/values.yaml), not minimum | `opentelemetry-collector`, `opentelemetry-collector-contrib` / `opentelemetry-collector` | OTLP HTTP; no historical viewer | Backend; persist queue separately | Apache-2.0 |
| Langfuse | Seven Compose services; [4 cores, 16 GiB RAM, 100 GiB disk](https://langfuse.com/self-hosting/deployment/docker-compose.md) | Server NF / NF | HTTP; trace trees, prompts, costs, evaluations | [ClickHouse, PostgreSQL, blobs](https://langfuse.com/self-hosting/configuration/backups.md) | [MIT core; separate EE](https://github.com/langfuse/langfuse/blob/v4.101.0/LICENSE) |
| Phoenix | Server + embedded SQLite; [Helm requests 1 GiB, limits 2 GiB](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.2.0/helm/values.yaml) | NF / NF | JSON REST; [sessions, cost, annotations](https://github.com/Arize-ai/phoenix/tree/arize-phoenix-v23.2.0) | SQLite snapshot or PostgreSQL dump | [Elastic 2.0](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.2.0/LICENSE) |
| MLflow | Python server/workers; RAM NF | `python3Packages.mlflow` / NF | OTLP JSON; [trace UI](https://mlflow.org/docs/latest/genai/tracing/opentelemetry/ingest.md) | SQLite snapshot + artifacts | Apache-2.0 |
| Loki | [One binary](https://grafana.com/docs/loki/latest/get-started/deployment-modes/); [single-node RAM NF](https://grafana.com/docs/loki/latest/setup/size/) | `grafana-loki` / `loki` | [JSON push](https://grafana.com/docs/loki/latest/reference/loki-http-api/); LogQL, optional Grafana | Stopped [filesystem store](https://grafana.com/docs/loki/latest/operations/storage/filesystem/) including WAL | AGPL-3.0; Apache components |
| VictoriaLogs | One binary; [60% default cache allowance, 50% free RAM advised](https://docs.victoriametrics.com/victorialogs/) | `victorialogs` / `victorialogs` | `/insert/jsonline`; LogsQL, built-in UI | Partition snapshots → restic | Apache-2.0 |
| VictoriaTraces | One binary; [60% default cache allowance](https://docs.victoriametrics.com/victoriatraces/), not allocation | `victoriatraces` / `victoriatraces` | OTLP; Jaeger-compatible queries | Consistent disk snapshot | Apache-2.0 |
| OpenObserve | [One binary + SQLite/local disk](https://openobserve.ai/docs/architecture/); RAM NF | `openobserve` / NF | `_json` or OTLP; [SQL, dashboards, waterfalls](https://github.com/openobserve/openobserve/tree/v1.2.0) | Quiesced data directory | AGPL-3.0+ |
| SQLite / JSONL | No resident hub process; SQLite [~2 MB suggested page cache](https://sqlite.org/pragma.html#pragma_cache_size) | `sqlite`, `duckdb` / NF | Built-in Node APIs; SQL over collected files | Closed files or online snapshot | [SQLite public domain](https://sqlite.org/copyright.html); DuckDB MIT |
| rsync / restic | Scheduled commands; RAM NF | `rsync`, `restic` / `rsync.jobs`, `restic.backups` | Offline copies await next successful run | Files / versioned snapshots | GPL-3.0+ / BSD-2-Clause |
| Litestream | Laptop daemon + SFTP; RAM NF | `litestream` / `litestream` | Incremental asynchronous replication | Replica → restore | Apache-2.0 |

## The forwarding pattern

The [transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) combines durable local recording with at-least-once delivery and idempotent consumption.

1. Assign an immutable event ID and machine-local sequence number before writing.
2. Commit event and pending-delivery state together under [`$XDG_STATE_HOME`](https://specifications.freedesktop.org/basedir/latest/). SQLite WAL with [`synchronous=FULL`](https://sqlite.org/pragma.html#pragma_synchronous) provides power-loss durability.
3. Send bounded batches with deadlines and backoff. Retain pending records across restarts. Surface rejected records and disk exhaustion.
4. Acknowledge only after remote commit. Retry uncertain outcomes with identical IDs. PostgreSQL’s unique constraint makes replay harmless.
5. Retain local history for reconciliation after restoring an older server backup.

OTLP permits duplicates and HTTP 200 partial success; clients must not retry a partially successful request wholesale. [Specification](https://github.com/open-telemetry/opentelemetry-proto/blob/main/docs/specification.md)

File replication instead uses one namespace per machine, immutable segment names and stable event IDs. Repeated transfers replace or skip the same files.

Neither design protects the sole offline copy from laptop destruction. An independently written episode file and SQLite outbox also lack a shared atomic transaction.

## Recommendation

**Use local SQLite as the durable event ledger and forward batches through `psql` to PostgreSQL on hub.** Enable `services.postgresqlBackup` before nightly restic. No PostgREST, Collector or additional viewer initially.

This provides centralized SQL, explicit deduplication, offline operation and one new server service. Record model-call IDs, suggestion IDs, correction links and asset paths alongside the original text.

If even PostgreSQL’s measured memory cost proves excessive, retain the same local schema and rsync consistent per-machine snapshots instead. Phoenix is the optional secondary viewer, not the authoritative ledger.

## Sources

All linked primary sources fetched **2026-12-19 UTC**. Workload and hardware assumptions come from the supplied brief.

Nix verification used the repository’s pinned [nixpkgs revision `81aaf405`](https://github.com/NixOS/nixpkgs/tree/81aaf405385a4a2b475fa9983647adf5e057f87b), its [NixOS module list](https://github.com/NixOS/nixpkgs/blob/81aaf405385a4a2b475fa9983647adf5e057f87b/nixos/modules/module-list.nix), [package definitions](https://github.com/NixOS/nixpkgs/tree/81aaf405385a4a2b475fa9983647adf5e057f87b/pkgs) and [MLflow package](https://github.com/NixOS/nixpkgs/blob/81aaf405385a4a2b475fa9983647adf5e057f87b/pkgs/development/python-modules/mlflow/default.nix).

Local `nix-instantiate --eval --strict` returned PostgreSQL 18.7, PostgREST 16.4, Collector 0.166.0, Loki 3.7.10, VictoriaLogs 1.55.0, VictoriaTraces 0.13.0, OpenObserve 1.2.0, MLflow 3.18.0, Litestream 0.5.19, SQLite 3.54.0, DuckDB 1.5.5, rsync 3.5.2 and restic 0.20.0. Langfuse and Arize Phoenix server attributes returned `false`.

## Not verified

- **UNVERIFIED:** actual idle/peak RAM, electricity cost and backup growth on hub; no workload benchmark performed.
- **UNVERIFIED:** vendor-supported cold-backup procedures for Loki and OpenObserve; the table gives conservative filesystem approaches.
- **UNVERIFIED:** unlimited offline retention by Litestream or end-to-end exactly-once delivery by any telemetry backend.
- Hub’s own flake revision was not supplied; package availability above applies to yarpod’s pin.
