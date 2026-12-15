"use strict";

(() => {
  const root = document.documentElement;
  const main = document.querySelector("main");
  const furniture = document.querySelector("#furniture");
  const back = document.querySelector("#back");
  const forward = document.querySelector("#forward");
  const progress = document.querySelector(".progress");
  const position = document.querySelector("#position");
  const announce = document.querySelector("#announcement");
  const theme = document.querySelector("#theme");
  const motion = document.querySelector("#motion");
  const traces = document.querySelector("#traces");
  const frontLayer = document.getElementById("current");
  const flowPaths = Array.from(frontLayer.querySelectorAll("path"));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const stacked = matchMedia(
    "(max-width:850px) and (min-height:521px),(max-width:639px),(max-aspect-ratio:1/1)",
  );
  const compact = matchMedia("(pointer:coarse),(max-height:520px)");
  const mast = furniture.querySelector(".mast");
  const chapters = Array.from(main.querySelectorAll(".chapter"), (element) => ({
    element,
    panel: element.querySelector(".spread"),
    edge: mountEdge(element),
    label: element.dataset.name,
    heading: element.querySelector("h1,h2"),
    ink: element.querySelector(".ink"),
    photo: element.querySelector(".photo img"),
    visual: element.querySelector(".visual"),
    prose: element.querySelector(".prose"),
    reverse: element.classList.contains("reverse"),
  }));
  const controls = [".mark", ".settings", ".turns", ".progress"].map((selector) =>
    furniture.querySelector(selector),
  );
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
  const smooth = (value) => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };
  function getPreference(key) {
    try {
      return localStorage.getItem("portfolio-" + key);
    } catch {
      return null;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem("portfolio-" + key, value);
    } catch {
      /* Storage is optional. */
    }
  }

  let width = 0,
    height = 0,
    safeTop = 0,
    safeBottom = 0;
  let currentIndex = -1,
    frame = 0,
    travel = 0;
  let readingEnd = null;
  let hasMotion =
    getPreference("motion") === "on" || (!reduced.matches && getPreference("motion") !== "off");
  let lastScroll = 0,
    lastTime = 0,
    velocity = 0;
  let wheelTarget = null,
    touchLimit = Infinity;
  let wheelLimit = 0,
    lastWheel = -Infinity;
  let targetX = 0,
    targetY = 0,
    pointerX = 0,
    pointerY = 0;
  let waveRequested = false,
    wave = null;

  // The contours, progress rail and WebGL highlight share one scroll coordinate.
  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(render);
  }
  function measure() {
    // Keep the same passage in view when the phone rotates or text reflows.
    const anchor = chapters[currentIndex];
    const restore = anchor && anchor.height && !travel && Math.abs(width - main.clientWidth) > 2;
    const part = restore ? (main.scrollTop - anchor.top) / anchor.height : 0;
    const wasEnd =
      currentIndex === chapters.length - 1 &&
      anchor &&
      anchor.top + anchor.height - height - main.scrollTop < 5;
    width = main.clientWidth;
    height = main.clientHeight;
    if (wheelTarget !== null) wheelTarget = Math.min(wheelTarget, main.scrollHeight - height);
    touchLimit = Infinity;
    safeTop = mast.getBoundingClientRect().bottom;
    safeBottom = furniture.querySelector(".foot").getBoundingClientRect().top;
    for (const item of chapters) {
      item.top = item.element.offsetTop;
      item.height = item.element.offsetHeight;
      item.artHeight = item.visual.offsetHeight;
      item.proseY = item.prose.offsetTop;
      item.visualY = item.visual.offsetTop;
      item.lastSplit = null;
      if (stacked.matches) {
        for (const block of [item.prose, item.visual]) {
          block.style.maskImage = "";
          block.style.transform = "";
        }
      }
    }
    if (restore) {
      wheelTarget = null;
      main.scrollTop = wasEnd ? main.scrollHeight - height : anchor.top + part * anchor.height;
    }
    traces.setAttribute("viewBox", "0 0 " + width + " " + height);
    wave?.resize(width, height);
    lastScroll = main.scrollTop;
    schedule();
  }

  function updateNavigation(index, scroll) {
    const item = chapters[index];
    const bottom = item.top + item.height - height;
    const finalChapter = index === chapters.length - 1;
    const rest = bottom - scroll;
    const needsMore = item.height > height + 1 && rest > (finalChapter ? 4 : stacked.matches ? 18 : 12);
    const nextEnd = needsMore ? bottom : null;
    if (currentIndex === index && readingEnd === nextEnd) return;
    readingEnd = nextEnd;
    currentIndex = index;
    const first = index === 0,
      last = finalChapter && !needsMore;
    furniture.classList.toggle("first", first);
    furniture.classList.toggle("last", last);
    back.hidden = first;
    const buttonText = last ? "Start again" : needsMore ? "Read on" : "Continue";
    forward.querySelector(".wide").textContent = first ? "Scroll to begin" : buttonText;
    forward.querySelector(".narrow").textContent = first ? "Swipe to begin" : buttonText;
    const nextLabel = needsMore
      ? "Continue reading " + item.label
      : "Continue to " + chapters[index + 1]?.label;
    forward.setAttribute("aria-label", last ? "Start the story again" : nextLabel);
    position.textContent = String(index + 1).padStart(2, "0");
    const caption = chapters[index].label + ", " + (index + 1) + " of " + chapters.length;
    progress.setAttribute("aria-valuenow", index + 1);
    progress.setAttribute("aria-valuetext", caption);
    announce.textContent = caption;
  }

  // Each split stays in the page's coordinate space. A separate, full-width
  // liquid edge reveals the next page, including on touch-only devices.
  function mountEdge(element) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "flow-edge");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML =
      '<path fill="none" stroke="url(#metal)" stroke-width="1.6"/><path fill="none" stroke="url(#metal)" opacity=".8" stroke-width="1"/>';
    element.querySelector(".spread").append(svg);
    return svg;
  }
  const px = (x, y) => x.toFixed(1) + "px " + y.toFixed(1) + "px";
  const point = (x, y) => x.toFixed(1) + " " + y.toFixed(1);
  const line = (a) => "M" + a.join("L");
  const band = (a, b) => line(a) + "L" + b.slice().reverse().join("L") + "Z";
  const tau = 2 * Math.PI;
  let openingTime = 0;
  function drawSplit(item, swell, phase) {
    const mobile = stacked.matches,
      side = item.reverse ? -1 : 1;
    const angled = mobile ? (item.photo ? item.artHeight : item.visualY) : width / 2;
    const samples = swell > 0.001 || (!mobile && Math.abs(pointerX) > 0.003) ? (mobile ? 34 : 54) : 1;
    const clip = [],
      seam = [],
      echo = [];
    for (let j = 0; j <= samples; j++) {
      const k = j / samples,
        ribbon = Math.sin(5.8 * k + phase) + 0.26 * Math.sin(10.4 * k - phase * 1.36);
      const gap = 0.5 + 0.5 * Math.sin(7.1 * k - phase);
      if (mobile) {
        const x = width * k;
        const y = angled + clamp(side * 8 * (1 - 2 * k) + 20 * swell * ribbon, -26, 26);
        clip.push(px(x, y));
        seam.push(point(x, y));
        echo.push(point(x, y - 5 - swell * (3 + 10 * gap)));
      } else {
        const y = item.height * k;
        const curl = 0.049 * swell * ribbon + 0.008 * pointerX * Math.sin(4 * k - pointerY * 1.4);
        const x = angled + width * side * (0.05 - 0.1 * k + curl);
        clip.push(px(x, y));
        seam.push(point(x, y));
        echo.push(point(x + side * width * (0.007 + 0.02 * swell * gap), y));
      }
    }
    const tail = mobile
      ? item.photo
        ? ",100% 0,0 0)"
        : ",100% 100%,0 100%)"
      : item.reverse
        ? ",0 100%,0 0)"
        : ",100% 100%,100% 0)";
    const polygon = "polygon(" + clip.join(",") + tail;
    if (polygon !== item.lastSplit) {
      item.ink.style.clipPath = polygon;
      item.edge.firstElementChild.setAttribute("d", line(seam));
      item.edge.lastElementChild.setAttribute("d", line(echo));
      item.lastSplit = polygon;
    }
  }
  function boundary(scroll) {
    return chapters.findIndex(
      (item, i) => i > 0 && item.top - scroll > 0.65 && item.top - scroll < height - 0.65,
    );
  }
  function release(item) {
    if (!item.moving) return;
    item.moving = false;
    item.panel.style.transform = "";
    item.panel.style.clipPath = "";
  }
  function mask(item, scroll, shift, edge, outgoing) {
    const y0 = item.top - scroll + shift;
    const coords = edge.map(([x, y]) => px(x, y - y0 + (outgoing ? 1.1 : -0.6)));
    item.panel.style.transform = "translate3d(0," + shift.toFixed(2) + "px,0)";
    item.panel.style.clipPath =
      "polygon(" + coords.join(",") + (outgoing ? ",100% 0,0 0)" : ",100% 100%,0 100%)");
    item.moving = true;
    return y0;
  }
  // One shared curve masks both pages. The two edge reflections run at
  // different speeds and thin out as the new page reaches its resting point.
  function liquidFront(index, scroll, t, power) {
    const phase = 1.7 * index - t * tau * 0.69;
    const swing = Math.min(height * 0.161, width * 0.257) * power;
    const depth = Math.min(height * 0.103, width * 0.134) * power;
    const contour = [],
      crest = [],
      trough = [],
      goldA = [],
      goldB = [],
      flash = [];
    const glassA = [],
      glassB = [];
    const metal = wave && !stacked.matches && !compact.matches;
    const n = stacked.matches ? 44 : 72;
    for (let i = 0; i <= n; i++) {
      const q = i / n,
        x = q * width;
      const a = Math.sin(q * 5.27 + phase);
      const b = Math.sin(q * 9.2 - phase * 0.86);
      const c = Math.cos(q * 6.84 + 1.54 * phase);
      const y = height * (1 - t) + swing * (0.76 * a + 0.265 * b + 0.22 * (q - 0.5));
      const high = y - depth * (0.55 + 0.29 * c + 0.14 * b),
        low = y + depth * (0.61 - 0.38 * b + 0.17 * a);
      const top = y - depth * (0.123 + 0.085 * b + 0.036 * c),
        bottom = y + depth * (0.136 + 0.102 * a - 0.03 * b);
      contour.push([x, y]);
      crest.push(point(x, high));
      trough.push(point(x, low));
      goldA.push(point(x, top));
      goldB.push(point(x, bottom));
      flash.push(point(x, top + 0.27 * (bottom - top)));
      if (metal) {
        glassA.push(px(x, high));
        glassB.push(px(x, low));
      }
    }
    const oldY = mask(chapters[index - 1], scroll, 0.8 * height * t, contour, true);
    const newY = mask(chapters[index], scroll, -0.8 * height * (1 - t), contour, false);
    const paths = [
      band(crest, goldA),
      band(goldB, trough),
      band(goldA, goldB),
      line(crest),
      line(flash),
      line(trough),
    ];
    flowPaths.forEach((el, i) => el.setAttribute("d", paths[i]));
    frontLayer.setAttribute("visibility", "visible");
    frontLayer.setAttribute("opacity", Math.min(1, power * 5));
    if (metal) {
      wave.canvas.style.opacity = power * 0.84;
      wave.canvas.style.clipPath = "polygon(" + glassA.concat(glassB.reverse()).join(",") + ")";
      wave.update(power, scroll / height, pointerX, pointerY, true);
    }
    return { oldY, newY, at: (q) => contour[Math.round(q * n)][1] };
  }

  function protectControls(element, top) {
    const start = safeTop - top;
    const end = safeBottom - top;
    element.style.maskImage =
      "linear-gradient(transparent " +
      start +
      "px, black " +
      (start + 11) +
      "px, black " +
      (end - 11) +
      "px, transparent " +
      end +
      "px)";
  }
  function render(now) {
    frame = 0;
    const dt = clamp(now - lastTime, 8, 50);
    if (wheelTarget !== null) {
      const left = wheelTarget - main.scrollTop;
      if (Math.abs(left) < 4 || !hasMotion) {
        main.scrollTop = wheelTarget;
        wheelTarget = null;
      } else {
        main.scrollTop += left * (1 - Math.exp(-dt / 92));
        schedule();
      }
    }
    const scroll = main.scrollTop,
      delta = scroll - lastScroll;
    lastTime = now;
    lastScroll = scroll;
    const damping = 1 - Math.exp(-dt / 112);
    velocity += ((hasMotion ? clamp((delta / dt) * 0.42, -1, 1) : 0) - velocity) * damping;
    if (Math.abs(velocity) < 0.003) velocity = 0;
    pointerX += (targetX - pointerX) * damping;
    pointerY += (targetY - pointerY) * damping;
    const next = hasMotion ? boundary(scroll) : -1;
    const t = next > 0 ? clamp(1 - (chapters[next].top - scroll) / height) : 0;
    const power = Math.sin(Math.PI * t);
    let sheet = null;
    if (next > 0) {
      sheet = liquidFront(next, scroll, t, power);
    } else {
      frontLayer.setAttribute("visibility", "hidden");
      if (wave) wave.canvas.style.opacity = "0";
    }
    const start = hasMotion ? clamp((now - openingTime) / 1580) : 1;
    const entry = (1 - smooth(start)) * 0.86;
    const mobile = stacked.matches;
    const onPhoto = [false, false, false, false];
    let active = 0,
      amount = 0;
    for (const [index, item] of chapters.entries()) {
      const top = item.top - scroll;
      if (top <= height * 0.48) active = index;
      if (top <= 0) amount = index + clamp(-top / item.height);
      const coming = next === index,
        going = next - 1 === index;
      if (!coming && !going) release(item);
      if (top + item.height <= 0 || top >= height) continue;
      const y0 = coming ? sheet.newY : going ? sheet.oldY : top;
      const swell = hasMotion ? Math.max(entry, power * 0.92, Math.abs(velocity) * 0.2) : 0;
      const phase = entry > 0.003 ? start * 5.9 : tau * (scroll / height) + index * 2.8;
      drawSplit(item, swell, phase);
      const draw = coming ? smooth((t - 0.38) / 0.62) : 1;
      item.visual.style.setProperty("--draw", draw);
      if (!mobile) {
        protectControls(item.prose, y0 + item.proseY);
        protectControls(item.visual, y0 + item.visualY);
      }
      if (!item.photo) continue;
      const size = mobile ? item.artHeight : item.height;
      const scale = 1 + (hasMotion ? 0.016 + 0.082 * swell : 0);
      item.photo.style.transform = hasMotion
        ? "translate3d(" +
          -pointerX * 0.55 +
          "%," +
          ((going ? -1 : 1) * 0.017 * size * power - pointerY * 2) +
          "px,0) scale(" +
          scale +
          ")"
        : "";
      for (let slot = 0; slot < 4; slot++) {
        const y = slot < 2 ? safeTop - 23 : safeBottom + 24;
        if (sheet && y > sheet.at(slot % 2 ? 0.87 : 0.13) !== coming) continue;
        const imageSide = mobile ? slot < 2 : (slot % 2 === 0) === item.reverse;
        if (imageSide && y >= y0 && y < y0 + size) onPhoto[slot] = true;
      }
    }
    updateNavigation(active, scroll);
    mast.classList.toggle("photo-mast", mobile && onPhoto[0]);
    controls.forEach((c, i) => c.classList.toggle("over-photo", onPhoto[i]));
    progress.style.setProperty("--done", clamp((amount + 1) / chapters.length));
    if (start < 1 || velocity || Math.abs(pointerX - targetX) + Math.abs(pointerY - targetY) > 0.003)
      schedule();
  }

  // A single plane shades just the small moving edge. All layout and charts are HTML.
  function enhance() {
    if (
      waveRequested ||
      !hasMotion ||
      stacked.matches ||
      compact.matches ||
      navigator.connection?.saveData ||
      (navigator.deviceMemory || 8) <= 2
    )
      return;
    waveRequested = true;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "low-power" });
    if (!gl) return;
    const script = document.createElement("script");
    script.src = "assets/vendor/liquid.min.js";
    script.onload = () => {
      try {
        wave = LiquidSurface.create(canvas, gl);
        traces.before(canvas);
        wave.resize(width, height);
        wave.enable(hasMotion && !stacked.matches && !compact.matches && !document.hidden);
        schedule();
      } catch {
        canvas.remove();
        wave = null;
      }
    };
    document.head.append(script);
  }

  function applyMotion() {
    openingTime = performance.now();
    root.classList.toggle("motion", hasMotion);
    motion.setAttribute("aria-pressed", String(hasMotion));
    document.querySelector("#motion-label").textContent = hasMotion ? "Motion on" : "Motion off";
    if (!hasMotion || stacked.matches) {
      if (!hasMotion) {
        finger = null;
        clearTimeout(settleTimer);
      }
      targetX = targetY = pointerX = pointerY = velocity = 0;
      cancelTravel();
    }
    if (hasMotion) {
      intent = 0;
      settleSoon();
    }
    enhance();
    wave?.enable(hasMotion && !stacked.matches && !compact.matches && !document.hidden);
    schedule();
  }
  function themeLabel() {
    const dark = root.dataset.theme === "dark";
    theme.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    document.querySelector('meta[name="theme-color"]').content = dark ? "#181A1B" : "#F8F9FA";
  }
  theme.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    save("industrial-theme", root.dataset.theme);
    themeLabel();
  });
  motion.addEventListener("click", () => {
    hasMotion = !hasMotion;
    save("motion", hasMotion ? "on" : "off");
    applyMotion();
  });
  reduced.addEventListener("change", () => {
    hasMotion = !reduced.matches && getPreference("motion") !== "off";
    applyMotion();
  });
  stacked.addEventListener("change", applyMotion);
  compact.addEventListener("change", applyMotion);
  document.addEventListener("visibilitychange", () => {
    wave?.enable(hasMotion && !stacked.matches && !compact.matches && !document.hidden);
    schedule();
  });
  window.addEventListener(
    "pointermove",
    (event) => {
      if (
        !hasMotion ||
        event.pointerType !== "mouse" ||
        stacked.matches ||
        document.querySelector("dialog[open]")
      )
        return;
      targetX = (event.clientX / width) * 2 - 1;
      targetY = (event.clientY / height) * 2 - 1;
      schedule();
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => {
    targetX = targetY = 0;
    schedule();
  });

  // Small trackpad movements keep their native precision. A fast fling can
  // advance one viewport, then continuous input gradually extends that range.
  function cancelTravel() {
    cancelAnimationFrame(travel);
    travel = 0;
    wheelTarget = null;
    touchLimit = Infinity;
    lastWheel = -Infinity;
  }
  function onWheel(event) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      !event.deltaY ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
      document.querySelector("dialog[open]")
    )
      return;
    if (travel) cancelTravel();
    touchLimit = Infinity;
    const delta = event.deltaY * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? height : 1);
    const now = performance.now();
    const gap = now - lastWheel;
    lastWheel = now;
    const y = main.scrollTop;
    const end = main.scrollHeight - height;
    if (gap > 170 || delta < 0) wheelLimit = y + height;
    else wheelLimit = Math.min(y + height, wheelLimit + (height * gap) / 1050);
    const maximum = Math.min(end, wheelLimit);
    const fine = event.deltaMode === 0 && Math.abs(delta) < 32;
    if ((fine || !hasMotion) && wheelTarget === null && y + delta <= maximum && main.contains(event.target))
      return;
    if (!event.cancelable) return;
    event.preventDefault();
    if (wheelTarget === null || (wheelTarget - y) * delta < 0) wheelTarget = y;
    wheelTarget = clamp(wheelTarget + delta, 0, maximum);
    schedule();
  }
  function visit(index, focus, destination = chapters[index]?.top) {
    if (travel || !chapters[index]) return;
    clearTimeout(settleTimer);
    cancelTravel();
    const start = main.scrollTop;
    const distance = destination - start;
    const started = performance.now();
    const duration =
      index === 0 && currentIndex === chapters.length - 1
        ? 0
        : clamp(Math.sqrt(Math.abs(distance) / height), 0.44, 1.05) * (stacked.matches ? 940 : 1080);
    function move(now) {
      const t = hasMotion && duration ? clamp((now - started) / duration) : 1;
      main.scrollTop = start + smooth(t) * distance;
      if (t < 1) {
        travel = requestAnimationFrame(move);
      } else {
        travel = 0;
        updateNavigation(index, main.scrollTop);
        schedule();
        if (focus) chapters[index].heading.focus({ preventScroll: true });
      }
    }
    move(started);
  }
  // Keep native scrolling within long chapters. If the gesture begins at
  // a chapter edge, let the reader drag the wave and settle it on release.
  let settleTimer = 0,
    finger = null,
    previousY = 0,
    intent = 0;
  function settle(threshold) {
    clearTimeout(settleTimer);
    if (!hasMotion || travel || wheelTarget !== null || finger || document.querySelector("dialog[open]"))
      return;
    const scroll = main.scrollTop;
    const i = boundary(scroll);
    if (i < 1) return;
    const span = chapters[i].top - scroll;
    const next =
      intent > 0 ? height - span >= threshold : intent < 0 ? span < threshold : span < height / 2;
    intent = 0;
    visit(next ? i : i - 1, false, next ? chapters[i].top : chapters[i].top - height);
  }
  function settleSoon() {
    clearTimeout(settleTimer);
    if (hasMotion && !travel && !finger)
      settleTimer = setTimeout(() => settle(Math.min(65, height * 0.14)), 175);
  }
  main.addEventListener(
    "scroll",
    () => {
      if (main.scrollTop > touchLimit) main.scrollTop = touchLimit;
      if (!travel && !finger) {
        intent = Math.sign(main.scrollTop - previousY) || intent;
        settleSoon();
      }
      previousY = main.scrollTop;
      schedule();
    },
    { passive: true },
  );
  window.addEventListener("wheel", onWheel, { passive: false });
  main.addEventListener(
    "touchstart",
    (event) => {
      cancelTravel();
      clearTimeout(settleTimer);
      const start = main.scrollTop;
      touchLimit = start + height;
      intent = 0;
      if (!hasMotion || event.touches.length !== 1 || (window.visualViewport?.scale || 1) > 1.01) {
        finger = null;
        return;
      }
      const pt = event.touches[0];
      finger = { x: pt.clientX, y: pt.clientY, start, drag: false, native: false };
    },
    { passive: true },
  );
  main.addEventListener(
    "touchmove",
    (event) => {
      if (!finger || finger.native) return;
      if (event.touches.length !== 1 || !event.cancelable || (window.visualViewport?.scale || 1) > 1.01) {
        finger.native = true;
        return;
      }
      const pt = event.touches[0],
        dy = finger.y - pt.clientY,
        dx = finger.x - pt.clientX;
      if (!finger.drag) {
        if (Math.abs(dy) < 4) return;
        const item = chapters[currentIndex];
        const edge = dy > 0 ? item.top + item.height - height : item.top;
        if (
          Math.abs(dx) > Math.abs(dy) ||
          (Math.abs(edge - finger.start) > 18 && boundary(finger.start) < 1)
        ) {
          finger.native = true;
          return;
        }
        finger.drag = true;
      }
      event.preventDefault();
      intent = Math.sign(dy);
      main.scrollTop = finger.start + clamp(dy * 0.88, -height, height);
    },
    { passive: false },
  );
  function endDrag() {
    const dragged = finger?.drag;
    finger = null;
    if (dragged) {
      touchLimit = Infinity;
      settle(Math.min(height * 0.105, 43));
    } else settleSoon();
  }
  main.addEventListener("touchend", endDrag, { passive: true });
  main.addEventListener("touchcancel", endDrag, { passive: true });
  main.addEventListener("scrollend", () => {
    touchLimit = Infinity;
  });
  for (const d of document.querySelectorAll("dialog")) d.addEventListener("close", settleSoon);
  function advance(focus) {
    if (readingEnd !== null) {
      visit(currentIndex, false, Math.min(readingEnd, main.scrollTop + height * 0.76));
    } else {
      visit((currentIndex + 1) % chapters.length, focus);
    }
  }
  forward.addEventListener("click", (event) => advance(event.detail === 0));
  function goBack(focus) {
    const item = chapters[currentIndex];
    if (main.scrollTop > item.top + height * 0.55 && item.height > height * 1.35) {
      visit(currentIndex, false, Math.max(item.top, main.scrollTop - height * 0.76));
    } else {
      visit(currentIndex - 1, focus);
    }
  }
  back.addEventListener("click", (event) => goBack(event.detail === 0));
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) return;
    if (event.key === " " && event.target.closest("button,a,input")) return;
    const direction = {
      ArrowDown: 1,
      ArrowUp: -1,
      ArrowLeft: -1,
      ArrowRight: 1,
      PageDown: 1,
      PageUp: -1,
      End: 1,
      " ": event.shiftKey ? -1 : 1,
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    if (["ArrowRight", "ArrowLeft", "End"].includes(event.key)) {
      if (event.repeat) return;
      if (direction < 0) goBack(true);
      else if (currentIndex < chapters.length - 1 || readingEnd !== null) advance(true);
      return;
    }
    cancelTravel();
    const step = event.key.startsWith("Arrow") ? 78 : height * 0.78;
    main.scrollBy({ top: direction * step, behavior: hasMotion ? "smooth" : "auto" });
  });
  // Evidence is a local detour. Closing it puts the reader back on the same page.
  function openSheet(key) {
    const dialog = document.getElementById("details-" + key);
    if (!dialog || dialog.open) return;
    cancelTravel();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  for (const button of document.querySelectorAll("[data-open]")) {
    button.addEventListener("click", () => openSheet(button.dataset.open));
  }
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.querySelector(".close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (e) => {
      if (e.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      )
        dialog.close();
    });
  }
  const lightbox = document.getElementById("lightbox");
  const lightImage = document.getElementById("light-image");
  let images = [],
    imageIndex = 0;
  function displayPhoto(delta) {
    if (!images.length) return;
    imageIndex = (imageIndex + delta + images.length) % images.length;
    const item = images[imageIndex];
    lightImage.src = item.href;
    lightImage.alt = item.querySelector("img").alt;
    document.getElementById("light-caption").textContent = item.dataset.caption;
    for (const b of lightbox.querySelectorAll(".light-tools button")) b.hidden = images.length < 2;
  }
  document.addEventListener("click", (event) => {
    const a = event.target.closest("a[data-image]");
    if (!a || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    images = Array.from(a.closest(".gallery-grid").querySelectorAll("a[data-image]"));
    imageIndex = images.indexOf(a);
    displayPhoto(0);
    lightbox.showModal();
  });
  document.getElementById("prev-image").addEventListener("click", () => displayPhoto(-1));
  document.getElementById("next-image").addEventListener("click", () => displayPhoto(1));
  let swipe = null;
  lightImage.addEventListener(
    "touchstart",
    (e) => {
      swipe = e.touches.length === 1 && (window.visualViewport?.scale || 1) <= 1.01 ? e.touches[0] : null;
    },
    { passive: true },
  );
  lightImage.addEventListener(
    "touchend",
    (e) => {
      if (!swipe || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - swipe.clientX;
      const dy = e.changedTouches[0].clientY - swipe.clientY;
      swipe = null;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.75) displayPhoto(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );
  lightImage.addEventListener("touchcancel", () => {
    swipe = null;
  });
  lightbox.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      displayPhoto(e.key === "ArrowLeft" ? -1 : 1);
    }
  });
  lightbox.addEventListener("close", () => {
    lightImage.removeAttribute("src");
    images = [];
  });

  root.classList.add("ready");
  main.before(furniture);
  measure();
  updateNavigation(0, main.scrollTop);
  themeLabel();
  applyMotion();
  window.addEventListener("resize", measure);
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(measure);
    for (const chapter of chapters) observer.observe(chapter.element);
  }
  document.fonts?.ready.then(measure);
  if (new URLSearchParams(location.search).get("gallery") === "edit") {
    const editor = document.createElement("script");
    editor.src = "gallery-editor.js";
    editor.onload = () => openSheet("gallery");
    document.head.append(editor);
  }
})();
