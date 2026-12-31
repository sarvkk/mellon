import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRateLimitOrQuotaError } from "@/lib/acp/quota-guard";

describe("isRateLimitOrQuotaError", () => {
  it("matches HTTP 429 and rate-limit error messages", () => {
    assert.equal(isRateLimitOrQuotaError("HTTP 429 Too Many Requests"), true);
    assert.equal(isRateLimitOrQuotaError("Could not run Claude: 429"), true);
    assert.equal(isRateLimitOrQuotaError("Error: rate limit exceeded for model"), true);
    assert.equal(isRateLimitOrQuotaError("Request was rate-limited, retry later"), true);
    assert.equal(isRateLimitOrQuotaError("ratelimit hit on upstream provider"), true);
    assert.equal(isRateLimitOrQuotaError("Too many requests. Please slow down."), true);
  });

  it("matches quota, usage limit, credits, limit reached, and capacity messages", () => {
    assert.equal(isRateLimitOrQuotaError("You exceeded your current quota"), true);
    assert.equal(isRateLimitOrQuotaError("Usage limit reached for this billing window"), true);
    assert.equal(isRateLimitOrQuotaError("Credits exhausted — add billing to continue"), true);
    assert.equal(isRateLimitOrQuotaError("Insufficient credits on account"), true);
    assert.equal(isRateLimitOrQuotaError("Out of credits"), true);
    assert.equal(isRateLimitOrQuotaError("Daily limit reached, resets in 3h"), true);
    assert.equal(isRateLimitOrQuotaError("Model is currently at capacity"), true);
    assert.equal(isRateLimitOrQuotaError("Over capacity: please try again"), true);
  });

  it("returns false for empty, undefined, and unrelated errors", () => {
    assert.equal(isRateLimitOrQuotaError(undefined), false);
    assert.equal(isRateLimitOrQuotaError(""), false);
    assert.equal(isRateLimitOrQuotaError("   "), false);
    assert.equal(isRateLimitOrQuotaError("401 Unauthorized: invalid API key"), false);
    assert.equal(isRateLimitOrQuotaError("ENOENT: binary not found"), false);
    assert.equal(isRateLimitOrQuotaError("Connection refused on port 14290"), false);
    assert.equal(isRateLimitOrQuotaError("Internal server error 500"), false);
  });
});
