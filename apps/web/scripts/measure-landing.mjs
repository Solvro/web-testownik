/**
 * Measures the landing page of a running production build under CPU throttling.
 *
 *   node scripts/measure-landing.mjs http://localhost:3000
 *   node scripts/measure-landing.mjs http://localhost:3001 http://localhost:3002 --runs=5
 *
 * One pass over a single URL takes about a minute. With several URLs the runs
 * alternate between them, so background load affects each one alike, and the
 * medians are printed side by side.
 *
 * Options: --runs=1, --cpu=4,6, --device=phone,laptop, --json=<file>,
 * --channel=chrome (an installed browser instead of Playwright's Chromium) and
 * --software-gpu (rasterises on the CPU, a stand-in for a very weak GPU).
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    channel: { type: "string", default: "chromium" },
    cpu: { type: "string", default: "4,6" },
    device: { type: "string", default: "phone,laptop" },
    json: { type: "string" },
    runs: { type: "string", default: "1" },
    "software-gpu": { type: "boolean", default: false },
  },
});
const urls = positionals.length > 0 ? positionals : ["http://localhost:3000"];
const runs = Number(values.runs);
const rates = values.cpu.split(",").map(Number);

const DEVICES = {
  phone: {
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
  },
  laptop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
};
const devices = values.device.split(",");

const browserArguments = [
  // The origin trial tokens only cover the production domain.
  "--enable-blink-features=CanvasDrawElement",
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  ...(values["software-gpu"]
    ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    : []),
  // Nothing but the build under test may be reached.
  "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost",
];

/** Runs in every document before its own scripts; only the page reports. */
function installProbes() {
  if (window.top !== window) {
    return;
  }
  const probe = {
    cls: 0,
    frames: [],
    interactions: [],
    lcp: 0,
    longTasks: [],
    phase: "load",
  };
  window.landingProbe = probe;
  // eslint-disable-next-line unicorn/consistent-function-scoping -- serialised into the page
  const observe = (type, callback, options = {}) => {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        callback(entry);
      }
    }).observe({ type, buffered: true, ...options });
  };
  observe("largest-contentful-paint", (entry) => {
    probe.lcp = entry.startTime;
  });
  observe("layout-shift", (entry) => {
    if (!entry.hadRecentInput) {
      probe.cls += entry.value;
    }
  });
  observe("longtask", (entry) => {
    probe.longTasks.push({ start: entry.startTime, duration: entry.duration });
  });
  observe(
    "event",
    (entry) => {
      if (entry.interactionId > 0) {
        probe.interactions.push(entry.duration);
      }
    },
    { durationThreshold: 16 },
  );
  let last = 0;
  const tick = (now) => {
    if (last !== 0) {
      probe.frames.push([probe.phase, now - last]);
    }
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const sleep = async (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function measure(url, deviceName, rate) {
  const browser = await chromium.launch({
    channel: values.channel,
    args: browserArguments,
  });
  try {
    const device = DEVICES[deviceName];
    const context = await browser.newContext({
      ...device,
      colorScheme: "light",
      reducedMotion: "no-preference",
    });
    await context.addInitScript(installProbes);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });

    const scripts = new Set();
    let scriptBytes = 0;
    cdp.on("Network.responseReceived", ({ requestId, type }) => {
      if (type === "Script") {
        scripts.add(requestId);
      }
    });
    cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
      if (scripts.has(requestId)) {
        scriptBytes += encodedDataLength;
      }
    });

    // Frame rates hide work that still fits into a frame, so the time spent
    // per phase is read from Chrome too. The GPU process is not throttled.
    await cdp.send("Performance.enable");
    const browserCdp = await browser.newBrowserCDPSession();
    const readClocks = async () => {
      const [{ metrics }, { processInfo }] = await Promise.all([
        cdp.send("Performance.getMetrics"),
        browserCdp.send("SystemInfo.getProcessInfo"),
      ]);
      const read = (wanted) =>
        metrics.find(({ name }) => name === wanted)?.value ?? 0;
      return {
        at: read("Timestamp"),
        main: read("TaskDuration"),
        gpu: processInfo.find(({ type }) => type === "GPU")?.cpuTime ?? 0,
      };
    };
    const clocks = [];
    const setPhase = async (phase) => {
      clocks.push({ phase, ...(await readClocks()) });
      return page.evaluate((name) => {
        window.landingProbe.phase = name;
        return performance.now();
      }, phase);
    };

    const { width, height } = device.viewport;
    await page.goto(new URL("/?landing=true", url).href, { waitUntil: "load" });
    if (deviceName === "laptop") {
      await page
        .locator('[data-hero-ready="true"]')
        .waitFor({ state: "attached", timeout: 30_000 });
    }
    await sleep(1500);
    const jsLoadedKb = scriptBytes / 1024;

    // A pointer that has touched the page and rests on it.
    if (deviceName === "laptop") {
      await page.mouse.move(width * 0.3, height * 0.4, { steps: 4 });
      await sleep(3000);
    }
    const settledAt = await setPhase("idle");
    await sleep(2000);

    if (deviceName === "laptop") {
      await setPhase("pointer");
      const steps = 90;
      const startedAt = performance.now();
      for (let step = 0; step < steps; step++) {
        const angle = (step / steps) * Math.PI * 4;
        await page.mouse.move(
          width * (0.42 + 0.3 * Math.cos(angle)),
          height * (0.3 + 0.16 * Math.sin(angle * 1.5)),
        );
        const ahead = startedAt + (step + 1) * 16.7 - performance.now();
        if (ahead > 0) {
          await sleep(ahead);
        }
      }
    }

    const scroll = async (phase, distance, speed) => {
      await setPhase(phase);
      await cdp.send("Input.synthesizeScrollGesture", {
        x: Math.round(width * 0.5),
        y: Math.round(height * 0.6),
        yDistance: -distance,
        speed,
        gestureSourceType: deviceName === "phone" ? "touch" : "mouse",
      });
    };
    await scroll("scroll hero", height * 2, 1500);
    const rest = await page.evaluate(
      () =>
        document.documentElement.scrollHeight -
        window.innerHeight -
        window.scrollY,
    );
    await scroll("scroll page", Math.max(rest, 0), 3200);
    await setPhase("footer");
    await sleep(1500);

    const interactedAt = await setPhase("interact");
    const toggle = page
      .locator(
        '[data-landing-nav="fixed"] button[aria-label="Zmień motyw"]:visible',
      )
      .first();
    for (let press = 0; press < 2; press++) {
      await (deviceName === "phone" ? toggle.tap() : toggle.click());
      await sleep(300);
    }
    const question = page.locator("#faq button").first();
    await question.scrollIntoViewIfNeeded();
    await (deviceName === "phone" ? question.tap() : question.click());
    await sleep(400);

    const probe = await page.evaluate(() => window.landingProbe);
    return summarise(probe, { settledAt, interactedAt, jsLoadedKb, clocks });
  } finally {
    await browser.close();
  }
}

