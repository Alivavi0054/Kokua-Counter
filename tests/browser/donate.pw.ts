import { alertBox, expect, test, expectAccessible, snapshot } from "./helpers";

const breakdown = (page: import("@playwright/test").Page) => page.getByLabel("Payment breakdown");

test.describe("donation checkout", () => {
  test("shows donation, 5% fee and total, and says the pool gets the full donation", async ({ page }, testInfo) => {
    await page.goto("/donate");
    const box = breakdown(page);
    await expect(box).toContainText("Donation to the meal pool");
    await expect(box).toContainText("$8.00");
    await expect(box).toContainText("Operational fee (5%)");
    await expect(box).toContainText("$0.40");
    await expect(box).toContainText("on the donation only");
    await expect(box).not.toContainText("Tip for eatery staff");
    await expect(box).toContainText("Total");
    await expect(box).toContainText("$8.40");
    await expect(box).toContainText("The meal pool receives the full $8.00.");
    await expect(box).toContainText("not a donation");
    await expect(page.getByRole("button", { name: "Pay $8.40" })).toBeEnabled();
    await expectAccessible(page, "donate-breakdown", testInfo);
    await snapshot(page, "donate-breakdown", testInfo);
  });

  test("the breakdown follows the chosen amount", async ({ page }) => {
    await page.goto("/donate");
    await page.getByRole("button", { name: /\$24\.00/ }).click();
    await expect(breakdown(page)).toContainText("$1.20");
    await expect(breakdown(page)).toContainText("$25.20");
    await page.getByRole("button", { name: /\$80\.00/ }).click();
    await expect(breakdown(page)).toContainText("$4.00");
    await expect(breakdown(page)).toContainText("$84.00");
    await page.getByRole("button", { name: "Custom", exact: true }).click();
    await page.getByLabel("Amount in dollars").fill("10");
    await expect(breakdown(page)).toContainText("$0.50");
    await expect(breakdown(page)).toContainText("$10.50");
  });

  test("no tip is pre-selected; choosing $2 shows the four-row breakdown with no fee on the tip", async ({ page }, testInfo) => {
    await page.goto("/donate");
    for (const name of ["Tip $0.00", "Tip $1.00", "Tip $2.00", "Custom tip"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "false");
    }
    await page.getByRole("button", { name: "Tip $2.00", exact: true }).click();
    await expect(page.getByRole("button", { name: "Tip $2.00", exact: true })).toHaveAttribute("aria-pressed", "true");
    const rows = breakdown(page).locator("dl > div");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText("Donation to the meal pool");
    await expect(rows.nth(0)).toContainText("$8.00");
    await expect(rows.nth(1)).toContainText("Tip for eatery staff");
    await expect(rows.nth(1)).toContainText("$2.00");
    await expect(rows.nth(2)).toContainText("Operational fee (5%)");
    await expect(rows.nth(2)).toContainText("on the donation only");
    await expect(rows.nth(2)).toContainText("$0.40");
    await expect(rows.nth(3)).toContainText("Total");
    await expect(rows.nth(3)).toContainText("$10.40");
    await expect(breakdown(page)).toContainText("Eatery staff receive the full $2.00 tip.");
    await expect(breakdown(page)).not.toContainText(/gratuity|service charge/i);
    await expect(page.getByRole("button", { name: "Pay $10.40" })).toBeEnabled();
    await expectAccessible(page, "donate-with-tip", testInfo);
    await breakdown(page).screenshot({ path: `test-results/screens/${testInfo.project.name}-donate-tip-breakdown.png` });
    // A shareable picture of the page as a donor sees it: one tall viewport, so the sticky header stays on top.
    await page.setViewportSize({ width: 1100, height: 1500 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const payBottom = await page.getByRole("button", { name: "Pay $10.40" }).evaluate((el) => el.getBoundingClientRect().bottom);
    await page.screenshot({
      path: `test-results/screens/${testInfo.project.name}-donate-with-tip.png`,
      clip: { x: 0, y: 0, width: 1100, height: Math.ceil(payBottom) + 48 },
    });

    // Picking the same option again clears it: back to no tip.
    await page.getByRole("button", { name: "Tip $2.00", exact: true }).click();
    await expect(rows).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Pay $8.40" })).toBeEnabled();
  });

  test("a custom tip is whole dollars, and the fee stays on the donation only", async ({ page }) => {
    await page.goto("/donate");
    await page.getByRole("button", { name: /\$24\.00/ }).click();
    await page.getByRole("button", { name: "Custom tip", exact: true }).click();
    await page.getByLabel("Tip in dollars").fill("5");
    await expect(breakdown(page)).toContainText("$1.20");
    await expect(breakdown(page)).toContainText("$30.20");
    await page.getByLabel("Tip in dollars").fill("2.5");
    await expect(breakdown(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
  });

  test("sends the chosen tip with the donation", async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    await page.route("**/api/donate/checkout", async (route) => {
      body = route.request().postDataJSON();
      await route.fulfill({ json: { url: "/donate/canceled" } });
    });
    await page.goto("/donate");
    await page.getByRole("button", { name: "Tip $2.00", exact: true }).click();
    await page.getByRole("button", { name: "Pay $10.40" }).click();
    await page.waitForURL(/\/donate\/canceled/);
    expect(body).toEqual({ amount_cents: 800, tip_cents: 200, expected_total_cents: 1040, is_anonymous: true });
  });

  test("invalid amounts show no breakdown and cannot be submitted", async ({ page }) => {
    await page.goto("/donate");
    await page.getByRole("button", { name: "Custom", exact: true }).click();
    for (const bad of ["5", "8.5", "0", "801", "-8"]) {
      await page.getByLabel("Amount in dollars").fill(bad);
      await expect(breakdown(page)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Continue to checkout" })).toBeDisabled();
    }
  });

  test("sends only the donation plus an expected-total check and a request key; never fee fields", async ({ page }) => {
    let captured: { body: Record<string, unknown>; key: string | undefined } | null = null;
    await page.route("**/api/donate/checkout", async (route) => {
      captured = { body: route.request().postDataJSON(), key: route.request().headers()["idempotency-key"] };
      await route.fulfill({ json: { url: "/donate/canceled" } });
    });
    await page.goto("/donate");
    await page.getByRole("button", { name: "Pay $8.40" }).click();
    await page.waitForURL(/\/donate\/canceled/);
    expect(captured).not.toBeNull();
    const { body, key } = captured!;
    expect(body).toEqual({ amount_cents: 800, expected_total_cents: 840, is_anonymous: true });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(body)).not.toMatch(/fee_|operational/);
  });

  test("if the fee changed meanwhile the donor is told and nothing is charged", async ({ page }) => {
    await page.route("**/api/donate/checkout", (route) =>
      route.fulfill({
        status: 409,
        json: { error: "The operational fee changed. Please review the updated total and try again.", breakdown: { donation_cents: 800, operational_fee_cents: 80, operational_fee_rate_bps: 1000, total_cents: 880 } },
      }),
    );
    await page.goto("/donate");
    await page.getByRole("button", { name: "Pay $8.40" }).click();
    await expect(alertBox(page)).toContainText("fee changed");
    await expect(breakdown(page)).toContainText("Operational fee (10%)");
    await expect(breakdown(page)).toContainText("$8.80");
    await expect(page.getByRole("button", { name: "Pay $8.80" })).toBeEnabled();
  });

  test("a retry after a network failure reuses the same request key", async ({ page }) => {
    const keys: Array<string | undefined> = [];
    await page.route("**/api/donate/checkout", async (route) => {
      keys.push(route.request().headers()["idempotency-key"]);
      if (keys.length === 1) await route.abort("failed");
      else await route.fulfill({ json: { url: "/donate/canceled" } });
    });
    await page.goto("/donate");
    await page.getByRole("button", { name: "Pay $8.40" }).click();
    await expect(alertBox(page)).toBeVisible();
    await page.getByRole("button", { name: "Pay $8.40" }).click();
    await page.waitForURL(/\/donate\/canceled/);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  test("the confirmation page for an unknown session stays calm", async ({ page }, testInfo) => {
    await page.goto("/donate/success?session_id=cs_test_unknownsession123");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Thank you");
    await expectAccessible(page, "donate-success", testInfo);
  });
});
