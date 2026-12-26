'use strict';

const assert = require('node:assert');
const {
  RingQTECore,
  QTEConfigError,
  validateConfig,
} = require('./qte-core.js');

const base = {
  type: 'ring',
  durationMs: 6000,
  segments: 12,
  markSegment: 3,
  markAtMs: 1500,
  firstEndMs: 2000,
  inputGuardMs: 200,
  hitPaddingPx: 48,
  center: { x: 488, y: 344 },
  radius: 320,
  bandWidth: 26,
  gapDeg: 1.2,
  notchAngleDeg: -90,
  markSegmentBaseAngleDeg: -180,
  introMs: 0,
  exitDelayMs: 160,
  retry: {
    prerollMs: 700,
    hintOnFirstFailureOnly: true,
    hintDurationMs: 1200,
  },
};

let passed = 0;
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

function make(overrides) {
  const config = Object.assign({}, base, overrides || {});
  const calls = { results: [], feedback: [] };
  const core = new RingQTECore(config, {
    onResult(result, meta) { calls.results.push({ result, meta }); },
    onFeedback(event) { calls.feedback.push(event); },
  });
  return { core, calls, config };
}

test('1. 标准配置可以创建', () => {
  const { core, config } = make();
  assert.strictEqual(core.state, 'IDLE');
  assert.strictEqual(config.segments, 12);
  const normalized = validateConfig(base);
  assert.strictEqual(normalized.markSegment, 3);
  assert.strictEqual(normalized.retry.prerollMs, 700);
});

test('2. 非法配置抛出 QTEConfigError', () => {
  for (const bad of [
    { segments: 0 },
    { markSegment: 13 },
    { markAtMs: 0 },
    { markAtMs: 6000 },
    { inputGuardMs: 1500 },
    { radius: 20, bandWidth: 26 },
  ]) {
    assert.throws(() => validateConfig(Object.assign({}, base, bad)), QTEConfigError);
  }
});

test('3. 199ms 输入被忽略，200ms 判 first', () => {
  const { core, calls } = make();
  core.start({ attempt: 1 }, 0);
  assert.strictEqual(core.press(199), false);
  assert.strictEqual(core.press(200), 'first');
  core.tick(360);
  assert.strictEqual(calls.results.length, 1);
  assert.strictEqual(calls.results[0].result, 'first');
});

test('4. 边界：1999 first / 2000 second / 5999 second / 6000 miss', () => {
  const a = make();
  a.core.start({ attempt: 1 }, 0);
  assert.strictEqual(a.core.press(1999), 'first');
  a.core.tick(2159);
  assert.strictEqual(a.calls.results[0].result, 'first');

  const b = make();
  b.core.start({ attempt: 1 }, 0);
  assert.strictEqual(b.core.press(2000), 'second');
  b.core.tick(2160);
  assert.strictEqual(b.calls.results[0].result, 'second');

  const c = make();
  c.core.start({ attempt: 1 }, 0);
  assert.strictEqual(c.core.press(5999), 'second');
  c.core.tick(6159);
  assert.strictEqual(c.calls.results[0].result, 'second');

  const d = make();
  d.core.start({ attempt: 1 }, 0);
  d.core.tick(5999);
  assert.strictEqual(d.core.state, 'RUNNING');
  d.core.tick(6000);
  assert.strictEqual(d.core.state, 'RESOLVING');
  d.core.tick(6160);
  assert.strictEqual(d.calls.results[0].result, 'miss');
});

test('5. 一次尝试只接受第一次有效按下，onResult 只调用一次', () => {
  const { core, calls } = make();
  core.start({ attempt: 1 }, 0);
  core.press(2000);
  assert.strictEqual(core.press(2500), false);
  assert.strictEqual(core.press(3000), false);
  core.tick(2160);
  core.tick(5000);
  assert.strictEqual(calls.results.length, 1);
});