function percentile(sorted, share) {
  return sorted.length === 0
    ? 0
    : sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
}

function summarise(probe, { settledAt, interactedAt, jsLoadedKb, clocks }) {
  const result = {
    "LCP ms": probe.lcp,
    CLS: probe.cls,
    "INP ms (worst)": Math.max(0, ...probe.interactions),
    "JS on load kB": jsLoadedKb,
  };
  const during = probe.longTasks.filter(({ start }) => start < settledAt);
  // Presses are left to INP.
  const after = probe.longTasks.filter(
    ({ start }) => start >= settledAt && start < interactedAt,
  );
  result["blocking time on load ms"] = during.reduce(
    (total, { duration }) => total + duration - 50,
    0,
  );
  result["long tasks after load"] = after.length;
  result["longest task after load ms"] = Math.max(
    0,
    ...after.map(({ duration }) => duration),
  );
  for (const phase of [
    "idle",
    "pointer",
    "scroll hero",
    "scroll page",
    "footer",
  ]) {
    const frames = probe.frames
      .filter(([name]) => name === phase)
      .map(([, duration]) => duration)
      .toSorted((a, b) => a - b);
    if (frames.length === 0) {
      continue;
    }
    const total = frames.reduce((sum, duration) => sum + duration, 0);
    result[`${phase}: fps`] = (frames.length * 1000) / total;
    result[`${phase}: p95 frame ms`] = percentile(frames, 0.95);
    result[`${phase}: frames over 20 ms %`] =
      (frames.filter((duration) => duration > 20).length * 100) / frames.length;
    const from = clocks.findIndex((clock) => clock.phase === phase);
    const seconds = clocks[from + 1].at - clocks[from].at;
    result[`${phase}: main thread ms per s`] =
      ((clocks[from + 1].main - clocks[from].main) * 1000) / seconds;
    result[`${phase}: GPU process ms per s`] =
      ((clocks[from + 1].gpu - clocks[from].gpu) * 1000) / seconds;
  }
  return result;
}

function median(numbers) {
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

const report = [];
for (const deviceName of devices) {
  for (const rate of rates) {
    const samples = urls.map(() => []);
    for (let run = 0; run < runs; run++) {
      // Every other round goes backwards, so no URL always runs first.
      const order = urls.map((_, index) => index);
      if (run % 2 === 1) {
        order.reverse();
      }
      for (const index of order) {
        try {
          samples[index].push(await measure(urls[index], deviceName, rate));
        } catch (error) {
          console.error(`${urls[index]} ${deviceName} ${rate}x failed:`, error);
        }
      }
    }
    report.push({ device: deviceName, cpu: rate, urls, samples });

    const metrics = Object.keys(samples.flat()[0] ?? {});
    console.log(`\n### ${deviceName}, ${rate}x CPU throttling, ${runs} run(s)`);
    console.log(`| metric | ${urls.join(" | ")} |`);
    console.log(`| --- |${" ---: |".repeat(urls.length)}`);
    for (const metric of metrics) {
      const cells = samples.map((results) => {
        const value = median(results.map((result) => result[metric] ?? 0));
        return value.toFixed(metric === "CLS" ? 3 : value < 100 ? 1 : 0);
      });
      console.log(`| ${metric} | ${cells.join(" | ")} |`);
    }
  }
}
if (values.json !== undefined) {
  await writeFile(values.json, JSON.stringify(report, null, 2));
}
