# ADR-004: Durable Queue and Task Dispatch

- **Status:** Accepted for MVP
- **Date:** 2026-12-05
- **Owner:** Forge Backend Architecture

## Context
Objective execution takes longer than an HTTP request. Forge must survive worker restarts, prevent duplicate concurrent execution, and stay within an initial ~USD 100 budget without introducing Redis, Kafka, or SQS prematurely.

## Decision
Use a **MongoDB-backed durable task/job dispatch collection (`jobQueue`)** with atomic `findOneAndUpdate` lease acquisition (`lockedBy`, `leaseExpiresAt`, `idempotencyKey`, `attempt`, `maxAttempts`), wrapped behind a `JobDispatcher` interface in the TypeScript API.

## Alternatives Considered
- **BullMQ + Redis:** Requires managing a Redis instance, increasing infrastructure cost and operational surface.
- **AWS SQS:** Good for cloud production, but adds local dev friction (LocalStack) and is easy to swap in later behind `JobDispatcher`.

## Consequences
- Zero extra infrastructure beyond MongoDB Atlas (already required).
- Supports lease expiration recovery if a worker crashes mid-execution.
- Throughput is bounded by MongoDB polling/change-stream cadence, which is ample for MVP procurement workloads (~seconds-to-minutes per objective).
- Limitation: Not suitable for high-frequency sub-second messaging; replace with SQS/BullMQ behind `JobDispatcher` when needed.
