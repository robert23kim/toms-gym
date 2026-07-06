# Task 1.1 + 1.2 Report — mp4Stream.ts

## What I implemented

New file `frontend/src/lib/mp4Stream.ts` with two pure, DOM-free (beyond `File`/`Blob`) primitives:

1. **`createChunkFeeder(file, mp4file, chunkSize = DEFAULT_CHUNK_SIZE)`** — feeds `file` to
   `mp4file.appendBuffer()` in `chunkSize`-byte chunks (default 8 MiB, matching `CHUNK_SIZE` in
   `resumableUpload.ts`). Each chunk is tagged with `fileStart`. After every `appendBuffer` call
   the feeder reads its *next chunk from whatever offset `appendBuffer` returned* — it does not
   march linearly — so it naturally follows mp4box's seek jumps for `moov`-at-end iPhone files.
   Exposes `pause()`/`resume()` (pause takes effect after the in-flight append completes;
   resume continues from wherever mp4box last asked) and a `done: Promise<void>` that resolves
   after `mp4file.flush()` runs at EOF, or rejects if a chunk read fails.

2. **`AsyncSampleQueue`** — bounded queue between `onSamples` and a consumer. `push(samples)`
   enqueues (or resolves a pending `pull()` directly, one sample at a time); `pull()` returns
   the next sample or `null` once `close()`d and drained, and rejects with whatever `fail(err)`
   was given once the queue itself is empty (already-queued samples still drain first). High
   water is 100 (strictly above trips `onHighWater` once, edge-triggered), low water is 25 (at
   or below trips `onLowWater` once). `release(sampleNumber)` tracks the highest *contiguous*
   released sample number and returns it only when it advances (or `null` on a gap) — the
   monotonically increasing cursor task 1.3 will pass to `mp4file.releaseUsedSamples`.

Also declared in `mp4Stream.ts`: `Mp4File`, `Mp4Sample` (extended with a `number` field for
release accounting), `Mp4VideoTrackInfo`, `Mp4FileInfo`, `Mp4BoxBufferCtor` — self-contained
copies of the structural types in `videoCompress.ts`, not imports. `videoCompress.ts` is
**untouched** (confirmed via `git diff --stat` — zero changes); I judged duplicating these small
structural interfaces was lower-risk than doing a type-only refactor of a file with a delicate
demux/encode pipeline, per the brief's "your call" latitude. `Mp4File.getTrackById` returns
`unknown` here since this module never needs `Mp4Trak`/avcC details — only `videoCompress.ts`'s
decoder-description extraction does.

## Testing

New file `frontend/src/lib/__tests__/mp4Stream.test.ts`, 11 tests, `Mp4File` fully mocked (no
real mp4box).

### RED

```
$ npm test -- mp4Stream
Cannot find module '../mp4Stream' from 'src/lib/__tests__/mp4Stream.test.ts'
Tests: 0 total (suite failed to even load)
```//
Expected: the module didn't exist yet.

### GREEN

```
$ npm test -- mp4Stream
 PASS  src/lib/__tests__/mp4Stream.test.ts
  createChunkFeeder
    ✓ issues slices at mp4box-requested offsets, including a moov-at-end jump
    ✓ total bytes appended equals file size on a linear read
    ✓ pause() stops further appends until resume()
    ✓ rejects the completion promise on a read error
  AsyncSampleQueue
    ✓ invokes onHighWater above 100 queued samples and onLowWater at/below 25
    ✓ release() reports the highest contiguous released sample number, monotonically increasing
    ✓ release() withholds advance until a gap is filled, then catches up contiguously
    ✓ pull() returns queued samples in order before waiting
    ✓ a queue closed without ever pushing samples resolves a pending pull() with null
    ✓ fail() rejects a pending pull()
    ✓ fail() lets already-queued samples drain before later pulls reject

Tests: 11 passed, 11 total
```

`npx tsc --noEmit` — clean, no output.

One environment wrinkle: jsdom's `Blob` doesn't implement `arrayBuffer()` (real browsers all
do — this is what WebCodecs itself requires), so the test file polyfills it via `FileReader` in
a scoped `beforeAll`. Production code just calls `file.slice(...).arrayBuffer()`, the standard
modern API, unchanged.

## Test design notes (per brief's required coverage)

