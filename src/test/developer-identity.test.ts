import { describe, expect, it } from "vitest";
import { DEV, GROK, SYSTEM } from "@/routes/api/chat";

// The assistant must always know who built it, whatever engine answers.
describe("developer identity in the assistant persona", () => {
  it("names the developer", () => {
    expect(DEV).toContain("محمدي ابراهيم هشام");
    expect(DEV).toContain("جزائري");
    expect(DEV).toContain("وهران");
    expect(DEV).toContain("محاسبة");
  });

  it("carries the identity into every chat engine prompt", () => {
    expect(SYSTEM).toContain("محمدي ابراهيم هشام");
    expect(GROK).toContain("محمدي ابراهيم هشام");
  });
});
