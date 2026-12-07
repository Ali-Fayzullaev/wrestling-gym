import { fmt } from "@/i18n/format";
import { ru } from "@/i18n/ru";

import {
  SEED_EMAILS,
  SEED_PASSWORD,
  serviceClient,
} from "../support/staff-accounts";
import { expect, test } from "./fixtures";
import { loginAs } from "./support/auth";

// Step 26 (D-25): a client whose number is not known yet is saved and shown in red with the reason.

const form = ru.clientForm;
const list = ru.clientsList;
const card = ru.clients.card;
const SEED_GROUP_NAME = "Дети 6–9 лет, утро";

function surname(prefix: string): string {
  const letters = "абвгдежзиклмнопрстуф";
  const tail = Array.from(
    { length: 6 },
    () => letters[Math.floor(Math.random() * letters.length)],
  ).join("");
  return `${prefix}${tail}`;
}

test("step 26: a client without a phone is saved, red in the list with the reason, found by the filter", async ({
  page,
  supabase,
  consoleErrors,
}) => {
  const lastName = surname("Безномеров");
  try {
    await loginAs(page, SEED_EMAILS.admin, SEED_PASSWORD);
    await page.goto("/clients/new");
    await page.getByLabel(form.lastName, { exact: true }).fill(lastName);
    await page.getByLabel(form.firstName, { exact: true }).fill("Ученик");
    // The phone stays empty: the form says what that means instead of refusing.
    await expect(page.getByTestId("no-phone-warning")).toHaveText(
      form.noPhoneWarning,
    );
    await page
      .locator("form")
      .getByLabel(form.group, { exact: true })
      .selectOption({ label: SEED_GROUP_NAME });
    await page.getByRole("button", { name: form.save }).click();

    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByText(form.created)).toBeVisible();
    const alert = page.getByTestId("client-no-phone-alert");
    await expect(alert).toContainText(card.noPhoneAlert);
    await expect(
      alert.getByRole("link", { name: card.noPhoneFix }),
    ).toHaveAttribute("href", /\/clients\/[0-9a-f-]{36}\/edit$/);

    await page.goto("/clients");
    const row = page
      .getByTestId("client-row")
      .filter({ hasText: `${lastName} Ученик` });
    await expect(row).toHaveAttribute("data-no-phone", "");
    await expect(row.getByTestId("client-no-phone")).toHaveText(list.noPhone);

    // The filter keeps only clients without a number; seed clients all have one.
    const filter = page.getByTestId("filter-no-phone");
    await expect(filter).toHaveAttribute("aria-pressed", "false");
    await filter.click();
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/[?&]nophone=1/);
    const rows = page.getByTestId("client-row");
    const shown = await rows.count();
    expect(shown).toBeGreaterThan(0);
    await expect(rows.filter({ hasText: `${lastName} Ученик` })).toHaveCount(1);
    await expect(rows.and(page.locator("[data-no-phone]"))).toHaveCount(shown);
    await expect(filter).toHaveText(fmt(list.noPhoneFilter, { count: shown }));
    expect(consoleErrors).toEqual([]);
  } finally {
    await serviceClient(supabase)
      .from("clients")
      .delete()
      .eq("last_name", lastName)
      .is("deleted_at", null);
  }
});

test("step 26: a client with a number has no red mark and no alert", async ({
  page,
}) => {
  await loginAs(page, SEED_EMAILS.admin, SEED_PASSWORD);
  // Seed client 4 (supabase/seed.sql): an adult with phone +77000000004.
  await page.goto("/clients/20000000-0000-4000-8000-000000000004");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("client-no-phone-alert")).toHaveCount(0);
});
