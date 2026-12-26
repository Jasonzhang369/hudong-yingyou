/* global window, document, performance, requestAnimationFrame, cancelAnimationFrame, Image */
(function (root) {
  'use strict';

  const Core = root.SacredQTECore;
  if (!Core) throw new Error('SacredQTECore must be loaded before qte-view.js');

  const NS = 'http://www.w3.org/2000/svg';
  const TAU = Math.PI * 2;

  function svgEl(name, attributes) {
    const node = document.createElementNS(NS, name);
    if (attributes) {
      for (const key of Object.keys(attributes)) {
        node.setAttribute(key, String(attributes[key]));
      }
    }
    return node;
  }

  function point(cx, cy, radius, deg) {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + Math.cos(rad) * radius, y: cy + Math.sin(rad) * radius };
  }

  function segmentPath(cx, cy, radius, bandWidth, gapDeg, centerDeg, segments) {
    const step = 360 / segments;
    const span = step - gapDeg;
    const start = centerDeg - span / 2;
    const end = centerDeg + span / 2;
    const outer = radius;
    const inner = radius - bandWidth;
    const os = point(cx, cy, outer, start);
    const oe = point(cx, cy, outer, end);
    const ie = point(cx, cy, inner, end);
    const is = point(cx, cy, inner, start);
    const large = span > 180 ? 1 : 0;
    return [
      `M ${os.x.toFixed(3)} ${os.y.toFixed(3)}`,
      `A ${outer} ${outer} 0 ${large} 1 ${oe.x.toFixed(3)} ${oe.y.toFixed(3)}`,
      `L ${ie.x.toFixed(3)} ${ie.y.toFixed(3)}`,
      `A ${inner} ${inner} 0 ${large} 0 ${is.x.toFixed(3)} ${is.y.toFixed(3)}`,
      'Z',
    ].join(' ');
  }

  function scratchPath(cx, cy, radius, bandWidth, centerDeg) {
    const inner = radius - bandWidth;
    const outer = radius;
    const points = [
      point(cx, cy, inner + 2, centerDeg - 1.4),
      point(cx, cy, inner + bandWidth * 0.28, centerDeg + 2.8),
      point(cx, cy, inner + bandWidth * 0.48, centerDeg - 2.1),
      point(cx, cy, inner + bandWidth * 0.7, centerDeg + 1.7),
      point(cx, cy, outer - 2, centerDeg - 1.2),
    ];
    return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
  }

  function mountRingQTE(mount, config, callbacks) {
    if (!mount || !(mount instanceof Element)) {
      throw new TypeError('mountRingQTE needs a mount Element');
    }
    const cbs = callbacks || {};
    const settings = Core.validateConfig(config);
    const { center, radius, bandWidth, segments, markSegment, gapDeg } = settings;
    const cx = center.x;
    const cy = center.y;
    const hitRadius = radius + settings.hitPaddingPx;

    const root = document.createElement('div');
    root.className = 'qte-view';
    root.style.setProperty('--qte-cx', `${cx}px`);
    root.style.setProperty('--qte-cy', `${cy}px`);
    mount.innerHTML = '';
    mount.appendChild(root);

    const svg = svgEl('svg', {
      class: 'qte-svg',
      viewBox: '0 0 1280 720',
      preserveAspectRatio: 'xMidYMid meet',
      'aria-hidden': 'true',
    });

    const scaleGroup = svgEl('g', { class: 'qte-scale' });
    scaleGroup.style.transformOrigin = `${cx}px ${cy}px`;
    scaleGroup.style.transformBox = 'view-box';
    const ringGroup = svgEl('g', { class: 'qte-rotor' });
    const step = 360 / segments;
    // 固定十二格：第一格在顶部，顺时针一格一格填充。
    const segmentBase = -90;
    const segmentGroups = [];

    for (let index = 1; index <= segments; index += 1) {
      const centerDeg = segmentBase + (index - 1) * step;
      const group = svgEl('g', {
        class: 'qte-segment',
        'data-index': index,
      });
      const path = svgEl('path', {
        class: 'qte-segment-fill',
        d: segmentPath(cx, cy, radius, bandWidth, gapDeg, centerDeg, segments),
      });
      group.appendChild(path);
      ringGroup.appendChild(group);
      segmentGroups.push(group);
    }

    const innerEdge = svgEl('circle', {
      cx, cy, r: radius - bandWidth,
      fill: 'none',
      stroke: 'rgba(230,236,238,0.18)',
      'stroke-width': 1,
      'pointer-events': 'none',
    });
    ringGroup.appendChild(innerEdge);

    const outerEdge = svgEl('circle', {
      class: 'qte-outer-edge',
      cx, cy, r: radius,
      fill: 'none',
      'pointer-events': 'none',
    });

    const hit = svgEl('circle', {
      class: 'qte-hit',
      cx, cy, r: hitRadius,
      fill: 'transparent',
      'pointer-events': 'all',
      tabindex: '0',
      focusable: 'true',
      role: 'button',
      'aria-label': '按下红按钮',
    });

    scaleGroup.appendChild(ringGroup);
    svg.appendChild(scaleGroup);
    svg.appendChild(outerEdge);
    svg.appendChild(hit);
    root.appendChild(svg);

    const buttonLabel = document.createElement('div');
    buttonLabel.className = 'qte-button-label';
    buttonLabel.textContent = settings.buttonLabel || '清除';
    buttonLabel.style.left = `${cx}px`;
    buttonLabel.style.top = `${cy + 24}px`;
    root.appendChild(buttonLabel);

    let destroyed = false;
    let started = false;
    let rafId = null;
    let hintTimer = null;
    let hintRemoveTimer = null;
    let hintEl = null;
    let hintAt = 0;
    let pressTimer = null;
    let pulseTimer = null;
    let paused = false;

    const core = new Core.RingQTECore(settings, {
      onFeedback(event) {
        if (destroyed) return;
        applyFeedback(event);
        if (typeof cbs.onFeedback === 'function') cbs.onFeedback(event);
      },
      onResult(result, meta) {
        if (destroyed) return;
        applyResult(result);
        if (typeof cbs.onResult === 'function') cbs.onResult(result, meta);
      },
    });

    function setClass(name, value) {
      root.classList.toggle(name, Boolean(value));
    }

    function clearTransientTimer(timer) {
      if (timer != null) clearTimeout(timer);
    }

    function pulseMark() {
      setClass('is-marking', true);
      clearTransientTimer(pulseTimer);
      pulseTimer = setTimeout(() => {
        if (!destroyed) setClass('is-marking', false);
      }, 180);
    }

    function pressFlash() {
      setClass('is-pressed', true);
      clearTransientTimer(pressTimer);
      pressTimer = setTimeout(() => {
        if (!destroyed) setClass('is-pressed', false);
      }, 80);
    }

    function applyFeedback(event) {
      if (event.type === 'start') {
        setClass('is-started', true);
      } else if (event.type === 'mark') {
        pulseMark();
      } else if (event.type === 'press') {
        pressFlash();
      } else if (event.type === 'first') {
        setClass('is-first', true);
      } else if (event.type === 'second') {
        setClass('is-second', true);
      } else if (event.type === 'miss') {
        setClass('is-miss', true);
      }
    }

    function applyResult(result) {
      setClass('is-result', true);
      if (result === 'first') setClass('is-first', true);
      if (result === 'second') setClass('is-second', true);
      if (result === 'miss') setClass('is-miss', true);
    }

    function showHint() {
      hintEl = document.createElement('div');
      hintEl.className = 'qte-hint';
      hintEl.textContent = '看到刻痕再按';
      hintAt = performance.now();
      root.appendChild(hintEl);
      hintTimer = setTimeout(() => {
        if (destroyed || !hintEl) return;
        hintEl.classList.add('is-fading');
      }, settings.retry.hintDurationMs);
      hintRemoveTimer = setTimeout(() => {
        if (hintEl && hintEl.parentNode) hintEl.parentNode.removeChild(hintEl);
        hintEl = null;
      }, settings.retry.hintDurationMs + 220);
    }

    function frame(now) {
      if (destroyed) return;
      const snapshot = core.tick(now);
      if (hintEl && now - hintAt > settings.retry.hintDurationMs + 220) {
        if (hintEl.parentNode) hintEl.parentNode.removeChild(hintEl);
        hintEl = null;
      }
      applySnapshot(snapshot);
      if (snapshot.state === 'DONE' || snapshot.state === 'ABORTED'
          || snapshot.state === 'DESTROYED' || snapshot.state === 'IDLE') {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(frame);
    }

    function applySnapshot(snapshot) {
      const filled = Math.min(
        segments,
        Math.max(0, Math.floor(snapshot.elapsedMs / (settings.durationMs / segments)))
      );
      segmentGroups.forEach((group, index) => {
        group.classList.toggle('is-filled', index < filled);
      });
      root.dataset.state = snapshot.state;
      if (snapshot.paused) setClass('is-paused', true);
      else setClass('is-paused', false);
    }

    function startRaf() {
      if (rafId == null && !destroyed) rafId = requestAnimationFrame(frame);
    }

    function stopRaf() {
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function press(now) {
      if (destroyed || !started) return false;
      return core.press(typeof now === 'number' ? now : performance.now());
    }

    function onPointerDown(event) {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      press(performance.now());
    }

    function onKeyDown(event) {
      if (event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== ' ' && event.key !== 'Spacebar' && event.key !== 'Enter') return;
      event.preventDefault();
      press(performance.now());
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') pause();
      else resume();
    }

    function pause() {
      if (destroyed || paused) return;
      paused = true;
      core.pause(performance.now());
      applySnapshot(core.getSnapshot());
      setClass('is-paused', true);
      stopRaf();
    }

    function resume() {
      if (destroyed || !paused) return;
      paused = false;
      core.resume(performance.now());
      setClass('is-paused', false);
      startRaf();
    }

    function onWindowBlur() {
      pause();
    }

    function onWindowFocus() {
      resume();
    }

    hit.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    hit.addEventListener('pointerenter', () => setClass('is-hover', true));
    hit.addEventListener('pointerleave', () => setClass('is-hover', false));
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);

    function cleanup() {
      destroyed = true;
      stopRaf();
      clearTransientTimer(hintTimer);
      clearTransientTimer(hintRemoveTimer);
      clearTransientTimer(pressTimer);
      clearTransientTimer(pulseTimer);
      hit.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      core.destroy();
      if (root.parentNode) root.parentNode.removeChild(root);
    }

    function destroy() {
      cleanup();
    }

    function abort() {
      if (destroyed) return;
      core.abort();
      cleanup();
    }

    const controller = {
      start(options) {
        if (destroyed || started) return core.getSnapshot();
        const opts = options || {};
        started = true;
        root.classList.add('is-started');
        core.start({ attempt: opts.attempt || 1, showHint: Boolean(opts.showHint) }, performance.now());
        applySnapshot(core.getSnapshot());
        startRaf();
        try { hit.focus({ preventScroll: true }); } catch (e) { /* non-fatal */ }
        return core.getSnapshot();
      },
      abort,
      destroy,
      pause,
      resume,
      getSnapshot() {
        return core.getSnapshot();
      },
      /** only for the standalone demo / tests; not part of the player contract */
      pressNow(now) {
        return press(now);
      },
    };

    return controller;
  }

  root.SacredQTE = {
    mountRingQTE,
  };
})(typeof window !== 'undefined' ? window : globalThis);
