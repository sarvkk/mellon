import { z } from "zod";
import type { HarnessTurn } from "@/lib/acp/protocol";

export const studyPackConceptSchema = z.object({
  label: z.string().trim().min(1).max(80),
  summary: z.string().trim().max(220).default(""),
  prompt: z.string().trim().max(280).optional(),
});

export const studyPackEdgeSchema = z.object({
  from: z.string().trim().min(1).max(80),
  to: z.string().trim().min(1).max(80),
  relation: z.enum(["prerequisite", "relates_to", "part_of", "contrasts_with"]).default("prerequisite"),
});

export const studyPackSurvivalSpecSchema = z.object({
  primitives: z.array(z.string().trim().min(1).max(200)).min(1).max(6),
  invariants: z.array(z.string().trim().min(1).max(200)).min(1).max(6),
  adversaryPowers: z.array(z.string().trim().min(1).max(200)).min(1).max(6),
});

export const studyPackRefereeSchema = z.object({
  language: z.enum(["javascript", "typescript", "python"]).default("javascript"),
  starterCode: z.string().max(12_000),
  harnessCode: z.string().max(16_000),
  entryFn: z.string().trim().min(1).max(64).optional(),
  hints: z.array(z.string().trim().min(1).max(320)).max(4).optional(),
  noHints: z.boolean().optional(),
  hintsUnlockAfter: z.number().int().min(1).max(10).optional(),
});

export const mellonStudyPackSchema = z.object({
  version: z.literal(1).default(1),
  id: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9-_]*$/i),
  title: z.string().trim().min(1).max(120),
  tagline: z.string().trim().min(1).max(220),
  kind: z.enum(["crucible", "roadmap", "onboarding"]).default("crucible"),
  mode: z.enum(["explain", "plan", "feynman", "quiz", "code", "crucible"]).default("crucible"),
  difficulty: z.enum(["starter", "practitioner", "deep", "research"]).default("deep"),
  quarantineMode: z.enum(["blind", "zero-black-box"]).optional(),
  estimatedMinutes: z.number().int().min(5).max(180).optional(),
  author: z.string().trim().max(80).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
  survivalSpec: studyPackSurvivalSpecSchema.optional(),
  starterPrompt: z.string().trim().min(10).max(4000),
  concepts: z.array(studyPackConceptSchema).max(16).default([]),
  edges: z.array(studyPackEdgeSchema).max(24).default([]),
  referee: studyPackRefereeSchema.optional(),
});

export type MellonStudyPack = z.infer<typeof mellonStudyPackSchema>;

