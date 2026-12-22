import { getDeleteAfterAnalysis, setDeleteAfterAnalysis, DELETE_AFTER_ANALYSIS_KEY } from "../videoRetention";

const store = new Map<string, string>();
const ls = window.localStorage as unknown as {
  getItem: jest.Mock;
  setItem: jest.Mock;
};

beforeEach(() => {
  store.clear();
  jest.clearAllMocks();
  ls.getItem.mockImplementation((k: string) => store.get(k) ?? null);
  ls.setItem.mockImplementation((k: string, v: string) => {
    store.set(k, String(v));
  });
});

describe("delete-after-analysis preference", () => {
  test("uses the deleteVideoAfterAnalysis key", () => {
    expect(DELETE_AFTER_ANALYSIS_KEY).toBe("deleteVideoAfterAnalysis");
  });

  test("defaults to false when nothing is stored", () => {
    expect(getDeleteAfterAnalysis()).toBe(false);
  });

  test("round-trips true and false", () => {
    setDeleteAfterAnalysis(true);
    expect(store.get("deleteVideoAfterAnalysis")).toBe("true");
    expect(getDeleteAfterAnalysis()).toBe(true);
    setDeleteAfterAnalysis(false);
    expect(store.get("deleteVideoAfterAnalysis")).toBe("false");
    expect(getDeleteAfterAnalysis()).toBe(false);
  });

  test.each(["1", "yes", "TRUE", "on", "garbage", "undefined", "null", ""])(
    "reads the stored value %p as false",
    (raw) => {
      store.set("deleteVideoAfterAnalysis", raw);
      expect(getDeleteAfterAnalysis()).toBe(false);
    },
  );

  test("reads false when storage throws", () => {
    ls.getItem.mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(getDeleteAfterAnalysis()).toBe(false);
  });

  test("a throwing write does not throw", () => {
    ls.setItem.mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => setDeleteAfterAnalysis(true)).not.toThrow();
  });
});
