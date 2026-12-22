import * as fs from "fs";
import * as path from "path";

const FRONTEND = path.resolve(__dirname, "../../../..");
const SRC = path.join(FRONTEND, "src");
const FONT_HOSTS = /fonts\.googleapis\.com|fonts\.gstatic\.com/;

const cssFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return cssFiles(full);
    return e.name.endsWith(".css") ? [full] : [];
  });

describe("brand fonts are self-hosted", () => {
  const files = [path.join(FRONTEND, "index.html"), ...cssFiles(SRC)];

  it("scans index.html and src/index.css, which declare the local woff2", () => {
    expect(files).toContain(path.join(SRC, "index.css"));
    const css = fs.readFileSync(path.join(SRC, "index.css"), "utf8");
    expect(css).toContain('url("/fonts/fraunces-black-v1.woff2")');
    expect(css).toContain('url("/fonts/caveat-bold-v1.woff2")');
    const html = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");
    expect(html).toContain('rel="preload" href="/fonts/fraunces-black-v1.woff2"');
  });

  it.each(files.map((f) => [path.relative(FRONTEND, f), f]))("%s requests nothing from Google Fonts", (_name, file) => {
    expect(fs.readFileSync(file, "utf8")).not.toMatch(FONT_HOSTS);
  });

  it("ships both woff2 files and their licences in public/fonts", () => {
    const dir = path.join(FRONTEND, "public", "fonts");
    expect(fs.statSync(path.join(dir, "fraunces-black-v1.woff2")).size).toBe(15996);
    expect(fs.statSync(path.join(dir, "caveat-bold-v1.woff2")).size).toBe(47644);
    expect(fs.existsSync(path.join(dir, "OFL-Fraunces.txt"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "OFL-Caveat.txt"))).toBe(true);
  });
});
