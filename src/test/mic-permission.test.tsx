import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { MicHelpDialog } from "@/components/MicHelpDialog";
import { markMicExplained, micFixSteps, shouldExplainMic } from "@/lib/mic-permission";

describe("Microphone permission help", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("explains the mic only the first time it is asked for", () => {
    expect(shouldExplainMic()).toBe(true);
    markMicExplained();
    expect(shouldExplainMic()).toBe(false);
  });

  it("gives three steps to un-block a denied microphone", () => {
    const steps = micFixSteps();
    expect(steps).toHaveLength(3);
    expect(steps.every((s) => s.trim().length > 0)).toBe(true);
  });

  it("shows the enable steps when the browser blocked the mic", () => {
    render(<MicHelpDialog open state="denied" onClose={() => {}} onRetry={() => {}} />);
    expect(screen.getByText(/الميكروفون محظور/)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "جرّب مرة أخرى" })).toBeInTheDocument();
  });

  it("shows what the mic is for before the browser asks", () => {
    render(<MicHelpDialog open state="prompt" onClose={() => {}} onRetry={() => {}} />);
    expect(screen.getByText(/نحتاج الميكروفون باش نكتبلك/)).toBeInTheDocument();
    expect(screen.getByText(/اضغط «السماح»/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "يلا، فعّل الميكروفون" })).toBeInTheDocument();
  });
});
