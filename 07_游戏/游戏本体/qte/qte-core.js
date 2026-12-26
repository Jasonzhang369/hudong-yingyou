/* eslint-disable no-console */
/**
 * QTE core state machine — Chapter 04 ring QTE.
 *
 * Pure logic only: no DOM, no RAF, no setTimeout, no Audio.
 * Time always comes in from the caller (view: performance.now(); tests: fake clock).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SacredQTECore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  class QTEConfigError extends Error {
    constructor(message) {
      super(message);
      this.name = 'QTEConfigError';
    }
  }

  const STATES = {
    IDLE: 'IDLE',
    INTRO: 'INTRO',
    PREROLL: 'PREROLL',
    RUNNING: 'RUNNING',
    RESOLVING: 'RESOLVING',
    DONE: 'DONE',
    ABORTED: 'ABORTED',
    DESTROYED: 'DESTROYED',
  };

  function numberField(config, key, label) {
    const value = config[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new QTEConfigError(`${label} must be a finite number`);
    }
    return value;
  }

  function integerField(config, key, label) {
    const value = numberField(config, key, label);
    if (!Number.isInteger(value)) {
      throw new QTEConfigError(`${label} must be an integer`);
    }
    return value;
  }

  function validateConfig(input) {
    if (!input || typeof input !== 'object') {
      throw new QTEConfigError('config must be an object');
    }
    const config = Object.assign({}, input);
    if (config.type != null && config.type !== 'ring') {
      throw new QTEConfigError('type must be "ring" for mountRingQTE');
    }

    const durationMs = numberField(config, 'durationMs', 'durationMs');
    if (durationMs <= 0) throw new QTEConfigError('durationMs must be > 0');

    const segments = integerField(config, 'segments', 'segments');
    if (segments < 3) throw new QTEConfigError('segments must be >= 3');

    const markSegment = integerField(config, 'markSegment', 'markSegment');
    if (markSegment < 1 || markSegment > segments) {
      throw new QTEConfigError('markSegment must be within 1..segments');
    }

    const markAtMs = numberField(config, 'markAtMs', 'markAtMs');
    if (markAtMs <= 0 || markAtMs >= durationMs) {
      throw new QTEConfigError('markAtMs must be > 0 and < durationMs');
    }

    const firstEndMs = Number.isFinite(config.firstEndMs) ? config.firstEndMs : 2000;
    if (firstEndMs <= markAtMs || firstEndMs >= durationMs) {
      throw new QTEConfigError('firstEndMs must be > markAtMs and < durationMs');
    }

    const inputGuardMs = numberField(config, 'inputGuardMs', 'inputGuardMs');
    if (inputGuardMs < 0 || inputGuardMs >= markAtMs) {
      throw new QTEConfigError('inputGuardMs must be >= 0 and < markAtMs');
    }

    const introMs = numberField(config, 'introMs', 'introMs');
    if (introMs < 0) throw new QTEConfigError('introMs must be >= 0');

    const exitDelayMs = numberField(config, 'exitDelayMs', 'exitDelayMs');
    if (exitDelayMs < 0) throw new QTEConfigError('exitDelayMs must be >= 0');

    const retry = config.retry;
    if (!retry || typeof retry !== 'object') {
      throw new QTEConfigError('retry must be an object');
    }
    const prerollMs = numberField(retry, 'prerollMs', 'retry.prerollMs');
    if (prerollMs < 0) throw new QTEConfigError('retry.prerollMs must be >= 0');
    const hintDurationMs = numberField(retry, 'hintDurationMs', 'retry.hintDurationMs');
    if (hintDurationMs < 0) {
      throw new QTEConfigError('retry.hintDurationMs must be >= 0');
    }

    const radius = numberField(config, 'radius', 'radius');
    const bandWidth = numberField(config, 'bandWidth', 'bandWidth');
    if (bandWidth <= 0) throw new QTEConfigError('bandWidth must be > 0');
    if (radius <= bandWidth) throw new QTEConfigError('radius must be > bandWidth');

    const hitPaddingPx = numberField(config, 'hitPaddingPx', 'hitPaddingPx');
    if (hitPaddingPx < 0) throw new QTEConfigError('hitPaddingPx must be >= 0');

    const gapDeg = numberField(config, 'gapDeg', 'gapDeg');
    if (gapDeg < 0) throw new QTEConfigError('gapDeg must be >= 0');

    if (!config.center || typeof config.center !== 'object') {
      throw new QTEConfigError('center must be an object');
    }
    if (!Number.isFinite(config.center.x) || !Number.isFinite(config.center.y)) {
      throw new QTEConfigError('center.x / center.y must be finite numbers');
    }

    config.durationMs = durationMs;
    config.segments = segments;
    config.markSegment = markSegment;
    config.markAtMs = markAtMs;
    config.firstEndMs = firstEndMs;
    config.inputGuardMs = inputGuardMs;
    config.introMs = introMs;
    config.exitDelayMs = exitDelayMs;
    config.retry = {
      prerollMs,
      hintOnFirstFailureOnly: retry.hintOnFirstFailureOnly !== false,
      hintDurationMs,
    };
    config.radius = radius;
    config.bandWidth = bandWidth;
    config.hitPaddingPx = hitPaddingPx;
    config.gapDeg = gapDeg;
    config.center = { x: config.center.x, y: config.center.y };
    config.notchAngleDeg = Number.isFinite(config.notchAngleDeg) ? config.notchAngleDeg : -90;
    config.markSegmentBaseAngleDeg = Number.isFinite(config.markSegmentBaseAngleDeg)
      ? config.markSegmentBaseAngleDeg
      : -180;
    return config;
  }

  function requireNow(now) {
    if (typeof now !== 'number' || !Number.isFinite(now)) {
      throw new TypeError('now must be a finite number (performance.now())');
    }
    return now;
  }

  class RingQTECore {
    constructor(config, callbacks) {
      this.config = validateConfig(config);
      this.callbacks = callbacks || {};
      this.state = STATES.IDLE;
      this.attempt = 0;
      this.showHint = false;
      this.startedAt = null;
      this.t0 = null;
      this.lastNow = 0;
      this.paused = false;
      this.pauseStartedAt = null;
      this.markTriggered = false;
      this.pressedAtMs = null;
      this.result = null;
      this.resultElapsedMs = null;
      this.resultPressedAtMs = null;
      this.resolveAt = null;
      this.resultEmitted = false;
    }

    _feedback(type, atMs, extra) {
      if (this.callbacks && typeof this.callbacks.onFeedback === 'function') {
        const event = Object.assign({ type, atMs }, extra || {});
        this.callbacks.onFeedback(event);
      }
    }

    start(options, now) {
      const opts = options || {};
      const at = requireNow(now);
      if (this.state === STATES.DESTROYED || this.state === STATES.ABORTED) {
        throw new Error('cannot start a destroyed/aborted QTE');
      }

      this.attempt = Number.isInteger(opts.attempt) && opts.attempt > 0 ? opts.attempt : 1;
      this.showHint = Boolean(opts.showHint);
      this.startedAt = at;
      this.lastNow = at;
      const introMs = this.attempt > 1 ? this.config.retry.prerollMs : this.config.introMs;
      this.introMs = introMs;
      this.t0 = at + introMs;
      this.state = introMs > 0
        ? (this.attempt > 1 ? STATES.PREROLL : STATES.INTRO)
        : STATES.RUNNING;
      this.paused = false;
      this.pauseStartedAt = null;
      this.markTriggered = false;
      this.pressedAtMs = null;
      this.result = null;
      this.resultElapsedMs = null;
      this.resultPressedAtMs = null;
      this.resolveAt = null;
      this.resultEmitted = false;

      this._feedback('start', 0);
      return this.getSnapshot();
    }

    _elapsedAt(now) {
      if (this.t0 == null) return 0;
      const reference = this.paused ? this.pauseStartedAt : now;
      return Math.max(0, reference - this.t0);
    }

    tick(now) {
      const at = requireNow(now);
      this.lastNow = at;
      if (this.state === STATES.DESTROYED || this.state === STATES.ABORTED
          || this.state === STATES.DONE || this.state === STATES.IDLE) {
        return this.getSnapshot();
      }
      if (this.paused) return this.getSnapshot();

      if ((this.state === STATES.INTRO || this.state === STATES.PREROLL) && at >= this.t0) {
        this.state = STATES.RUNNING;
      }

      if (this.state === STATES.RUNNING) {
        const elapsed = at - this.t0;
        if (!this.markTriggered && elapsed >= this.config.markAtMs) {
          this.markTriggered = true;
          this._feedback('mark', elapsed);
        }
        if (elapsed >= this.config.durationMs) {
          this._resolve('miss', at, this.config.durationMs, null);
        }
      }

      if (this.state === STATES.RESOLVING && !this.resultEmitted && at >= this.resolveAt) {
        this.resultEmitted = true;
        this.state = STATES.DONE;
        if (this.callbacks && typeof this.callbacks.onResult === 'function') {
          this.callbacks.onResult(this.result, this._meta(this.resultElapsedMs, this.resultPressedAtMs));
        }
      }

      return this.getSnapshot();
    }

    press(now) {
      const at = requireNow(now);
      if (this.state !== STATES.RUNNING || this.paused) return false;
      const elapsed = at - this.t0;
      if (elapsed < this.config.inputGuardMs) return false;
      if (this.pressedAtMs != null) return false;

      this.pressedAtMs = elapsed;
      this._feedback('press', elapsed);

      if (!this.markTriggered && elapsed >= this.config.markAtMs) {
        this.markTriggered = true;
        this._feedback('mark', elapsed);
      }

      let result;
      if (elapsed < this.config.firstEndMs) result = 'first';
      else if (elapsed < this.config.durationMs) result = 'second';
      else result = 'miss';

      this._resolve(result, at, elapsed, elapsed);
      return result;
    }

    _resolve(result, now, elapsedMs, pressedAtMs) {
      if (this.state !== STATES.RUNNING) return;
      this.result = result;
      this.resultElapsedMs = elapsedMs;
      this.resultPressedAtMs = pressedAtMs;
      this.markTriggered = true;
      this.state = STATES.RESOLVING;
      this.resolveAt = now + this.config.exitDelayMs;
      this._feedback(result, elapsedMs, { result });
    }

    pause(now) {
      const at = requireNow(now);
      if (this.paused) return;
      if (this.state !== STATES.INTRO && this.state !== STATES.PREROLL
          && this.state !== STATES.RUNNING) {
        return;
      }
      this.paused = true;
      this.pauseStartedAt = at;
      this.lastNow = at;
    }

    resume(now) {
      const at = requireNow(now);
      if (!this.paused) return;
      const held = Math.max(0, at - this.pauseStartedAt);
      this.t0 += held;
      if (this.resolveAt != null) this.resolveAt += held;
      this.pauseStartedAt = null;
      this.paused = false;
      this.lastNow = at;
    }

    _meta(elapsedMs, pressedAtMs) {
      return {
        attempt: this.attempt,
        elapsedMs,
        pressedAtMs,
        firstFailure: this.attempt === 1 && this.result === 'miss',
      };
    }

    getSnapshot() {
      const elapsed = this._elapsedAt(this.lastNow);
      return {
        state: this.state,
        attempt: this.attempt,
        elapsedMs: elapsed,
        rotationDeg: Math.min(360, (elapsed / this.config.durationMs) * 360),
        markVisible: elapsed >= this.config.markAtMs
          && this.state !== STATES.IDLE
          && this.state !== STATES.INTRO
          && this.state !== STATES.PREROLL,
        result: this.result,
        showHint: this.showHint,
        paused: this.paused,
        config: this.config,
      };
    }

    destroy() {
      this.state = STATES.DESTROYED;
      this.callbacks = null;
      this.paused = false;
    }

    abort() {
      this.state = STATES.ABORTED;
      this.callbacks = null;
      this.paused = false;
    }
  }

  function createRingCore(config, callbacks) {
    return new RingQTECore(config, callbacks);
  }

  return {
    QTEConfigError,
    RingQTECore,
    createRingCore,
    validateConfig,
    STATES,
  };
});
