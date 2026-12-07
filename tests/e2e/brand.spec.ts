import { mkdir } from "node:fs/promises";

import type { BrowserContext, Locator, Page, TestInfo } from "@playwright/test";

import { ru } from "@/i18n/ru";
import { BRAND_ICONS } from "@/lib/brand";

import { SEED_EMAILS, SEED_PASSWORD } from "../support/staff-accounts";
import { expect, test } from "./fixtures";
import { loginAs } from "./support/auth";

const SCREENSHOT_DIR = "docs/spec/screenshots/25";
const DARK = /(^|\s)dark(\s|$)/;

/** The copy of the logo a person sees; the other theme's copy and the other layout's are hidden. */
function shownLogo(scope: Page | Locator, variant: "full" | "mark"): Locator {
  return scope
    .locator(`img[data-brand="${variant}"]`)
    .filter({ visible: true });
}

/** Exactly one copy shows, the one of the theme, loaded for real at the screen's density. */
async function expectLogo(
  scope: Page | Locator,
  variant: "full" | "mark",
  theme: "light" | "dark",
  testInfo: TestInfo,
): Promise<void> {
  const image = shownLogo(scope, variant);
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute("data-brand-theme", theme);
  await expect(image).toHaveAttribute("alt", ru.app.logoAlt);
  await expect(image).toHaveAttribute("width", /^\d+$/);
  await expect(image).toHaveAttribute("height", /^\d+$/);
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  // Chrome takes AVIF, and the density of the screen: 3x on the phone, 1x on the desktop.
  const density = testInfo.project.name === "desktop" ? 1 : 3;
  expect(
    await image.evaluate((img: HTMLImageElement) => img.currentSrc),
  ).toContain(`/brand/${variant}-${theme}@${density}x.avif`);
}

async function setThemeCookie(
  context: BrowserContext,
  theme: "light" | "dark",
): Promise<void> {
  await context.addCookies([
    { name: "theme", value: theme, url: "http://127.0.0.1:3100" },
  ]);
}

async function chooseTheme(page: Page, label: string): Promise<void> {
  await page.getByRole("main").getByText(label, { exact: true }).click();
  await expect(page.getByRole("main").getByLabel(label)).toBeChecked();
}

function size(testInfo: TestInfo): string {
  return testInfo.project.name === "desktop" ? "1440" : "390";
}

test.describe("sign-in screen", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`shows the full logo of the ${theme} theme`, async ({
      page,
      context,
      consoleErrors,
    }, testInfo) => {
      await setThemeCookie(context, theme);
      await page.goto("/login");
      await expectLogo(page.getByRole("main"), "full", theme, testInfo);
      // The logo is the screen's hero; the mascot waits for empty states and errors (D-15).
      await expect(page.locator("img[data-mascot]")).toHaveCount(0);
      await mkdir(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${size(testInfo)}-${theme}-login.png`,
      });
      expect(consoleErrors).toEqual([]);
    });
  }

  test("the saved theme's copy is asked for first, the other waits until shown", async ({
    page,
    context,
  }) => {
    await setThemeCookie(context, "dark");
    await page.goto("/login");
    const main = page.getByRole("main");
    await expect(main.locator('img[data-brand-theme="dark"]')).toHaveAttribute(
      "fetchpriority",
      "high",
    );
    await expect(main.locator('img[data-brand-theme="light"]')).toHaveAttribute(
      "loading",
      "lazy",
    );
  });

  test("follows the device theme live while the choice is system", async ({
    page,
    consoleErrors,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/login");
    await expectLogo(page.getByRole("main"), "full", "dark", testInfo);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(DARK);
    await expectLogo(page.getByRole("main"), "full", "light", testInfo);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("app header", () => {
  test("shows the mark, and the manual theme switch swaps the copy", async ({
    page,
    context,
    consoleErrors,
  }, testInfo) => {
    await setThemeCookie(context, "light");
    await loginAs(page, SEED_EMAILS.admin, SEED_PASSWORD);
    // Side menu on the desktop, the bar above the screen on the phone: one of them shows.
    const header = page.getByTestId("brand-row").filter({ visible: true });
    await expect(header).toHaveCount(1);
    await expect(header).toContainText(ru.app.name);
    await expectLogo(header, "mark", "light", testInfo);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/${size(testInfo)}-light-today.png`,
    });

    await page.goto("/more");
    await chooseTheme(page, ru.theme.dark);
    await expect(page.locator("html")).toHaveClass(DARK);
    await expectLogo(header, "mark", "dark", testInfo);

    await page.goto("/today");
    await expectLogo(header, "mark", "dark", testInfo);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/${size(testInfo)}-dark-today.png`,
    });
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("icons", () => {
  test("favicon, home screen icons and the manifest are served to a guest", async ({
    request,
  }) => {
    const page = await (await request.get("/login")).text();
    for (const path of [BRAND_ICONS.favicon, BRAND_ICONS.apple]) {
      expect(page).toContain(`href="${path}"`);
    }

    const files = [
      "/favicon.ico",
      ...Object.values(BRAND_ICONS),
      "/brand/full-light@1x.avif",
      "/brand/mark-dark@3x.webp",
    ];
    for (const path of files) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"], path).toMatch(/^image\//);
    }

    const manifest = await request.get("/manifest.webmanifest", {
      maxRedirects: 0,
    });
    expect(manifest.status()).toBe(200);
    const body = (await manifest.json()) as {
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    expect(body.icons.map((icon) => icon.sizes)).toEqual([
      "192x192",
      "512x512",
      "512x512",
    ]);
    expect(body.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    for (const icon of body.icons) {
      expect((await request.get(icon.src)).status(), icon.src).toBe(200);
    }
  });
});
