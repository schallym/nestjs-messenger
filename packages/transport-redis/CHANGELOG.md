# @schally/nestjs-messenger-transport-redis

## [1.2.3](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v1.2.2...nestjs-messenger-transport-redis-v1.2.3) (2026-12-21)


### Bug Fixes

* **deps:** bump ioredis from 6.1.1 to 6.2.0 ([#117](https://github.com/schallym/nestjs-messenger/issues/117)) ([d295f75](https://github.com/schallym/nestjs-messenger/commit/d295f754d9eb25dd0ae7d7c54028e1766e668f91))

## [1.2.2](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v1.2.1...nestjs-messenger-transport-redis-v1.2.2) (2026-12-15)


### Bug Fixes

* **deps:** bump ioredis from 5.11.1 to 6.1.1 ([#109](https://github.com/schallym/nestjs-messenger/issues/109)) ([4cbab6e](https://github.com/schallym/nestjs-messenger/commit/4cbab6e03da2b719e3da56749664d71c6075865e))

## [1.2.1](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v1.2.0...nestjs-messenger-transport-redis-v1.2.1) (2026-11-03)


### Bug Fixes

* **deps:** bump tslib from 2.8.1 to 2.9.1 ([#94](https://github.com/schallym/nestjs-messenger/issues/94)) ([31981a6](https://github.com/schallym/nestjs-messenger/commit/31981a68d7bbb85d7ab057fa1b5450cba5cd8bfe))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 1.2.1
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^1.2.1

## [1.2.0](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v1.1.0...nestjs-messenger-transport-redis-v1.2.0) (2026-09-08)


### Features

* **deps:** support NestJS 12 ([#71](https://github.com/schallym/nestjs-messenger/issues/71)) ([dd7bdb0](https://github.com/schallym/nestjs-messenger/commit/dd7bdb073e673b15dcde28a7a4ab102f19cfe067))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 1.2.0
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^1.2.0

## [1.1.0](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v1.0.0...nestjs-messenger-transport-redis-v1.1.0) (2026-06-10)


### Features

* add SQL transport for PostgreSQL and MySQL with raw SQL support ([#28](https://github.com/schallym/nestjs-messenger/issues/28)) ([bf52f70](https://github.com/schallym/nestjs-messenger/commit/bf52f70826f589362f0db467ebef76707f48ae40))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 1.1.0
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^1.1.0

## [1.0.0](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v0.1.3...nestjs-messenger-transport-redis-v1.0.0) (2026-06-04)


### ⚠ BREAKING CHANGES

* up versions to 1.0.0

### Features

* up versions to 1.0.0 ([d51a578](https://github.com/schallym/nestjs-messenger/commit/d51a578c669a41efc7b19a3081d2a70b8b9de082))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 1.0.0
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^1.0.0

## [0.1.3](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v0.1.2...nestjs-messenger-transport-redis-v0.1.3) (2026-06-01)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 0.1.3
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^0.1.3

## [0.1.2](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v0.1.1...nestjs-messenger-transport-redis-v0.1.2) (2026-06-01)


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 0.1.2
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^0.1.2

## [0.1.1](https://github.com/schallym/nestjs-messenger/compare/nestjs-messenger-transport-redis-v0.1.0...nestjs-messenger-transport-redis-v0.1.1) (2026-06-01)


### Bug Fixes

* add contributor acknowledgment to README ([16485ef](https://github.com/schallym/nestjs-messenger/commit/16485ef2a5f8d4652a8d2b605750859773ba5ac4))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * @schally/nestjs-messenger bumped to 0.1.1
  * peerDependencies
    * @schally/nestjs-messenger bumped from ^0.1.0 to ^0.1.1

## 0.1.0

### Minor Changes

- Initial public release — v0.1.0. The reference Redis transport for
  `@schally/nestjs-messenger`, built **directly on Redis Streams** (`XADD` /
  `XREADGROUP` / `XACK` / `XAUTOCLAIM`) via `ioredis` — **not** BullMQ (see ADR-003).
  Supports DSN parsing, delayed delivery (a sorted-set buffer drained each poll), a
  stalled-message reaper, poison-message handling, and the failure-inspection
  capabilities (`list` / `find`, with ack-deletes). Validated against the shared
  12-scenario transport conformance suite run against a real Redis. Requires
  `@schally/nestjs-messenger@^0.1.0` (peer dependency).
