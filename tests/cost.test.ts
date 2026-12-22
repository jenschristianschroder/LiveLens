import test from "node:test";
import assert from "node:assert/strict";
import {
  LiveMeter,
  addCharge,
  initialCost,
  liveUsd,
  dollars,
  type Charge,
} from "../lib/cost";
import { responseCost } from "../lib/server/pricing";

function close(actual: number | undefined, expected: number) {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-10,
    "Expected " + expected + ", received " + actual,
  );
}

test("Live charges the 15 second voice minimum once and only adds video while sharing", () => {
  close(liveUsd(0, 0), 0.0125);
  close(liveUsd(10, 9), 0.0155);
  close(liveUsd(60, 60), 0.07);
  close(liveUsd(120, 60), 0.12);
});

test("cumulative usage, final receipts and reconnects do not double count", (t) => {
  let time = 0;
  t.mock.method(performance, "now", () => time);
  let cost = initialCost;
  const charge = (c: Charge) => {
    cost = addCharge(cost, c);
  };
  const live = new LiveMeter(charge);
  close(cost.live, 0.0125);
  live.start();
  time = 1000;
  live.video();
  time = 20000;
  live.update(24);
  live.update(24);
  live.update("bad");
  close(cost.live, liveUsd(24, 19));
  time = 31000;
  live.stop();
  close(cost.live, liveUsd(31, 30));
  time = 34000;
  const next = new LiveMeter(charge);
  live.update(30, true);
  live.update(30, true);
  next.start();
  time = 60000;
  next.stop();
  close(cost.live, liveUsd(30, 30) + liveUsd(26, 0));
  time = 90000;
  next.stop();
  close(cost.live, liveUsd(30, 30) + liveUsd(26, 0));
});

test("mini charges image-inclusive input, cached input and all output tokens once", () => {
  close(
    responseCost("mini", {
      input_tokens: 1000,
      input_tokens_details: { cached_tokens: 400, cache_write_tokens: null },
      output_tokens: 100,
      output_tokens_details: { reasoning_tokens: 20 },
    }).costUsd,
    (600 * 0.75 + 400 * 0.075 + 100 * 4.5) / 1e6,
  );
});

test("Astra counts cache writes by retention and switches context tier above 272k", () => {
  close(
    responseCost("astra", {
      input_tokens: 12000,
      input_tokens_details: {
        cached_tokens: 4000,
        cache_write_tokens: 7000,
        cache_write_tokens_details: {
          ttl_30m_tokens: 3000,
          ttl_12h_tokens: 4000,
        },
      },
      output_tokens: 500,
    }).costUsd,
    (1000 * 8 + 4000 * 0.4 + 3000 * 10 + 4000 * 20 + 500 * 40) / 1e6,
  );
  close(
    responseCost("astra", { input_tokens: 272000, output_tokens: 50 }).costUsd,
    (272000 * 8 + 50 * 40) / 1e6,
  );
  close(
    responseCost("astra", {
      input_tokens: 272001,
      output_tokens: 50,
      input_tokens_details: { cache_write_tokens: 1000 },
    }).costUsd,
    (271001 * 16 + 1000 * 20 + 50 * 60) / 1e6,
  );
});

test("missing and contradictory usage leave totals partial, small prices remain visible", () => {
  for (const raw of [
    null,
    {},
    { input_tokens: -10, output_tokens: 1 },
    {
      input_tokens: 10,
      output_tokens: 1,
      input_tokens_details: { cached_tokens: 11 },
    },
    {
      input_tokens: 100,
      output_tokens: 1,
      input_tokens_details: {
        cache_write_tokens: 10,
        cache_write_tokens_details: { ttl_30m_tokens: 10, ttl_12h_tokens: 10 },
      },
    },
  ]) {
    assert.deepEqual(responseCost("mini", raw), {});
  }
  let cost = addCharge(initialCost, { source: "mini", usd: 0.00014 });
  cost = addCharge(cost, { source: "mini", usd: undefined });
  cost = addCharge(cost, { source: "astra", usd: 0.2 });
  assert.equal(cost.missing.mini, 1);
  assert.equal(cost.missing.astra, 0);
  assert.equal(dollars(cost.mini + cost.astra), "$0.20014");
  assert.equal(dollars(0.0000005), "<$0.00001");
  assert.equal(dollars(0), "$0.00");
});