export const BUILT_IN_STUDY_PACKS: MellonStudyPack[] = [
  {
    version: 1, id: "starter-bus", title: "Will everyone fit?",
    tagline: "Fix a bus ticket check. Predict what happens when the last seat is taken.",
    kind: "onboarding", mode: "code", difficulty: "starter", estimatedMinutes: 5,
    tags: ["boundaries", "javascript"], concepts: [], edges: [],
    survivalSpec: {
      primitives: ["A bus has 12 seats. You know how many are taken and the size of the next group."],
      invariants: ["Accept a group if everyone can sit, including an exact fit."],
      adversaryPowers: ["A group can arrive when just one seat is left."],
    },
    starterPrompt: "Give me a bus with 12 seats. Ask me to predict whether three people can board when nine are seated, then write a boundary check. Wait for my attempt before feedback.",
    referee: {
      language: "javascript",
      starterCode: "function canBoard(taken, group) {\n  return taken + group < 12;\n}",
      harnessCode: `return [[7, 2, true], [9, 3, true], [11, 2, false]].map(([taken, group, expected]) => {
  const actual = canBoard(taken, group);
  return { name: taken + " seated, " + group + " boarding", passed: actual === expected,
    detail: "Expected " + expected + ", got " + actual };
});`,
      hints: ["How many seats remain when nine are taken?", "Should equality count as a fit?"],
    },
  },
  {
    version: 1, id: "starter-receipt", title: "Check a grocery receipt",
    tagline: "Find the missing item in a running total. Try an empty basket and a single purchase.",
    kind: "onboarding", mode: "code", difficulty: "starter", estimatedMinutes: 8,
    tags: ["loops", "javascript"], concepts: [], edges: [],
    survivalSpec: {
      primitives: ["Each entry is a price in cents."],
      invariants: ["Count every purchase once. An empty basket costs zero."],
      adversaryPowers: ["Items can have identical prices."],
    },
    starterPrompt: "Ask me to trace a loop that sums a receipt starting at index 1. Let me find a small failing basket before offering a hint. Then ask me to apply the fix to step counts.",
    referee: {
      language: "javascript",
      starterCode: "function total(prices) {\n  let sum = 0;\n  for (let i = 1; i < prices.length; i++) sum += prices[i];\n  return sum;\n}",
      harnessCode: `return [[[], 0], [[85], 85], [[25, 25, 50], 100]].map(([prices, expected]) => {
  const name = JSON.stringify(prices);
  const actual = total(prices);
  return { name, passed: actual === expected, detail: "Expected " + expected + " cents, got " + actual };
});`,
      hints: ["Trace the loop for one price.", "Which array index contains the first price?"],
    },
  },
  {
    version: 1,
    id: "crucible-raft-consensus",
    title: "Blind Crucible: Replicated State Log",
    tagline: "Reinvent leader election, monotonic epochs, and safe commit rules from raw crash-stop nodes.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "deep",
    quarantineMode: "blind",
    estimatedMinutes: 25,
    author: "Mellon Core",
    tags: ["distributed-systems", "consensus", "blind"],
    survivalSpec: {
      primitives: [
        "5 crash-stop nodes with local append-only logs and durable integer registers",
        "Unreliable async RPCs (dropped, duplicated, reordered, arbitrarily delayed)",
        "Randomized local timers with no synchronized global clock",
      ],
      invariants: [
        "Agreement: no two nodes ever commit different values at the same log index",
        "Durability: once a client receives OK, the entry survives any 2 node crashes",
        "Liveness: when a majority can talk, a leader emerges and commits new writes",
      ],
      adversaryPowers: [
        "Partition any minority (including a stale leader) at any microsecond",
        "Pause a leader right after writing to 2 followers, then heal after a new leader takes over",
        "Delay an old leader's RPCs until two elections later",
      ],
    },
    starterPrompt:
      "/crucible Start a BLIND crucible for the Replicated State Log problem. Withhold the canonical algorithm name until Phase 3. Use a 5-node cluster with crash-stop faults, unreliable async RPCs, and local randomized timers. State the survival spec cleanly and ask me for v0.",
    concepts: [
      {
        label: "Quorum Intersection",
        summary: "Any two majorities share at least one node that carries the newest committed state.",
        prompt: "In a 5-node cluster, why does requiring 3 votes for election and 3 acks for commit guarantee overlap?",
      },
      {
        label: "Term Monotonicity",
        summary: "Monotonically increasing logical epochs fence off partitioned zombie leaders.",
        prompt: "What happens if a partitioned old leader wakes up without monotonic term numbers?",
      },
      {
        label: "Current-Term Commit Rule",
        summary: "A leader only commits entries from prior terms indirectly by committing an entry from its own term.",
        prompt: "Why is it unsafe for a new leader to immediately mark an entry from a previous term committed just because it sits on 3/5 nodes?",
      },
    ],
    edges: [
      { from: "Quorum Intersection", to: "Term Monotonicity", relation: "prerequisite" },
      { from: "Term Monotonicity", to: "Current-Term Commit Rule", relation: "prerequisite" },
    ],
  },
  {
    version: 1,
    id: "crucible-flash-attention",
    title: "Zero-Black-Box: Tiled SRAM Attention",
    tagline: "Derive IO-aware exact attention with online softmax rescaling under an SRAM ceiling.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "research",
    quarantineMode: "zero-black-box",
    estimatedMinutes: 30,
    author: "Mellon Core",
    tags: ["ml-systems", "gpu", "attention"],
    survivalSpec: {
      primitives: [
        "Slow large HBM holding Q, K, V of shape (N, d) where N=65536, d=128",
        "Fast tiny on-chip SRAM holding only O(B*d) floats (cannot materialize the N×N matrix)",
        "Exact floating-point matmul, max, exp, and running accumulators",
      ],
      invariants: [
        "Exactness: output equals softmax(QK^T / sqrt(d))V up to floating-point rounding",
        "Memory ceiling: peak HBM allocation is O(N*d), strictly never O(N^2)",
        "Numerical stability: no exp overflow even when dot products reach +500",
      ],
      adversaryPowers: [
        "Inject a single +1000 outlier score in the final K tile after earlier tiles already accumulated",
        "Reject any solution that writes intermediate attention weights back to HBM",
      ],
    },
    starterPrompt:
      "/crucible Start a ZERO-BLACK-BOX crucible on FlashAttention. Ban unpaid abstractions like 'just use online softmax' until I explicitly derive the running max, denominator, and output rescaling equations under an O(N*d) HBM ceiling. Publish the survival spec and call for v0.",
    concepts: [
      {
        label: "Safe Softmax Shifting",
        summary: "Subtracting row-wise max before exp prevents overflow without changing probabilities.",
        prompt: "Why does subtracting a constant c from every logit leave softmax identical, and what choice of c avoids overflow?",
      },
      {
        label: "Online Softmax Rescaling",
        summary: "Maintain running (m, l, O) and multiply old accumulators by exp(m_old - m_new) when a new tile raises the max.",
        prompt: "When tile j discovers a larger maximum m_new > m_old, what exact correction factor rescales the previously accumulated denominator and output?",
      },
      {
        label: "HBM IO-Awareness",
        summary: "Fusing QK^T, softmax, and V matmul in SRAM avoids materializing O(N^2) matrices in slow HBM.",
        prompt: "Why is standard attention memory-bandwidth bound rather than FLOP bound for long sequences?",
      },
    ],
    edges: [
      { from: "Safe Softmax Shifting", to: "Online Softmax Rescaling", relation: "prerequisite" },
      { from: "Online Softmax Rescaling", to: "HBM IO-Awareness", relation: "prerequisite" },
    ],
    referee: {
      language: "python",
      entryFn: "tiled_attention",
      hints: [
        "Track a running row maximum `m` initialized to `-math.inf` alongside your running denominator `l` and output vector `acc`.",
        "When a new tile produces a larger max `m_new = max(m, tile_max)`, multiply the previously accumulated `l` and `acc` by `exp(m - m_new)` before adding the new tile's shifted weights `exp(score - m_new)`.",
        "Guard the very first tile (`m == -math.inf`) with `alpha = 0.0` so `exp(-inf - m_new)` doesn't misbehave when all scores are strongly negative.",
      ],
      starterCode: `import math

def tiled_attention(Q, K, V, block_size=2):
    """Compute exact softmax(Q @ K.T / sqrt(d)) @ V tile-by-tile over K/V.
    Do not materialize the full N x N attention matrix.
    """
    d = len(Q[0])
    scale = 1.0 / math.sqrt(d)
    out = []
    for q in Q:
        # v0: naive unshifted tiled accumulator — overflows on +1000 outliers
        # and divides by zero on -1000 scores. Replace with online softmax rescaling.
        denom = 0.0
        acc = [0.0] * d
        for start in range(0, len(K), block_size):
            for k, v in zip(K[start:start + block_size], V[start:start + block_size]):
                score = sum(qi * ki for qi, ki in zip(q, k)) * scale
                w = math.exp(score)
                denom += w
                for j in range(d):
                    acc[j] += w * v[j]
        out.append([x / denom for x in acc])
    return out`,
      harnessCode: `import math

def _reference_attention(Q, K, V):
    d = len(Q[0])
    scale = 1.0 / math.sqrt(d)
    out = []
    for q in Q:
        scores = [sum(qi * ki for qi, ki in zip(q, k)) * scale for k in K]
        m = max(scores)
        exps = [math.exp(s - m) for s in scores]
        denom = sum(exps)
        row = [0.0] * d
        for w, v in zip(exps, V):
            p = w / denom
            for j in range(d):
                row[j] += p * v[j]
        out.append(row)
    return out

def _max_abs_err(a, b):
    return max(abs(x - y) for ra, rb in zip(a, b) for x, y in zip(ra, rb))

results = []

# Test 1: benign multi-tile exactness
Q1 = [[1.0, 0.5], [-0.5, 1.0], [0.2, -0.8], [0.7, 0.3]]
K1 = [[0.5, 1.0], [1.0, -0.5], [-0.4, 0.9], [0.3, 0.2]]
V1 = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0], [7.0, 8.0]]
try:
    got1 = tiled_attention(Q1, K1, V1, block_size=2)
    ref1 = _reference_attention(Q1, K1, V1)
    err1 = _max_abs_err(got1, ref1)
    results.append({
        "name": "Exactness on benign multi-tile input",
        "passed": err1 < 1e-5,
        "detail": f"max_abs_err={err1:.2e} (tolerance 1e-5)",
    })
except Exception as exc:
    results.append({
        "name": "Exactness on benign multi-tile input",
        "passed": False,
        "detail": f"Raised {type(exc).__name__}: {exc}",
    })

# Test 2: +1000 outlier score in the final K tile after earlier tiles accumulated
Q2 = [[1.0, 1.0], [1.0, 0.0]]
K2 = [[1.0, 0.0], [0.0, 1.0], [1000.0, 1000.0], [1000.0, 999.0]]
V2 = [[1.0, 0.0], [0.0, 1.0], [10.0, 20.0], [30.0, 40.0]]
try:
    got2 = tiled_attention(Q2, K2, V2, block_size=2)
    ref2 = _reference_attention(Q2, K2, V2)
    err2 = _max_abs_err(got2, ref2)
    results.append({
        "name": "Survives +1000 outlier in final K tile",
        "passed": math.isfinite(err2) and err2 < 1e-5,
        "detail": f"max_abs_err={err2:.2e} after late tile max jump",
    })
except Exception as exc:
    results.append({
        "name": "Survives +1000 outlier in final K tile",
        "passed": False,
        "detail": f"Raised {type(exc).__name__}: {exc}",
    })

# Test 3: all strongly negative scores (-1000 underflow guard)
Q3 = [[1.0, 1.0]]
K3 = [[-1000.0, -1000.0], [-1001.0, -1000.0], [-999.0, -1000.0]]
V3 = [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]]
try:
    got3 = tiled_attention(Q3, K3, V3, block_size=2)
    ref3 = _reference_attention(Q3, K3, V3)
    err3 = _max_abs_err(got3, ref3)
    results.append({
        "name": "Survives -1000 underflow regime without NaN/ZeroDivision",
        "passed": math.isfinite(err3) and err3 < 1e-5,
        "detail": f"max_abs_err={err3:.2e} on strongly negative logits",
    })
except Exception as exc:
    results.append({
        "name": "Survives -1000 underflow regime without NaN/ZeroDivision",
        "passed": False,
        "detail": f"Raised {type(exc).__name__}: {exc}",
    })`,
    },
  },
  {
    version: 1,
    id: "crucible-rate-limiter",
    title: "Blind Crucible: Burst-Safe Rate Limiter",
    tagline: "Design a sub-millisecond rate limiter that survives boundary-burst attacks and clock skew.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "practitioner",
    quarantineMode: "blind",
    estimatedMinutes: 15,
    author: "Mellon Core",
    tags: ["backend", "systems", "algorithms"],
    survivalSpec: {
      primitives: [
        "Per-key O(1) memory budget (at most 3 numbers per user)",
        "Monotonic millisecond timestamp clock nowMs()",
        "Limit: max 5 requests per 1000ms (1-second) window per key",
      ],
      invariants: [
        "No 2x boundary burst: at most 5 requests succeed across any rolling 1000ms interval",
        "O(1) time and O(1) memory per key (cannot store a list of all timestamps)",
        "Zero stale lockouts after idle periods (>= 1000ms)",
      ],
      adversaryPowers: [
        "Send 5 requests at t=999ms and 5 more at t=1001ms across the window edge",
        "Send 1,000,000 distinct keys to blow up any O(N) timestamp log",
      ],
    },
    starterPrompt:
      "/crucible Start a BLIND crucible for a high-throughput per-user API rate limiter with O(1) memory per key and a strict 5 req / 1000ms limit. Attack boundary bursts (t=999ms -> t=1001ms) and memory blowups ruthlessly. Publish the survival spec and ask for v0.",
    concepts: [
      {
        label: "Fixed Window Boundary Burst",
        summary: "Aligning counters to wall-clock edges allows 2x traffic across the boundary.",
        prompt: "How can an attacker push 200 requests in 2 seconds through a 100 req/min fixed-window limiter?",
      },
      {
        label: "Token Bucket Refill",
        summary: "Lazy continuous refill capped at burst capacity enforces sustained rate in O(1) state.",
        prompt: "Why do you compute token refill lazily on request arrival instead of running a background timer per user?",
      },
    ],
    edges: [
      { from: "Fixed Window Boundary Burst", to: "Token Bucket Refill", relation: "prerequisite" },
    ],
    referee: {
      language: "javascript",
      entryFn: "allowRequest",
      hints: [
        "Fixed wall-clock buckets reset sharply at multiples of 1000ms, which is why t=999ms and t=1001ms fall into different buckets.",
        "Store continuous state per key (tokens remaining + last timestamp) and refill lazily on each request using `(nowMs - lastMs) * (5 / 1000)` capped at 5.",
        "Allow the request only when `tokens >= 1`, then subtract 1 and update `lastMs = nowMs`.",
      ],
      starterCode: `// Return true if the request at nowMs (for key) should be allowed.
// Budget: max 5 requests per 1000ms window, O(1) state per key.
const state = new Map();

function allowRequest(key, nowMs) {
  // v0: naive fixed window — replace with a burst-safe design
  const bucket = Math.floor(nowMs / 1000);
  const entry = state.get(key) ?? { bucket, count: 0 };
  if (entry.bucket !== bucket) {
    entry.bucket = bucket;
    entry.count = 0;
  }
  if (entry.count >= 5) return false;
  entry.count += 1;
  state.set(key, entry);
  return true;
}`,
      harnessCode: `const results = [];
// Test 1: normal burst of 5 at t=0 should pass, 6th rejected
let allowedT0 = 0;
for (let i = 0; i < 6; i++) if (allowRequest("u1", 0)) allowedT0++;
results.push({
  name: "Enforces cap within window",
  passed: allowedT0 === 5,
  detail: "Allowed " + allowedT0 + "/6 at t=0ms (expected 5)"
});

// Test 2: boundary burst attack across t=999ms and t=1001ms
let boundaryAllowed = 0;
for (let i = 0; i < 5; i++) if (allowRequest("attacker", 999)) boundaryAllowed++;
for (let i = 0; i < 5; i++) if (allowRequest("attacker", 1001)) boundaryAllowed++;
results.push({
  name: "Blocks 2x boundary burst (t=999ms -> t=1001ms)",
  passed: boundaryAllowed <= 5,
  detail: "Allowed " + boundaryAllowed + " requests in 2ms across window edge (max 5)"
});

// Test 3: recovers after full idle window
const recovered = allowRequest("u1", 2500);
results.push({
  name: "Recovers cleanly after idle period",
  passed: recovered === true,
  detail: "Request at t=2500ms returned " + recovered
});
return results;`,
    },
  },
  {
    version: 1,
    id: "crucible-lsm-tree",
    title: "Zero-Black-Box: LSM-Tree Storage Engine",
    tagline: "Turn random disk writes into sequential IO without destroying point-read latency or crash safety.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "deep",
    quarantineMode: "zero-black-box",
    estimatedMinutes: 25,
    author: "Mellon Core",
    tags: ["databases", "storage", "systems"],
    survivalSpec: {
      primitives: [
        "RAM budget of 64 MB, SSD with fast sequential writes and expensive random writes",
        "Append-only files on disk + crash-only power loss at any instruction",
      ],
      invariants: [
        "Write throughput: sustain 100k random key-value inserts/sec without in-place disk updates",
        "Crash durability: acknowledged writes survive sudden process SIGKILL",
        "Read latency: missing-key lookups must not scan every historical segment on disk",
      ],
      adversaryPowers: [
        "Kill the process immediately after returning OK to a write",
        "Issue 50k point queries for keys that do not exist",
        "Overwrite the same 1,000 hot keys 10,000 times to bloat space amplification",
      ],
    },
    starterPrompt:
      "/crucible Start a ZERO-BLACK-BOX crucible on an LSM-Tree storage engine. Require explicit state transitions for durability, missing-key amplification, deletes, and compaction. Publish the survival spec and ask for v0.",
    concepts: [
      {
        label: "Write-Ahead Log (WAL)",
        summary: "Sequential durable log ensures in-memory MemTable writes survive crashes.",
        prompt: "Why must a write hit the WAL before returning OK even though the MemTable is already in RAM?",
      },
      {
        label: "Tombstone Deletion",
        summary: "Immutable SSTables represent deletes as special markers until compaction drops older shadowed values.",
        prompt: "Why can't an LSM-Tree delete a key by removing it from the MemTable alone?",
      },
      {
        label: "Bloom Filter Read Pruning",
        summary: "Probabilistic per-SSTable membership sets skip disk reads for nonexistent keys with zero false negatives.",
        prompt: "Why are false positives acceptable in an SSTable Bloom filter while false negatives would break correctness?",
      },
    ],
    edges: [
      { from: "Write-Ahead Log (WAL)", to: "Tombstone Deletion", relation: "relates_to" },
      { from: "Tombstone Deletion", to: "Bloom Filter Read Pruning", relation: "relates_to" },
    ],
    referee: {
      language: "python",
      entryFn: "LSMStore",
      hints: [
        "Use a unique sentinel object (e.g. TOMBSTONE = object()) so None values and deletions stay distinct.",
        "When searching sstables, iterate from newest flushed segment to oldest and stop on the first hit (including a tombstone).",
        "During compact(), fold segments from oldest to newest into one dictionary, then drop keys whose final value is TOMBSTONE.",
      ],
      starterCode: `TOMBSTONE = object()


class LSMStore:
    def __init__(self, flush_threshold=4):
        self.flush_threshold = flush_threshold
        self.memtable = {}
        # Flushed immutable SSTables, ordered oldest -> newest
        self.sstables = []

    def put(self, key, value):
        # TODO(human): write key -> value to memtable; flush when size >= flush_threshold
        self.memtable[key] = value

    def delete(self, key):
        # TODO(human): record a tombstone instead of merely popping from memtable
        self.memtable.pop(key, None)

    def flush(self):
        if not self.memtable:
            return
        self.sstables.append(dict(self.memtable))
        self.memtable.clear()

    def get(self, key):
        # TODO(human): check memtable, then newest -> oldest SSTables, honoring TOMBSTONE
        return self.memtable.get(key)

    def compact(self):
        # TODO(human): merge all SSTables into a single compacted table without tombstones
        pass
`,
      harnessCode: `results = []

# 1. Basic put + automatic flush + newest-wins read
store = LSMStore(flush_threshold=3)
store.put("a", 1)
store.put("b", 2)
store.put("c", 3)  # triggers flush
store.put("a", 10)  # overwrite in memtable
flushed_ok = len(store.sstables) >= 1 and store.get("a") == 10 and store.get("b") == 2
results.append({
    "name": "MemTable flush + newest-wins read",
    "passed": bool(flushed_ok),
    "detail": f"sstables={len(store.sstables)}, a={store.get('a')}, b={store.get('b')}",
})

# 2. Tombstone deletion must shadow older SSTable values
store.delete("b")
tomb_mem = store.get("b") is None
store.flush()
tomb_disk = store.get("b") is None
results.append({
    "name": "Tombstone shadows older SSTable entry",
    "passed": bool(tomb_mem and tomb_disk),
    "detail": "Deleted key stays None before and after flush" if (tomb_mem and tomb_disk) else f"Ghost value resurrected: mem={tomb_mem}, disk={tomb_disk}",
})

# 3. Compaction merges segments and removes tombstones / overwritten versions
for i in range(6):
    store.put("hot", i)
store.flush()
before_tables = len(store.sstables)
store.compact()
after_tables = len(store.sstables)
compact_ok = (
    after_tables <= 1
    and store.get("hot") == 5
    and store.get("a") == 10
    and store.get("b") is None
    and (after_tables == 0 or "b" not in store.sstables[0])
)
results.append({
    "name": "Compaction reclaims shadowed keys & tombstones",
    "passed": bool(compact_ok),
    "detail": f"tables {before_tables} -> {after_tables}, hot={store.get('hot')}, b={store.get('b')}",
})
`,
    },
  },
  {
    version: 1,
    id: "crucible-react-hooks",
    title: "Zero-Black-Box: React Hooks Runtime",
    tagline: "Reinvent stateful function components and feel why conditional hooks corrupt component state.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "practitioner",
    quarantineMode: "zero-black-box",
    estimatedMinutes: 20,
    author: "Mellon Core",
    tags: ["frontend", "react", "runtime"],
    survivalSpec: {
      primitives: [
        "Plain JavaScript functions called repeatedly to produce UI trees",
        "A per-component instance object managed by the host runtime",
      ],
      invariants: [
        "State persists across re-renders without ES6 classes or explicit string keys",
        "Multiple useState calls in one component never overwrite each other",
        "Effects clean up stale subscriptions before re-running or unmounting",
      ],
      adversaryPowers: [
        "Place one useState inside an `if (flag)` branch that flips on render #2",
        "Schedule two setState(count + 1) calls inside one click handler (stale closure)",
      ],
    },
    starterPrompt:
      "/crucible Start a ZERO-BLACK-BOX crucible to reinvent React's useState and useEffect hook engine from plain JS functions. Attack hook index shifts and stale closures. Publish the survival spec and ask for v0.",
    concepts: [
      {
        label: "Hook Call-Order Cursor",
        summary: "Positional state slots eliminate key boilerplate but require identical hook order on every render.",
        prompt: "What exact state corruption happens when a hook executes on render 1 but is skipped inside an `if` branch on render 2?",
      },
      {
        label: "Stale Closure Capture",
        summary: "Callbacks capture render-time state values; functional updaters read the latest queued state.",
        prompt: "Why does calling setCount(count + 1) twice in one handler increment by 1 instead of 2?",
      },
    ],
    edges: [
      { from: "Hook Call-Order Cursor", to: "Stale Closure Capture", relation: "relates_to" },
    ],
    referee: {
      language: "javascript",
      entryFn: "createHookRuntime",
      hints: [
        "Each `useState` call claims the next index from a per-render cursor reset to 0 in `beginRender()`.",
        "Inside `setState`, capture `idx` by closure and read `slots[idx]` at call time when `next` is a function (`next(slots[idx])`) rather than closing over the stale render value.",
      ],
      starterCode: `// Implement a minimal useState hook runtime supporting multiple states & functional updates.
function createHookRuntime() {
  const slots = [];
  let cursor = 0;

  function beginRender() {
    cursor = 0;
  }

  function useState(initial) {
    const idx = cursor++;
    if (!(idx in slots)) {
      slots[idx] = typeof initial === "function" ? initial() : initial;
    }
    const setState = (next) => {
      slots[idx] = typeof next === "function" ? next(slots[idx]) : next;
    };
    return [slots[idx], setState];
  }

  return { beginRender, useState };
}`,
      harnessCode: `const rt = createHookRuntime();
const results = [];

rt.beginRender();
const [a1, setA] = rt.useState(1);
const [b1, setB] = rt.useState("hi");
setA((n) => n + 1);
setA((n) => n + 1);
setB("ok");

rt.beginRender();
const [a2] = rt.useState(1);
const [b2] = rt.useState("hi");

results.push({
  name: "Functional updater avoids stale closure",
  passed: a1 === 1 && a2 === 3,
  detail: "a1=" + a1 + ", after two +1 updates a2=" + a2 + " (expected 3)"
});
results.push({
  name: "Multiple hook slots stay isolated",
  passed: b1 === "hi" && b2 === "ok",
  detail: "b1=" + b1 + ", b2=" + b2
});
return results;`,
    },
  },
  {
    version: 1,
    id: "crucible-tcp-congestion",
    title: "Blind Crucible: Shared-Link Congestion Control",
    tagline: "Discover fair rate adaptation when competing senders share an invisible bottleneck.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "deep",
    quarantineMode: "blind",
    estimatedMinutes: 20,
    author: "Mellon Core",
    tags: ["networking", "systems", "blind"],
    survivalSpec: {
      primitives: [
        "N independent senders sharing one bottleneck router with unknown capacity C and finite queue",
        "Senders only observe ACKs, RTT samples, and packet drops (no coordinator)",
      ],
      invariants: [
        "Efficiency: aggregate throughput utilizes >80% of bottleneck link capacity",
        "Fairness: two flows starting at different times converge to roughly equal shares",
        "Stability: zero congestion collapse under heavy load",
      ],
      adversaryPowers: [
        "Start Flow B 10 seconds after Flow A has already saturated 100% of the link",
        "Halve link capacity mid-flight (wireless handoff)",
      ],
    },
    starterPrompt:
      "/crucible Start a BLIND crucible for decentralized network congestion control over an invisible shared bottleneck link. Hold back TCP/AIMD names until Phase 3. Publish the survival spec and ask for v0.",
    concepts: [
      {
        label: "AIMD Fairness Convergence",
        summary: "Additive increase + multiplicative decrease converges unequal flows toward the fairness line.",
        prompt: "Why does multiplicative increase + multiplicative decrease fail to converge two unequal flows to equal bandwidth shares?",
      },
      {
        label: "Bufferbloat vs Loss Signal",
        summary: "Filling deep router queues inflates RTT long before packet drops occur.",
        prompt: "Why can loss-based congestion control produce terrible latency on links with oversized router buffers?",
      },
    ],
    edges: [
      { from: "AIMD Fairness Convergence", to: "Bufferbloat vs Loss Signal", relation: "relates_to" },
    ],
    referee: {
      language: "python",
      entryFn: "CongestionController",
      hints: [
        "Additive increase on each congestion-free RTT (cwnd += alpha, e.g. 1.0) probes gently for free bandwidth.",
        "Multiplicative decrease on packet loss (cwnd = max(1.0, cwnd * beta), e.g. beta = 0.5) shrinks larger flows more in absolute packets, pulling unequal flows toward the fairness line.",
        "Avoid multiplicative increase (cwnd *= 1.2) on ACK — two unequal flows preserve their ratio under MIMD and never converge to fairness.",
      ],
      starterCode: `class CongestionController:
    def __init__(self, initial_cwnd=2.0):
        self.cwnd = float(initial_cwnd)

    def on_ack_rtt(self):
        # TODO(human): update self.cwnd after an RTT with zero drops
        self.cwnd *= 1.25

    def on_loss(self):
        # TODO(human): back off self.cwnd when the bottleneck drops a packet
        self.cwnd = max(1.0, self.cwnd - 1.0)
`,
      harnessCode: `def simulate(flows_spec, capacity_fn, rtts=160):
    flows = []
    util_samples = []
    for t in range(rtts):
        for start_t, init_cwnd in flows_spec:
            if t == start_t:
                flows.append(CongestionController(init_cwnd))
        cap = capacity_fn(t)
        total = sum(max(0.0, f.cwnd) for f in flows)
        if total > cap:
            for f in flows:
                f.on_loss()
            util_samples.append(1.0)
        else:
            util_samples.append(total / cap if cap > 0 else 0.0)
            for f in flows:
                f.on_ack_rtt()
    return flows, util_samples

results = []

# 1. Single flow utilization
_, u1 = simulate([(0, 2.0)], lambda _t: 100.0, rtts=180)
avg_util = sum(u1[-60:]) / len(u1[-60:])
results.append({
    "name": "Link efficiency > 80%",
    "passed": bool(avg_util >= 0.80),
    "detail": f"Steady-state utilization = {avg_util * 100:.1f}% (target >= 80%)",
})

# 2. Two flows starting at different times converge to fairness
f2, _ = simulate([(0, 80.0), (20, 2.0)], lambda _t: 100.0, rtts=260)
x1, x2 = max(0.001, f2[0].cwnd), max(0.001, f2[1].cwnd)
jain = ((x1 + x2) ** 2) / (2.0 * (x1 ** 2 + x2 ** 2))
results.append({
    "name": "Late-joining flow fairness (Jain > 0.90)",
    "passed": bool(jain >= 0.90),
    "detail": f"cwnd=[{x1:.1f}, {x2:.1f}], Jain={jain:.3f}",
})

# 3. Capacity halving mid-flight (100 -> 50 at t=100)
f3, u3 = simulate([(0, 10.0), (10, 10.0)], lambda t: 100.0 if t < 100 else 50.0, rtts=220)
post_util = sum(u3[-40:]) / len(u3[-40:])
no_collapse = post_util >= 0.70 and all(f.cwnd >= 5.0 for f in f3)
results.append({
    "name": "Survives mid-flight capacity halving",
    "passed": bool(no_collapse),
    "detail": f"Post-handoff util={post_util * 100:.1f}%, cwnd={[round(f.cwnd, 1) for f in f3]}",
})
`,
    },
  },
  {
    version: 1,
    id: "crucible-crash-safe-btree",
    title: "Blind Crucible: Crash-Safe Page Cache",
    tagline: "Handle dirty page eviction, torn splits, and crash recovery without flushing every byte synchronously.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "deep",
    quarantineMode: "blind",
    estimatedMinutes: 25,
    author: "Mellon Core",
    tags: ["databases", "systems", "blind"],
    survivalSpec: {
      primitives: [
        "4 KB fixed-size disk pages + finite RAM buffer pool (holds 10% of DB)",
        "OS write() can flush dirty pages to disk in any order; power can fail mid-split",
      ],
      invariants: [
        "Atomicity: multi-page B-tree node splits never leave orphan or corrupted child pointers on crash",
        "Durability: committed transactions survive crash even if dirty data pages weren't flushed yet",
        "Uncommitted dirty pages evicted under memory pressure never corrupt committed state",
      ],
      adversaryPowers: [
        "Evict an uncommitted dirty page to disk (STEAL), then crash before commit",
        "Crash after flushing the new right-sibling page but before updating the parent pointer",
      ],
    },
    starterPrompt:
      "/crucible Start a BLIND crucible for a crash-safe database buffer pool and page-split protocol under STEAL/NO-FORCE constraints. Withhold ARIES terminology until Phase 3. Publish the survival spec and ask for v0.",
    concepts: [
      {
        label: "STEAL / NO-FORCE Policy",
        summary: "Allowing uncommitted eviction (STEAL) requires undo logging; deferring dirty flushes (NO-FORCE) requires redo logging.",
        prompt: "Why does allowing the buffer pool to evict an uncommitted dirty page require undo records to hit disk first?",
      },
      {
        label: "Log Sequence Number (LSN) Gate",
        summary: "A dirty page cannot be flushed to disk until the WAL has flushed up to that page's pageLSN.",
        prompt: "What breaks if a dirty page reaches disk before its corresponding WAL record is fsynced?",
      },
    ],
    edges: [
      { from: "STEAL / NO-FORCE Policy", to: "Log Sequence Number (LSN) Gate", relation: "prerequisite" },
    ],
  },
  {
    version: 1,
    id: "crucible-lock-free-ring",
    title: "Zero-Black-Box: SPSC Lock-Free Ring Buffer",
    tagline: "Pass 10M messages/sec between two threads with zero mutexes, zero torn reads, and no false sharing.",
    kind: "crucible",
    mode: "crucible",
    difficulty: "research",
    quarantineMode: "zero-black-box",
    estimatedMinutes: 20,
    author: "Mellon Core",
    tags: ["concurrency", "systems", "memory-model"],
    survivalSpec: {
      primitives: [
        "Fixed power-of-two array slots[N] + shared head/tail integer indices",
        "Weakly-ordered ARM64 CPU with relaxed, acquire, release, and seq_cst atomics",
      ],
      invariants: [
        "No mutexes or syscalls on fast path",
        "Consumer never reads uninitialized or partially-written slot payload",
        "Cache-line ping-pong avoided under high contention",
      ],
      adversaryPowers: [
        "Reorder producer's write to slots[i] AFTER its relaxed increment of tail on ARM64",
        "Place head and tail 8 bytes apart on the same 64-byte cache line",
      ],
    },
    starterPrompt:
      "/crucible Start a ZERO-BLACK-BOX crucible for a single-producer single-consumer lock-free ring buffer on a weakly-ordered ARM64 CPU. Attack relaxed reordering, full/empty ambiguity, and false sharing. Publish the survival spec and ask for v0.",
    concepts: [
      {
        label: "Release-Acquire Synchronization",
        summary: "A release store paired with an acquire load guarantees prior writes become visible before subsequent reads.",
        prompt: "Why can relaxed atomics on tail allow the consumer to observe an updated tail index before seeing the slot payload on ARM64?",
      },
      {
        label: "False Sharing Cache Padding",
        summary: "Separating producer and consumer indices onto distinct 64-byte cache lines prevents invalidation ping-pong.",
        prompt: "Why does placing `head` and `tail` adjacent in a struct crush throughput even though only one thread writes each variable?",
      },
    ],
    edges: [
      { from: "Release-Acquire Synchronization", to: "False Sharing Cache Padding", relation: "relates_to" },
    ],
  },
];

