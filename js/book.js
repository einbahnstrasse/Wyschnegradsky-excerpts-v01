/* Wyschnegradsky book site: the viewer.

   window.BOOK (js/book.data.js) holds:
     pages:    [{scan, book, img, w, h, examples: [name, ...]}]   in scan order
     examples: {name: {title, section, page, scan, seconds, audio, bach,
                       zone: [x0, y0, x1, y1], button: [cx, cy],
                       timeline: [[ms, xFrom, xTo], ...]}}
   All positions are fractions of the page, so the hotspots scale with it.

   One <audio> plays one example at a time. While it plays, the zone stays
   outlined, the button shows a stop sign and a progress ring, and a band
   follows the notes (the timeline). */

(function () {
  "use strict";

  const BOOK = window.BOOK;
  const $ = (id) => document.getElementById(id);

  const els = {
    img: $("page-img"),
    layer: $("layer"),
    label: $("page-label"),
    prev: $("prev"),
    next: $("next"),
    playPage: $("play-page"),
    list: $("ex-list"),
    panelHead: $("panel-head"),
    panelEmpty: $("panel-empty"),
    now: $("now"),
    nowTitle: $("now-title"),
    nowTime: $("now-time"),
    strip: $("strip"),
    about: $("about"),
    audio: $("audio"),
  };

  const RING = 2 * Math.PI * 10.5;       // circumference of the progress ring (r = 10.5 in a 24 box)

  const state = {
    index: 0,            // the page shown, an index into BOOK.pages
    playing: null,       // the name of the example playing
    last: null,          // the last example played (Space plays it again)
    queue: [],           // the examples still to play ("Play page")
    pageMode: false,     // "Play page" is running
    nodes: {},           // name -> {zone, playhead, button, item, itemButton}
    raf: 0,
  };

  /* ---------- small helpers ---------- */

  function pageLabel(page) {
    return page.book === "cover" ? "Cover" : "Page " + page.book;
  }

  function clock(sec) {
    const s = Math.max(0, Math.round(sec));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function pct(f) {
    return (f * 100).toFixed(3) + "%";
  }

  function svg(markup) {
    const t = document.createElement("template");
    t.innerHTML = markup.trim();
    return t.content.firstChild;
  }

  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>';

  // the play button's face: play triangle or stop square, inside a progress ring
  const BUTTON_FACE =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle class="ring-track" cx="12" cy="12" r="10.5"/>' +
    '<circle class="ring" cx="12" cy="12" r="10.5" transform="rotate(-90 12 12)"' +
    ' stroke-dasharray="' + RING + '" stroke-dashoffset="' + RING + '"/>' +
    '<path class="icon icon-play" d="M10 7.8l6.4 4.2-6.4 4.2z"/>' +
    '<rect class="icon icon-stop" x="8.6" y="8.6" width="6.8" height="6.8" rx="1"/>' +
    "</svg>";

  /* ---------- hover: the zone, the button and the list item light together ---------- */

  function setHover(name, on) {
    const n = state.nodes[name];
    if (!n) return;
    n.zone.classList.toggle("is-hover", on);
    n.button.classList.toggle("is-hover", on);
    n.item.classList.toggle("is-hover", on);
  }

  function hoverable(el, name) {
    el.addEventListener("pointerenter", () => setHover(name, true));
    el.addEventListener("pointerleave", () => setHover(name, false));
  }

  /* ---------- building a page ---------- */

  function buildHotspot(name) {
    const ex = BOOK.examples[name];
    const [x0, y0, x1, y1] = ex.zone;

    // the zone over the notation
    const zone = document.createElement("div");
    zone.className = "zone";
    zone.style.left = pct(x0);
    zone.style.top = pct(y0);
    zone.style.width = pct(x1 - x0);
    zone.style.height = pct(y1 - y0);
    zone.addEventListener("click", () => toggle(name));
    hoverable(zone, name);

    const playhead = document.createElement("div");
    playhead.className = "playhead";
    zone.appendChild(playhead);

    // the button in the white space beside it
    const button = document.createElement("button");
    button.className = "play";
    button.type = "button";
    button.style.left = pct(ex.button[0]);
    button.style.top = pct(ex.button[1]);
    button.style.width = pct(ex.button[2]);      // its size, as a fraction of the page (smaller where space is short)
    button.setAttribute("aria-label", "Play " + ex.section + " " + ex.title);
    // no floating label over the page (it would cover the notation): the list
    // beside the page lights the example's entry, and the browser's own tooltip names it
    button.title = ex.section + "  " + ex.title + "  (" + clock(ex.seconds) + ")";
    button.appendChild(svg(BUTTON_FACE));
    button.addEventListener("click", (e) => { e.stopPropagation(); toggle(name); });
    hoverable(button, name);

    els.layer.append(zone, button);
    return { zone, playhead, button };
  }

  function buildItem(name, n) {
    const ex = BOOK.examples[name];
    const li = document.createElement("li");
    li.className = "ex-item";

    const play = document.createElement("button");
    play.className = "ex-play";
    play.type = "button";
    play.setAttribute("aria-label", "Play " + ex.title);
    play.innerHTML = ICON_PLAY;

    const title = document.createElement("div");
    title.className = "ex-title";
    title.textContent = ex.title;

    const meta = document.createElement("div");
    meta.className = "ex-meta";
    const sec = document.createElement("span");
    sec.textContent = ex.section;
    const time = document.createElement("span");
    time.textContent = clock(ex.seconds);
    meta.append(sec, time);
    if (BOOK.showBach !== false) {            // the listening edition leaves the bach.roll files out
      const bach = document.createElement("a");
      bach.href = ex.bach;
      bach.download = "";
      bach.textContent = "bach.roll";
      bach.title = "The notation as a bach.roll file (Max)";
      bach.addEventListener("click", (e) => e.stopPropagation());
      meta.append(bach);
    }

    li.append(play, title, meta);
    li.addEventListener("click", () => toggle(name));
    hoverable(li, name);
    n.item = li;
    n.itemButton = play;
    return li;
  }

  function showPage(index, push) {
    index = Math.max(0, Math.min(BOOK.pages.length - 1, index));
    const page = BOOK.pages[index];
    halt();
    state.index = index;

    els.img.src = page.img;
    els.img.width = page.w;
    els.img.height = page.h;
    els.img.alt = pageLabel(page) + " of the Manual of Quarter-Tone Harmony";
    els.label.textContent = pageLabel(page);
    els.prev.disabled = index === 0;
    els.next.disabled = index === BOOK.pages.length - 1;

    // hotspots and list
    els.layer.replaceChildren();
    els.list.replaceChildren();
    state.nodes = {};
    for (const name of page.examples) {
      const n = buildHotspot(name);
      state.nodes[name] = n;
      els.list.appendChild(buildItem(name, n));
    }

    const count = page.examples.length;
    els.panelHead.textContent = count ? "On this page (" + count + ")" : "On this page";
    els.panelEmpty.hidden = count > 0;
    els.panelEmpty.textContent = page.scan >= 11
      ? "These examples are still to be transcribed."
      : "No musical examples on this page.";
    els.playPage.disabled = count === 0;

    // the strip
    for (const t of els.strip.children) {
      t.classList.toggle("is-current", Number(t.dataset.index) === index);
    }
    const cur = els.strip.children[index];
    if (cur) cur.scrollIntoView({ block: "nearest", inline: "nearest" });

    // the neighbours, ahead of time
    for (const k of [index - 1, index + 1]) {
      if (BOOK.pages[k]) new Image().src = BOOK.pages[k].img;
    }

    if (push !== false) {
      history.replaceState(null, "", "#page-" + (page.book === "cover" ? "cover" : page.book));
    }
  }

  function buildStrip() {
    BOOK.pages.forEach((page, i) => {
      const b = document.createElement("button");
      b.className = "thumb";
      b.type = "button";
      b.dataset.index = i;
      b.title = pageLabel(page) + (page.examples.length ? " · " + page.examples.length + " examples" : "");
      const img = document.createElement("img");
      img.src = page.img;
      img.loading = "lazy";
      img.alt = "";
      const num = document.createElement("span");
      num.className = "thumb-num";
      num.textContent = page.book === "cover" ? "cover" : page.book;
      b.append(img, num);
      if (page.examples.length) {
        const badge = document.createElement("span");
        badge.className = "thumb-badge";
        badge.textContent = page.examples.length;
        b.appendChild(badge);
      }
      b.addEventListener("click", () => showPage(i));
      els.strip.appendChild(b);
    });
  }

  /* ---------- playing ---------- */

  // stop everything, "Play page" included
  function halt() {
    state.queue = [];
    setPageMode(false);
    stop();
  }

  function setPageMode(on) {
    state.pageMode = on;
    els.playPage.classList.toggle("is-on", on);
    els.playPage.querySelector("span").textContent = on ? "Stop" : "Play page";
  }

  function toggle(name) {
    const same = state.playing === name;
    halt();
    if (!same) play(name);
  }

  function play(name) {
    stop();
    const ex = BOOK.examples[name];
    const n = state.nodes[name];
    state.playing = name;
    state.last = name;
    els.audio.src = ex.audio;
    els.audio.currentTime = 0;
    const p = els.audio.play();
    if (p && p.catch) p.catch(() => stop());

    if (n) {
      n.zone.classList.add("is-playing");
      n.button.classList.add("is-playing");
      n.button.setAttribute("aria-label", "Stop " + ex.title);
      n.item.classList.add("is-playing");
      n.itemButton.innerHTML = ICON_STOP;
      placePlayhead(n, ex, 0);
    }
    els.now.hidden = false;
    els.nowTitle.textContent = ex.section + " " + ex.title;
    tick();
  }

  function stop() {
    cancelAnimationFrame(state.raf);
    const name = state.playing;
    state.playing = null;
    els.audio.pause();
    els.now.hidden = true;
    const n = name && state.nodes[name];
    if (!n) return;
    n.zone.classList.remove("is-playing");
    n.button.classList.remove("is-playing");
    n.button.setAttribute("aria-label", "Play " + BOOK.examples[name].title);
    n.item.classList.remove("is-playing");
    n.itemButton.innerHTML = ICON_PLAY;
    n.button.querySelector(".ring").style.strokeDashoffset = RING;
  }

  // the band over the notes sounding at time ms
  function placePlayhead(n, ex, ms) {
    const tl = ex.timeline;
    let k = 0;
    while (k + 1 < tl.length && tl[k + 1][0] <= ms) k++;
    // the timeline holds each struck chord's own span (its noteheads, measured
    // on the page by build_book_site.py), so the band sits on exactly that chord
    const [x0, , x1] = ex.zone;
    const w = x1 - x0;
    const a = (tl[k][1] - x0) / w;
    const b = (tl[k][2] - x0) / w;
    n.playhead.style.left = pct(Math.max(0, a));
    n.playhead.style.width = pct(Math.min(1, b) - Math.max(0, a));
  }

  function tick() {
    const name = state.playing;
    if (!name) return;
    const ex = BOOK.examples[name];
    const n = state.nodes[name];
    const t = els.audio.currentTime;
    const dur = els.audio.duration || ex.seconds;
    if (n) {
      placePlayhead(n, ex, t * 1000);
      n.button.querySelector(".ring").style.strokeDashoffset = RING * (1 - Math.min(1, t / dur));
    }
    els.nowTime.textContent = clock(t) + " / " + clock(dur);
    state.raf = requestAnimationFrame(tick);
  }

  els.audio.addEventListener("ended", () => {
    stop();
    const next = state.queue.shift();
    if (next && state.pageMode) {
      setTimeout(() => { if (state.pageMode && !state.playing) play(next); }, 700);
    } else {
      setPageMode(false);
    }
  });

  // every example of the page in reading order; pressed again, stops
  function playPage() {
    if (state.pageMode) { halt(); return; }
    const page = BOOK.pages[state.index];
    if (!page.examples.length) return;
    halt();
    state.queue = page.examples.slice(1);
    setPageMode(true);
    play(page.examples[0]);
  }

  /* ---------- wiring ---------- */

  els.prev.addEventListener("click", () => showPage(state.index - 1));
  els.next.addEventListener("click", () => showPage(state.index + 1));
  els.playPage.addEventListener("click", playPage);
  $("about-open").addEventListener("click", () => els.about.showModal());

  document.addEventListener("keydown", (e) => {
    if (els.about.open || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft") { showPage(state.index - 1); e.preventDefault(); }
    else if (e.key === "ArrowRight") { showPage(state.index + 1); e.preventDefault(); }
    else if (e.key === "Escape") halt();
    else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (state.playing) halt();
      else if (state.last && state.nodes[state.last]) play(state.last);
      else if (BOOK.pages[state.index].examples.length) play(BOOK.pages[state.index].examples[0]);
    }
  });

  // #page-14 opens book page 14; #p14.s33... opens the page of that example
  function fromHash() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (BOOK.examples[h]) return BOOK.pages.findIndex((p) => p.scan === BOOK.examples[h].scan);
    const m = h.match(/^page-(\w+)$/);
    if (m) {
      const i = BOOK.pages.findIndex((p) => String(p.book) === m[1]);
      if (i >= 0) return i;
    }
    // no page asked for: the first page with examples
    return BOOK.pages.findIndex((p) => p.examples.length);
  }

  window.addEventListener("hashchange", () => {
    const i = fromHash();
    if (i !== state.index) showPage(i, false);
  });

  if (BOOK.showBach === false) {
    const p = document.getElementById("about-files");
    if (p) p.remove();
  }

  buildStrip();
  showPage(fromHash(), false);
})();
