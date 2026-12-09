// "What each part contributes": each button plays one condition beside the full system on the same throw, and
// hovering, focusing or tapping it opens a diagram of what that condition changes (templates from tools/build_bench_art.py).
// Also opens an object's rendered throws from the catalog.

(async () => {
  const pairs = await (await fetch("static/bench.json")).json();

  const CONDITIONS = [
    { key: "geometry", label: "Simulator geometry", value: 71.7, note: "The controller gets the object's exact shape from the simulator instead of from the camera, and does no better than with vision." },
    { key: "supervised", label: "Supervised predictor", value: 66.1, note: "The vision module is trained only to copy the exact shape, skipping the final round of training on catching itself." },
    { key: "tracker", label: "Ballistic tracker", value: 60.6, note: "A classical tracker treats the object as a ball and predicts its flight. The hands reach it, then lose it." },
    { key: "analytic", label: "Analytic surface", value: 18.8, note: "A hand-built estimate of the nearest visible surface replaces the learned one. The hands reach the object, then lose it." },
    { key: "frozen", label: "Depth frozen", value: 1.2, display: "≤1.2", note: "The camera image stops updating early in the flight. Shuffled or delayed images fail the same way." },
    { key: "history", label: "Three frames", value: 16.0, note: "Retrained without being told how fast the object is closing on each hand, it has to work that out from three recent frames." },
    { key: "single", label: "One frame", value: 0, display: "0.0", note: "With a single frame and no closing speed, the controller never learns to catch." },
    { key: "legs_off", base: "legs_on", baseName: "All joints commanded, 68.8%", label: "No legs", value: 0, display: "0.0", note: "The legs stop receiving commands. The hands still reach the object just as often, but the robot falls before it can hold on." },
  ];

  const root = document.querySelector(".bench");
  const list = root.querySelector(".bench-list");
  const note = root.querySelector(".bench-note");
  const [baseVideo, testVideo] = root.querySelectorAll(".bench-stage video");
  const [baseMark, testMark] = root.querySelectorAll(".bench-stage .mark");
  const baseName = root.querySelector('[data-out="base-name"]');
  const testName = root.querySelector('[data-out="test-name"]');
  const throwButtons = root.querySelectorAll("button[data-throw]");
  const pop = Object.assign(document.createElement("div"), { className: "bench-pop", id: "bench-pop", hidden: true });
  pop.setAttribute("role", "tooltip");
  root.append(pop);
  let popFor = null;
  let outcomeAt = [0, 0];  // the simulation step each clip's outcome is decided, from bench.json
  const conditions = {};
  let condition = "geometry";
  let take = 0;
  let visible = false;

  for (const row of CONDITIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "bench-row";
    button.setAttribute("aria-pressed", "false");
    const label = document.createElement("span");
    label.className = "bench-label";
    label.textContent = row.label;
    const value = document.createElement("span");
    value.className = "bench-value";
    value.textContent = `${row.display ?? row.value.toFixed(1)}%`;
    const track = document.createElement("span");
    track.className = "bench-track";
    const bar = document.createElement("i");
    bar.style.width = `${row.value}%`;
    track.append(bar);
    button.append(label, value, track);
    // Mouse and pen show the diagram on hover, the keyboard on focus, and touch on tap, since touch has no hover.
    let touched = false;
    button.addEventListener("pointerdown", (event) => { touched = event.pointerType === "touch"; });
    button.addEventListener("pointerenter", (event) => { if (event.pointerType !== "touch") showPop(row.key); });
    button.addEventListener("pointerleave", (event) => { if (event.pointerType !== "touch") hidePop(); });
    button.addEventListener("focus", () => { if (button.matches(":focus-visible")) showPop(row.key); });
    button.addEventListener("blur", hidePop);
    button.addEventListener("click", () => {
      select(row.key);
      if (touched) showPop(row.key);
    });
    list.append(button);
    conditions[row.key] = { ...row, line: button };
  }

  // The diagram sits above its option, or below it when there is no room between the option and the sticky nav.
  function showPop(key) {
    const row = conditions[key];
    const head = document.createElement("header");
    head.append(Object.assign(document.createElement("strong"), { textContent: row.label }),
      Object.assign(document.createElement("span"), { textContent: `${row.display ?? row.value.toFixed(1)}%` }));
    pop.replaceChildren(head, document.getElementById(`art-${key}`).content.cloneNode(true));
    pop.hidden = false;
    const area = root.getBoundingClientRect();
    const item = row.line.getBoundingClientRect();
    const left = Math.max(0, Math.min(item.left + item.width / 2 - pop.offsetWidth / 2 - area.left, area.width - pop.offsetWidth));
    const navBottom = document.querySelector(".local-nav")?.getBoundingClientRect().bottom ?? 0;
    const above = item.top - pop.offsetHeight - 10 >= navBottom + 8;
    pop.style.left = `${left}px`;
    pop.style.top = `${above ? item.top - area.top - pop.offsetHeight - 10 : item.bottom - area.top + 10}px`;
    if (popFor && popFor !== key) conditions[popFor].line.removeAttribute("aria-describedby");
    row.line.setAttribute("aria-describedby", pop.id);
    popFor = key;
  }

  function hidePop() {
    if (!popFor) return;
    conditions[popFor].line.removeAttribute("aria-describedby");
    pop.hidden = true;
    popFor = null;
  }

  document.addEventListener("pointerdown", (event) => { if (!list.contains(event.target)) hidePop(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") hidePop(); });

  const setMark = (mark, held) => {
    mark.textContent = held ? "Held 2.0 s" : "No 2.0 s hold";
    mark.classList.toggle("lost", !held);
  };

  // Clips play their first 60 steps at half speed, so a clip's clock maps to simulation steps like this.
  const SLOW_STEPS = 60;
  const clipStep = (seconds) => {
    const frame = Math.floor(seconds * 50);
    return frame < SLOW_STEPS * 2 ? Math.floor(frame / 2) : SLOW_STEPS + frame - SLOW_STEPS * 2;
  };

  // Each label appears when its outcome is decided: the end of the 2.0 s hold, or the moment the failure shows.
  function showMarks() {
    const step = clipStep(baseVideo.currentTime);
    baseMark.classList.toggle("shown", step >= outcomeAt[0]);
    testMark.classList.toggle("shown", step >= outcomeAt[1]);
  }

  function markLoop() {
    if (visible) showMarks();
    requestAnimationFrame(markLoop);
  }
  requestAnimationFrame(markLoop);

  function load() {
    const pair = pairs[condition][take];
    baseVideo.poster = `static/img/bench/${pair.base}.jpg`;
    testVideo.poster = `static/img/bench/${pair.test}.jpg`;
    baseVideo.src = `static/video/bench/${pair.base}.mp4`;
    testVideo.src = `static/video/bench/${pair.test}.mp4`;
    setMark(baseMark, pair.baseHeld);
    setMark(testMark, pair.testHeld);
    outcomeAt = [pair.baseAt, pair.testAt];
    showMarks();
    if (visible && !window.egocatchPaused) {
      baseVideo.play().catch(() => {});
      testVideo.play().catch(() => {});
    }
  }

  function select(key) {
    condition = key;
    const row = conditions[key];
    for (const other of Object.values(conditions)) {
      other.line.setAttribute("aria-pressed", String(other === row));
    }
    note.replaceChildren(Object.assign(document.createElement("strong"), { textContent: `${row.label}. ` }), row.note);
    baseName.textContent = row.baseName ?? "Full system, 72.0%";
    testName.textContent = `${row.label}, ${row.display ?? row.value.toFixed(1)}%`;
    // Conditions have up to three throws, and the tabs show only the ones this condition has.
    take = 0;
    throwButtons.forEach((button, index) => {
      button.hidden = index >= pairs[key].length || pairs[key].length === 1;
      button.setAttribute("aria-checked", String(index === 0));
    });
    if (visible) load();
  }

  for (const button of throwButtons) {
    button.addEventListener("click", () => {
      take = Number(button.dataset.throw);
      for (const other of throwButtons) other.setAttribute("aria-checked", String(other === button));
      load();
    });
  }

  // Both clips share one length, so keeping the second on the first's clock keeps them on the same throw moment.
  testVideo.addEventListener("timeupdate", () => {
    if (Math.abs(testVideo.currentTime - baseVideo.currentTime) > 0.1) testVideo.currentTime = baseVideo.currentTime;
  });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !baseVideo.src) load();
    if (visible && !window.egocatchPaused) {
      baseVideo.play().catch(() => {});
      testVideo.play().catch(() => {});
    } else if (!visible) {
      baseVideo.pause();
      testVideo.pause();
    }
  }, { rootMargin: "200px 0px" }).observe(root.querySelector(".bench-stage"));

  select(condition);

  // An object's rendered throw, opened from the catalog.
  const dialog = document.querySelector(".trial-dialog");
  const dialogVideo = dialog.querySelector("video");
  const caption = dialog.querySelector('[data-out="trial"]');
  window.egocatchOpenTrial = (index, held) => {
    const number = String(index).padStart(2, "0");
    dialogVideo.poster = `static/img/trial/${number}.jpg`;
    dialogVideo.src = `static/video/trial/${number}.mp4`;
    caption.textContent = held ? "Held for 2.0 s" : "No 2.0 s hold";
    dialog.showModal();
    dialogVideo.play().catch(() => {});
  };
  dialog.addEventListener("close", () => { dialogVideo.pause(); dialogVideo.removeAttribute("src"); dialogVideo.load(); });
  dialog.querySelector(".close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
})();