export function parseStudyPackJson(raw: string): { ok: true; pack: MellonStudyPack } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = mellonStudyPackSchema.safeParse(parsed);
    if (!result.success) {
      const issue = result.error.issues[0];
      return {
        ok: false,
        error: issue ? `${issue.path.join(".") || "pack"}: ${issue.message}` : "Invalid study pack format.",
      };
    }
    return { ok: true, pack: result.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON.",
    };
  }
}

export function serializeStudyPack(pack: MellonStudyPack): string {
  return `${JSON.stringify(pack, null, 2)}\n`;
}

export function buildPackLaunchPrompt(pack: MellonStudyPack): string {
  if (!pack.survivalSpec) return pack.starterPrompt;
  const specLines = [
    pack.starterPrompt,
    "",
    "Pack Survival Spec:",
    `- Primitives: ${pack.survivalSpec.primitives.join("; ")}`,
    `- Invariants: ${pack.survivalSpec.invariants.join("; ")}`,
    `- Adversary Powers: ${pack.survivalSpec.adversaryPowers.join("; ")}`,
  ];
  return specLines.join("\n");
}

export function exportTrackAsStudyPack(
  title: string,
  turns: readonly HarnessTurn[],
  concepts: ReadonlyArray<{ label: string; summary: string }> = [],
): MellonStudyPack {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "custom-pack";
  const firstTurn = turns[0];
  const mode = firstTurn?.learningMode ?? "crucible";
  return {
    version: 1,
    id: `pack-${slug}`,
    title: title.trim() || "Custom Mellon Pack",
    tagline: `Exported from a ${turns.length}-turn /${mode} session in Mellon.`,
    kind: mode === "plan" ? "roadmap" : "crucible",
    mode,
    difficulty: "deep",
    tags: [mode, "exported"],
    starterPrompt:
      firstTurn?.prompt.trim().slice(0, 3500) ||
      `/${mode} Guide me through ${title.trim() || "this topic"} from first principles.`,
    concepts: concepts.slice(0, 12).map((c) => ({
      label: c.label,
      summary: c.summary,
    })),
    edges: [],
  };
}