test('6. mark 只在 1500ms 触发一次，first 后不再触发', () => {
  const a = make();
  a.core.start({ attempt: 1 }, 0);
  a.core.tick(1499);
  assert.strictEqual(a.calls.feedback.filter((e) => e.type === 'mark').length, 0);
  a.core.tick(1500);
  assert.strictEqual(a.calls.feedback.filter((e) => e.type === 'mark').length, 1);
  a.core.tick(2000);
  assert.strictEqual(a.calls.feedback.filter((e) => e.type === 'mark').length, 1);

  const b = make();
  b.core.start({ attempt: 1 }, 0);
  b.core.press(1000);
  b.core.tick(1600);
  assert.strictEqual(b.calls.feedback.filter((e) => e.type === 'mark').length, 0);
});

test('7. 6000ms 无输入判 miss，5999ms 仍 RUNNING', () => {
  const { core, calls } = make();
  core.start({ attempt: 1 }, 0);
  core.tick(5999);
  assert.strictEqual(core.state, 'RUNNING');
  core.tick(6000);
  core.tick(6160);
  assert.strictEqual(calls.results[0].result, 'miss');
});

test('8. meta 的 attempt / elapsedMs / pressedAtMs / firstFailure 正确（只有 miss 算失败）', () => {
  const attempt2 = make();
  attempt2.core.start({ attempt: 2 }, 0);
  attempt2.core.tick(700);
  attempt2.core.press(2500);
  attempt2.core.tick(2660);
  assert.deepStrictEqual(attempt2.calls.results[0].meta, {
    attempt: 2,
    elapsedMs: 1800,
    pressedAtMs: 1800,
    firstFailure: false,
  });

  const early = make();
  early.core.start({ attempt: 1 }, 0);
  early.core.press(1300);
  early.core.tick(1460);
  assert.deepStrictEqual(early.calls.results[0].meta, {
    attempt: 1,
    elapsedMs: 1300,
    pressedAtMs: 1300,
    firstFailure: false,
  });
});

test('9. 只有 12 格走完未按（miss）才算第一轮失败', () => {
  const miss2 = make();
  miss2.core.start({ attempt: 2 }, 0);
  miss2.core.tick(700);
  miss2.core.tick(6700);
  miss2.core.tick(6860);
  assert.strictEqual(miss2.calls.results[0].meta.firstFailure, false);

  const miss = make();
  miss.core.start({ attempt: 1 }, 0);
  miss.core.tick(6000);
  miss.core.tick(6160);
  assert.strictEqual(miss.calls.results[0].meta.firstFailure, true);
});

test('10. destroy 后不再回调', () => {
  const { core, calls } = make();
  core.start({ attempt: 1 }, 0);
  core.press(1500);
  core.destroy();
  core.tick(5000);
  assert.strictEqual(calls.results.length, 0);
});

test('11. 暂停 2s 后 elapsed 不增加，恢复后从原位置继续', () => {
  const { core } = make();
  core.start({ attempt: 1 }, 0);
  core.tick(1000);
  core.pause(1000);
  core.tick(3000);
  const paused = core.getSnapshot();
  assert.strictEqual(paused.elapsedMs, 1000);
  core.resume(3000);
  core.tick(3500);
  const resumed = core.getSnapshot();
  assert.strictEqual(Math.round(resumed.elapsedMs), 1500);
  assert.strictEqual(resumed.state, 'RUNNING');
});

test('12. 结果后再按忽略，不产生第二个结果', () => {
  const { core, calls } = make();
  core.start({ attempt: 1 }, 0);
  core.press(1500);
  assert.strictEqual(core.press(2000), false);
  core.tick(1660);
  core.press(3000);
  core.tick(4000);
  assert.strictEqual(calls.results.length, 1);
});

test('13. 1500ms 时已填满第 3 格，仍在第一窗口', () => {
  const { core } = make();
  core.start({ attempt: 1 }, 0);
  core.tick(1499);
  assert.strictEqual(core.getSnapshot().result, null);
  core.tick(1500);
  const snapshot = core.getSnapshot();
  assert.strictEqual(snapshot.markVisible, true);
  assert.strictEqual(core.press(1501), 'first');
});

for (const item of tests) {
  item.fn();
  passed += 1;
  console.log(`PASS ${item.name}`);
}
console.log(`\n${passed}/${tests.length} PASS`);
