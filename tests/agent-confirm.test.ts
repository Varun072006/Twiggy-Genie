import { describe, expect, it } from "vitest";
import {
  assistantAlreadyAskedHighValueConfirm,
  classifyConfirmationMessage,
} from "@/server/agent/confirm";
import { GENIE_ALLOWED_TOOLS } from "@/server/agent/mcp-client";

describe("Genie safety boundaries", () => {
  it("never exposes place_order in GENIE_ALLOWED_TOOLS", () => {
    expect(GENIE_ALLOWED_TOOLS).toHaveLength(7);
    expect(GENIE_ALLOWED_TOOLS as readonly string[]).not.toContain("place_order");
    expect(GENIE_ALLOWED_TOOLS).toContain("preview_order");
  });

  it("classifies unambiguous approvals as affirmative and rejects edits/negations/questions", () => {
    expect(classifyConfirmationMessage("yes")).toBe("affirmative");
    expect(classifyConfirmationMessage("Yes, place the order!")).toBe("affirmative");
    expect(classifyConfirmationMessage("confirm")).toBe("affirmative");
    expect(classifyConfirmationMessage("go ahead please")).toBe("affirmative");

    expect(classifyConfirmationMessage("no, cancel it")).toBe("negative");
    expect(classifyConfirmationMessage("yes, wait change it to 2")).toBe("negative");
    expect(classifyConfirmationMessage("confirm?")).toBe("other");
    expect(classifyConfirmationMessage("make it two")).toBe("other");
    expect(classifyConfirmationMessage("")).toBe("other");
  });

  it("detects when the assistant already requested second high-value confirmation", () => {
    expect(
      assistantAlreadyAskedHighValueConfirm([
        { role: "assistant", text: "Preview total is ₹2400. Reply yes to proceed." },
      ]),
    ).toBe(false);

    expect(
      assistantAlreadyAskedHighValueConfirm([
        {
          role: "assistant",
          text: "This order totals ₹2400, which is above ₹2,000. Please confirm a second time by replying yes.",
        },
      ]),
    ).toBe(true);
  });
});
