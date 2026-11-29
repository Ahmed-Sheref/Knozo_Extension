import test from "node:test";
import assert from "node:assert/strict";
import { prices } from "../config/plans.js";

test("Knozo Pro pricing matches the configured Polar products", () => {
    assert.equal(prices.monthly, 4.99);
    assert.equal(prices.yearly, 31.99);
    assert.equal(prices.currency, "USD");
    assert.equal(prices.yearlySavingsPercent, Math.round((1 - prices.yearly / (prices.monthly * 12)) * 100));
    assert.equal(prices.yearlySavingsPercent, 47);
});
