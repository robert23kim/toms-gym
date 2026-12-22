import * as fs from "fs";
import * as path from "path";

const FRONTEND = path.resolve(__dirname, "../../../..");
const PUBLIC = path.join(FRONTEND, "public");
const RES = path.join(FRONTEND, "android", "app", "src", "main", "res");
const PROD = "https://my-frontend-quyiiugyoq-ue.a.run.app";
const PNG_MAGIC = "89504e470d0a1a0a";

const pngSize = (file: string): [number, number] => {
  const buf = fs.readFileSync(file);
  expect(buf.subarray(0, 8).toString("hex")).toBe(PNG_MAGIC);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
};

const icoSizes = (file: string): number[] => {
  const buf = fs.readFileSync(file);
  expect(buf.readUInt16LE(2)).toBe(1);
  return Array.from({ length: buf.readUInt16LE(4) }, (_, i) => buf[6 + i * 16] || 256).sort((a, b) => a - b);
};

const parseXml = (file: string): Document => {
  const doc = new DOMParser().parseFromString(fs.readFileSync(file, "utf8"), "application/xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return doc;
};

const indexHtml = (): Document =>
  new DOMParser().parseFromString(fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8"), "text/html");

const meta = (doc: Document, key: string): string | null =>
  doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content") ?? null;

describe("public brand assets", () => {
  it.each([
    ["favicon-32-v1.png", 32, 32],
    ["apple-touch-icon-v1.png", 180, 180],
    ["icon-192-v1.png", 192, 192],
    ["icon-512-v1.png", 512, 512],
    ["icon-maskable-512-v1.png", 512, 512],
    ["og/see-you-at-toms-v1.png", 1200, 630],
    ["opengraph-image.png", 1200, 630],
  ])("%s is a %ix%i PNG", (file, w, h) => {
    expect(pngSize(path.join(PUBLIC, file))).toEqual([w, h]);
  });

  it("favicon.ico holds 16, 32 and 48", () => {
    expect(icoSizes(path.join(PUBLIC, "favicon.ico"))).toEqual([16, 32, 48]);
  });

  it("serves the same social image at the old crawler path", () => {
    const v1 = fs.readFileSync(path.join(PUBLIC, "og", "see-you-at-toms-v1.png"));
    expect(fs.readFileSync(path.join(PUBLIC, "opengraph-image.png")).equals(v1)).toBe(true);
  });

  it("drops the CRA leftover public/index.html", () => {
    expect(fs.existsSync(path.join(PUBLIC, "index.html"))).toBe(false);
  });
});

describe("index.html head", () => {
  it.each(["og:image", "twitter:image"])("%s is an absolute production URL to a 1200x630 file", (key) => {
    const url = new URL(meta(indexHtml(), key) ?? "relative:");
    expect(url.origin).toBe(PROD);
    expect(pngSize(path.join(PUBLIC, url.pathname))).toEqual([1200, 630]);
  });

  it("carries the social tags and the new description", () => {
    const doc = indexHtml();
    expect(meta(doc, "og:url")).toBe(`${PROD}/`);
    expect(meta(doc, "og:title")).toBe("Tom’s Gym");
    expect(meta(doc, "og:image:width")).toBe("1200");
    expect(meta(doc, "og:image:height")).toBe("630");
    expect(meta(doc, "og:image:alt")).toBe("Tom’s Gym — See you at Tom’s.");
    expect(meta(doc, "theme-color")).toBe("#1C1A17");
    expect(meta(doc, "description")).not.toMatch(/Online Lifting Competitions|global lifting community/);
    expect(meta(doc, "og:description")).not.toMatch(/Online Lifting Competitions|global lifting community/);
  });

  it.each([
    ['link[rel="icon"]', "/favicon-32-v1.png"],
    ['link[rel="apple-touch-icon"]', "/apple-touch-icon-v1.png"],
    ['link[rel="manifest"]', "/manifest.json"],
  ])("%s points at an existing file", (selector, href) => {
    expect(indexHtml().querySelector(selector)?.getAttribute("href")).toBe(href);
    expect(fs.existsSync(path.join(PUBLIC, href))).toBe(true);
  });
});

describe("manifest.json", () => {
  type Icon = { src: string; sizes: string; type: string; purpose?: string };
  const manifest = (): { name: string; short_name: string; icons: Icon[]; theme_color: string; background_color: string; shortcuts?: unknown[] } =>
    JSON.parse(fs.readFileSync(path.join(PUBLIC, "manifest.json"), "utf8"));

  it("names the app and uses the Night colours, without the owner-only shortcuts", () => {
    const m = manifest();
    expect([m.name, m.short_name]).toEqual(["Tom’s Gym", "Tom’s Gym"]);
    expect([m.theme_color, m.background_color]).toEqual(["#1C1A17", "#1C1A17"]);
    expect(m.shortcuts ?? []).toHaveLength(0);
  });

  it("lists the three v1 icons at their real pixel size, one of them maskable", () => {
    const icons = manifest().icons;
    expect(icons.map((i) => i.src)).toEqual(["/icon-192-v1.png", "/icon-512-v1.png", "/icon-maskable-512-v1.png"]);
    for (const icon of icons) {
      const [w, h] = pngSize(path.join(PUBLIC, icon.src));
      expect(icon.sizes).toBe(`${w}x${h}`);
      expect(icon.type).toBe("image/png");
    }
    expect(icons.map((i) => i.purpose)).toEqual(["any", "any", "maskable"]);
  });
});

describe("Android launcher", () => {
  const densities: [string, number][] = [["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]];

  it.each(densities)("mipmap-%s has the icon, round icon and adaptive foreground at their sizes", (d, k) => {
    const dir = path.join(RES, `mipmap-${d}`);
    expect(pngSize(path.join(dir, "ic_launcher.png"))).toEqual([48 * k, 48 * k]);
    expect(pngSize(path.join(dir, "ic_launcher_round.png"))).toEqual([48 * k, 48 * k]);
    expect(pngSize(path.join(dir, "ic_launcher_foreground.png"))).toEqual([108 * k, 108 * k]);
  });

  it.each(densities)("mipmap-%s has the splash icon at the 240 dp the splash shows, not the 108 dp foreground", (d, k) => {
    expect(pngSize(path.join(RES, `mipmap-${d}`, "splash_icon.png"))).toEqual([240 * k, 240 * k]);
  });

  const splashLong: Record<string, [number, number]> = {
    mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920],
  };
  it.each([
    ["drawable", 480, 320],
    ...Object.entries(splashLong).map(([d, [s, l]]): [string, number, number] => [`drawable-port-${d}`, s, l]),
    ...Object.entries(splashLong).map(([d, [s, l]]): [string, number, number] => [`drawable-land-${d}`, l, s]),
  ])("%s/splash.png is %ix%i", (folder, w, h) => {
    expect(pngSize(path.join(RES, folder, "splash.png"))).toEqual([w, h]);
  });

  it.each(["app_name", "title_activity_main"])("strings.xml %s is Tom’s Gym with a typographic apostrophe", (name) => {
    const el = parseXml(path.join(RES, "values", "strings.xml")).querySelector(`string[name="${name}"]`);
    const decoded = el?.textContent ?? "";
    expect(decoded).toBe("Tom’s Gym");
  });

  it("adaptive background is Paper", () => {
    const color = parseXml(path.join(RES, "values", "ic_launcher_background.xml")).querySelector('color[name="ic_launcher_background"]');
    expect(color?.textContent).toBe("#F3EBDD");
  });

  it("launch theme draws the T' on a Paper disc over Night on Android 12+", () => {
    const style = parseXml(path.join(RES, "values", "styles.xml")).querySelector('style[name="AppTheme.NoActionBarLaunch"]');
    expect(style?.getAttribute("parent")).toBe("Theme.SplashScreen.IconBackground");
    const item = (n: string) => style?.querySelector(`item[name="${n}"]`)?.textContent;
    expect(item("windowSplashScreenBackground")).toBe("#1C1A17");
    expect(item("windowSplashScreenIconBackgroundColor")).toBe("#F3EBDD");
    expect(item("windowSplashScreenAnimatedIcon")).toBe("@mipmap/splash_icon");
    expect(item("android:background")).toBe("@drawable/splash");
  });

  it("app theme and Capacitor status bar use Night", () => {
    const style = parseXml(path.join(RES, "values", "styles.xml")).querySelector('style[name="AppTheme.NoActionBar"]');
    for (const n of ["android:windowBackground", "android:statusBarColor", "android:navigationBarColor"]) {
      expect(style?.querySelector(`item[name="${n}"]`)?.textContent).toBe("#1C1A17");
    }
    const cap = fs.readFileSync(path.join(FRONTEND, "capacitor.config.ts"), "utf8");
    expect(cap).toContain(`appName: "Tom’s Gym"`);
    expect(cap).toMatch(/StatusBar:\s*{[^}]*backgroundColor:\s*'#1C1A17'/);
  });
});