- **Jump offsets** — mock `appendBuffer` scripted to return `[60, 30, 90]` on a 90-byte file
  fed in 30-byte requests: reads `[0,30)`, jumps to `60` (`moov` at end), jumps back to `30`
  (the skipped mdat body), then `90` (done). Asserts the actual request order `[0, 60, 30]`
  (proving it's not linear) and that summed chunk lengths equal `file.size`.
- **Total bytes == file size** — separate simpler linear-echo mock (`10, 10, 5` over a 25-byte
  file), confirms the partial final chunk is sized correctly and nothing is double-read.
- **Pause/resume** — the mock `appendBuffer` calls `feeder.pause()` synchronously on its 2nd
  invocation; test waits 10ms (real timer, since the FileReader-based `arrayBuffer()` polyfill
  runs on the macrotask queue, not microtasks) and asserts no 3rd call happened, then resumes and
  asserts it runs to completion (5 calls for 50 bytes / 10-byte chunks).
- **Read-error rejection** — monkey-patches `Blob.prototype.slice` output's `arrayBuffer()` to
  reject; asserts `feeder.done` rejects with that error.
- **High/low water** — pushes 101 samples in one batch (`onHighWater` fires exactly once, not
  per-sample), drains via `pull()` down to exactly 25 remaining and asserts `onLowWater` fires
  exactly once, not before.
- **Release monotonicity** — both the happy path (`release(0),(1),(2)` → `0,1,2`) and the gap
  case (`release(2)` → `null`, then `release(0)` → `0`, then `release(1)` → `2`, catching up
  across the filled gap in one call).
- **Empty close / fail** — a queue that's `close()`d having never received samples resolves a
  pending `pull()` to `null` (preserves videoCompress's "no video samples extracted" fallback
  semantics for task 1.3); a queue that's `fail()`d rejects a pending pull, but lets
  already-queued samples drain first before later pulls start rejecting.

## Self-review

- Completeness: every brief requirement has a corresponding test and implementation path.
- No overbuilding: didn't add an injectable `MP4BoxBufferCtor` parameter to the feeder (real
  mp4box's `MP4BoxBuffer.fromArrayBuffer` isn't needed here — the feeder just tags a plain
  `ArrayBuffer` with `fileStart`, which is exactly what that constructor's contract requires and
  keeps this module import-free of the `mp4box` package). Task 1.3 can swap this later if it
  ever matters.
- No `any`/`object`/`Function` types anywhere in the new file or its tests.
- Verified `videoCompress.ts` has zero diff (`git status --short` shows only the two new files).

## Concern worth flagging for task 1.3

`AsyncSampleQueue.push()` doesn't guard against being called after `close()`/`fail()` — it would
still enqueue. This never happens in the intended wiring (mp4box's `onSamples` stops firing once
the feeder calls `flush()` and the consumer closes the queue), so I left it as the primitives'
documented contract rather than adding defensive code with no test driving it. Worth a note if
task 1.3's wiring ever calls `close()` before the feeder's `done` settles.

**Update:** this concern was raised in review and fixed — see "Post-review fixes" below.

## Post-review fixes

The team lead's reviewer flagged 2 Important + 2 Minor items. All four addressed in the same
files, follow-up commit:

1. **IMPORTANT — de-duplicated mp4box interfaces.** `videoCompress.ts` now imports `Mp4File`,
   `Mp4Sample`, `Mp4VideoTrackInfo`, `Mp4FileInfo`, `Mp4BoxBufferCtor`, `Mp4DataStream`, `Mp4Trak`
   from `./mp4Stream` instead of declaring its own copies (the old lines 183-244 are gone).
   `Mp4StsdEntry` moved into `mp4Stream.ts` too since `Mp4Trak` depends on it, but isn't imported
   back into `videoCompress.ts` (it's only referenced structurally through `Mp4Trak`, never named
   directly there). `Mp4File.getTrackById`'s return type changed from `unknown` back to
   `Mp4Trak | undefined` to match what `videoCompress.ts`'s `extractDecoderDescription` needs —
   type-only change, no runtime behavior touched, `Mp4BoxModule`/`MP4BOX_BIG_ENDIAN`/the dynamic
   `import("mp4box")` plumbing stayed in `videoCompress.ts` since that's specific to its own
   pipeline, not needed by the pure `mp4Stream.ts` primitives.

2. **IMPORTANT — single-slot `pendingPull` replaced with a FIFO array (`pendingPulls`).** A
   second overlapping `pull()` no longer silently drops the first caller's resolver; `push()`,
   `close()`, and `fail()` now all drain the array in order. New test: "overlapping pull() calls
   are each served in FIFO order, not dropped" — two `pull()`s issued before any `push()`,
   resolved by two separate `push()` calls, asserts each promise resolves to the matching sample
   in order.

3. **MINOR — `Mp4BoxBufferCtor` unused-export.** Resolved by item 1: `videoCompress.ts`'s
   `Mp4BoxModule.MP4BoxBuffer: Mp4BoxBufferCtor` now imports it, so it's genuinely used. No
   removal needed.

4. **MINOR — `push()` after `close()`/`fail()` no longer enqueues a phantom sample.** `push()`
   is now a no-op once `closed` is true. Two new tests: "push() after close() is a no-op" and
   "push() after fail() is a no-op", both asserting `pull()` still resolves/rejects correctly
   with no leaked sample.

### Verification

```
$ npx tsc --noEmit
(clean, no output)

$ npm test -- mp4Stream videoCompress
PASS src/lib/__tests__/mp4Stream.test.ts
PASS src/lib/__tests__/videoCompress.test.ts
Tests: 18 passed, 18 total

$ npm test
Test Suites: 33 passed, 33 total
Tests:       215 passed, 215 total
```

Full suite run to confirm the `videoCompress.ts` type-import change caused no regressions
anywhere else in the frontend.
