import * as fs from "fs";
import * as path from "path";

const FRONTEND = path.resolve(__dirname, "../../../..");
const read = (file: string) => fs.readFileSync(path.join(FRONTEND, file), "utf8");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const TOKENS: [string, string][] = [
  ["background", "36 9.8% 10%"],
  ["foreground", "40 66.7% 96.5%"],
  ["card", "36 9.8% 10%"],
  ["card-foreground", "40 66.7% 96.5%"],
  ["popover", "36 9.8% 10%"],
  ["popover-foreground", "40 66.7% 96.5%"],
  ["primary", "40 66.7% 96.5%"],
  ["primary-foreground", "227 40.7% 17.8%"],
  ["secondary", "225 11.7% 40.4%"],
  ["secondary-foreground", "40 66.7% 96.5%"],
  ["muted", "227 40.7% 17.8%"],
  ["muted-foreground", "39 29.6% 78.8%"],
  ["accent", "40 66.7% 96.5%"],
  ["accent-foreground", "227 40.7% 17.8%"],
  ["destructive", "0 84.2% 60.2%"],
  ["destructive-foreground", "0 0% 98%"],
  ["border", "225 11.7% 40.4%"],
  ["input", "225 11.7% 40.4%"],
  ["ring", "40.6 77.5% 60%"],
  ["radius", "0.25rem"],
  ["mark", "8.3 74.2% 44.1%"],
  ["highlighter", "40.6 77.5% 60%"],
];

describe("after-hours tokens (spec 2.1)", () => {
  const css = read("src/index.css");

  it.each(TOKENS)("--%s is %s", (name, value) => {
    expect(css).toMatch(new RegExp(`--${escape(name)}:\\s*${escape(value)};`));
  });
});

describe("tailwind maps the brand tokens (spec 2.1, 3.2)", () => {
  const config = read("tailwind.config.ts");

  it.each([
    ['mark: "hsl(var(--mark))"'],
    ['highlighter: "hsl(var(--highlighter))"'],
    ['lg: "var(--radius)"'],
    ['md: "calc(var(--radius) - 1px)"'],
    ['sm: "calc(var(--radius) - 2px)"'],
    [`display: ['"Fraunces Brand"', "Georgia", "serif"]`],
    [`note: ['"Caveat Brand"', "cursive"]`],
  ])("has %s", (line) => {
    expect(config).toContain(line);
  });
});

it("nginx caches the woff2 files with the other static assets", () => {
  const rule = read("nginx.conf.template").match(/location ~\* \\\.\(([^)]*)\)\$/);
  expect(rule?.[1].split("|")).toContain("woff2");
});
