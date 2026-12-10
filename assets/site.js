"use strict";

const resultName = "Ours";
const thumb = path => path.replace(/\.mp4$/i, ".webp");
const spokenCaption = scene => scene.cap.replace("→", "to");

function makeButton(label, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function createPlayer(root, initiallyVisible = true) {
  root.querySelector(".playback-mount").append(
    document.getElementById("playback-template").content.cloneNode(true)
  );
  const title = root.querySelector(".player-title");
  const grid = root.querySelector(".video-grid");
  const toggle = root.querySelector(".play-toggle");
  const toggleLabel = toggle.querySelector("span");
  const timeline = root.querySelector(".timeline");
  const time = root.querySelector(".time");
  const speed = root.querySelector(".speed select");
  const status = root.querySelector(".player-status");
  let clips = [];
  let master = null;
  let playing = false;
  let animationFrame = 0;
  let playbackId = 0;
  let renderId = 0;
  let visible = initiallyVisible;
  let manuallyPaused = false;
  let loadCurrentScene;

  function updateTime() {
    const elapsed = master?.currentTime ?? 0;
    const duration = master?.duration ?? 0;
    timeline.value = elapsed;
    timeline.setAttribute("aria-valuetext", `${elapsed.toFixed(2)} of ${duration.toFixed(2)} seconds`);
    time.textContent = `${elapsed.toFixed(2)} / ${duration.toFixed(2)} s`;
  }

  function updateToggle() {
    const text = playing ? "Pause" : "Play";
    toggle.toggleAttribute("data-playing", playing);
    toggle.setAttribute("aria-label", text);
    toggleLabel.textContent = text;
  }

  function pause() {
    playbackId += 1;
    playing = false;
    cancelAnimationFrame(animationFrame);
    clips.forEach(clip => clip.pause());
    updateToggle();
    updateTime();
  }

  function seek(seconds) {
    clips.forEach(clip => { clip.currentTime = Math.min(seconds, clip.duration); });
    updateTime();
  }

  function sync(id) {
    if (!playing || id !== playbackId) return;
    for (const clip of clips) {
      if (clip === master || clip.seeking) continue;
      const expected = Math.min(master.currentTime, clip.duration);
      if (Math.abs(clip.currentTime - expected) > 0.075) clip.currentTime = expected;
    }
    updateTime();
    animationFrame = requestAnimationFrame(() => sync(id));
  }

  function resumeClips(id) {
    for (const clip of clips) {
      if (clip.currentTime >= clip.duration) continue;
      clip.play().catch(error => {
        if (playbackId !== id || error.name === "AbortError") return;
        pause();
        status.textContent = "Playback could not start. Press play to try again.";
      });
    }
  }

  function play() {
    if (!master || playing) return;
    if (master.ended || master.currentTime >= master.duration - 0.001) seek(0);
    playing = true;
    updateToggle();
    const id = ++playbackId;
    resumeClips(id);
    animationFrame = requestAnimationFrame(() => sync(id));
  }

  toggle.addEventListener("click", () => {
    if (playing) {
      manuallyPaused = true;
      pause();
    } else {
      manuallyPaused = false;
      status.textContent = "";
      play();
    }
  });

  timeline.addEventListener("input", () => {
    seek(Number(timeline.value));
    if (playing) resumeClips(playbackId);
  });

  speed.addEventListener("change", () => {
    clips.forEach(clip => { clip.playbackRate = Number(speed.value); });
  });

  function prepareClip(name, path, aspectRatio) {
    const tile = document.createElement("figure");
    tile.className = name === resultName ? "video-tile ours" : "video-tile";
    const label = document.createElement("figcaption");
    label.textContent = name === resultName ? "FreeMotion (ours)" : name === "Input" ? "Source motion" : name;
    const video = document.createElement("video");
    video.setAttribute("aria-label", label.textContent);
    video.style.setProperty("--clip-ratio", aspectRatio);
    video.poster = thumb(path);
    video.preload = "metadata";
    video.playsInline = true;
    video.muted = true;
    video.defaultMuted = true;
    video.playbackRate = Number(speed.value);
    tile.append(label, video);
    grid.append(tile);

    return () => new Promise(resolve => {
      video.addEventListener("loadedmetadata", () => resolve(video), { once: true });
      video.addEventListener("error", () => {
        label.textContent += " · unavailable";
        resolve(null);
      }, { once: true });
      video.src = path;
    });
  }

  function show(scene, featuredOnly = false) {
    const id = ++renderId;
    pause();
    master = null;
    clips = [];
    manuallyPaused = false;
    title.textContent = scene.cap;
    grid.replaceChildren();
    status.textContent = "";
    toggle.disabled = true;
    timeline.disabled = true;
    updateTime();

    const first = scene.rows.filter(([name]) => name === "Input" || name === resultName);
    const baselines = scene.rows.filter(([name]) => name !== "Input" && name !== resultName);
    const rows = featuredOnly ? first : [...first, ...baselines];
    const loaders = rows.map(([name, path]) => prepareClip(name, path, scene.ar));
    loadCurrentScene = async () => {
      loadCurrentScene = null;
      const loaded = await Promise.all(loaders.map(load => load()));
      if (id !== renderId) return;
      clips = loaded.filter(Boolean);
      clips.forEach(clip => { clip.playbackRate = Number(speed.value); });
      master = clips.reduce((longest, clip) => !longest || clip.duration > longest.duration ? clip : longest, null);
      if (loaded.some(clip => !clip)) status.textContent = "Some clips are unavailable.";
      if (!master) return;
      const loopSource = master;
      loopSource.addEventListener("ended", () => {
        if (!playing || master !== loopSource) return;
        seek(0);
        resumeClips(playbackId);
      });
      timeline.max = master.duration;
      updateTime();
      toggle.disabled = false;
      timeline.disabled = false;
      if (visible && !manuallyPaused) play();
    };
    if (visible) loadCurrentScene();
  }

  function setVisible(isVisible) {
    visible = isVisible;
    if (!visible) {
      pause();
      return;
    }
    loadCurrentScene?.();
    if (!manuallyPaused) play();
  }

  return { show, setVisible };
}

const showcase = document.getElementById("showcase");
const featuredPlayer = createPlayer(showcase);
const featuredExamples = [
  ["01", "Flamingo → Heron"],
  ["02", "Horse jump → Fox"],
  ["03", "Walking → Astronaut"]
];
const featuredControls = showcase.querySelector(".featured-options");
featuredExamples.forEach(([key, label], index) => {
  const scene = scenes.find(item => item.k === key);
  const button = makeButton(label, () => {
    if (button.getAttribute("aria-pressed") === "true") return;
    featuredControls.querySelector('[aria-pressed="true"]').setAttribute("aria-pressed", "false");
    button.setAttribute("aria-pressed", "true");
    featuredPlayer.show(scene, true);
  });
  button.setAttribute("aria-label", spokenCaption(scene));
  button.setAttribute("aria-pressed", index === 0);
  featuredControls.append(button);
});
featuredPlayer.show(scenes[0], true);

const comparison = document.getElementById("selected-comparison");
const comparisonPlayer = createPlayer(comparison, false);
const exampleList = document.querySelector(".example-list");
const seed = comparison.querySelector(".seed");
const captionCounts = new Map();
const captionPositions = new Map();
let selectedExample;

document.getElementById("example-count").textContent = `${scenes.length} examples`;
for (const { cap } of scenes) {
  captionCounts.set(cap, (captionCounts.get(cap) ?? 0) + 1);
}

for (const scene of scenes) {
  const { cap } = scene;
  const position = (captionPositions.get(cap) ?? 0) + 1;
  captionPositions.set(cap, position);
  const caption = captionCounts.get(cap) > 1 ? `${cap} (${position})` : cap;
  const button = makeButton("", () => {
    if (selectedExample === button) return;
    selectedExample?.setAttribute("aria-pressed", "false");
    selectedExample = button;
    button.setAttribute("aria-pressed", "true");
    seed.hidden = scene.seed === null;
    seed.textContent = seed.hidden ? "" : `Seed ${scene.seed}`;
    comparisonPlayer.show({ ...scene, cap: caption });
  });
  button.className = "example-button";
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-controls", comparison.id);

  const image = document.createElement("img");
  image.src = thumb(scene.rows.find(([name]) => name === resultName)[1]);
  image.alt = "";
  image.loading = "lazy";
  const text = document.createElement("span");
  text.textContent = caption;
  button.append(image, text);
  exampleList.append(button);
}

exampleList.firstElementChild.click();
const comparisonVisibility = new IntersectionObserver(([entry]) => {
  comparisonPlayer.setVisible(entry.isIntersecting);
});
comparisonVisibility.observe(comparison);

const copyButton = document.querySelector(".copy-button");
const bibtex = document.getElementById("bibtex");
const copyStatus = document.querySelector(".copy-status");
let copyTimer;

copyButton.addEventListener("click", async () => {
  clearTimeout(copyTimer);
  try {
    await navigator.clipboard.writeText(bibtex.textContent);
    copyButton.textContent = "Copied";
    copyStatus.textContent = "BibTeX copied.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(bibtex);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    copyStatus.textContent = "BibTeX selected. Use your browser's copy command.";
    return;
  }
  copyTimer = setTimeout(() => {
    copyButton.textContent = "Copy BibTeX";
    copyStatus.textContent = "";
  }, 2000);
});

