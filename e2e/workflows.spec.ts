import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import type { Project } from "../frontend/types";

async function boot(page: Page) {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Check AVOW", exact: true }),
  ).toBeEnabled();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Circuit learning studio",
  );
}
async function numeric(page: Page, label: string, value: number) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(String(value));
  await field.press("Tab");
  await expect(field).toHaveValue(String(value));
}
async function fillBox(
  page: Page,
  id: string,
  width: number,
  height: number,
  x = 0,
  y = 0,
) {
  if (
    await page
      .getByRole("button", { name: `Add AVOW ${id}`, exact: true })
      .isEnabled()
  )
    await page
      .getByRole("button", { name: `Add AVOW ${id}`, exact: true })
      .click();
  else
    await page
      .getByRole("button", { name: `AVOW box ${id}`, exact: true })
      .click();
  await numeric(page, "Box width", width);
  await numeric(page, "Box height", height);
  await numeric(page, "Box x", x);
  await numeric(page, "Box y", y);
}
async function importNative(page: Page, p: Project) {
  await page.locator("input[type=file]").setInputFiles({
    name: "test.avow.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(p)),
  });
  await expect(page.getByRole("status")).toContainText("Imported successfully");
}

test("explore, save, reload, export, keyboard move, and reject stale analysis", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await boot(page);
  await page.getByRole("button", { name: "Check AVOW", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your diagrams agree." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Component R1", exact: true }).click();
  await page.keyboard.press("r");
  await page.keyboard.press("ArrowLeft");
  await page.getByLabel("Project name").fill("My saved exploration");
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "My saved exploration",
  );
  await page.getByRole("button", { name: "Component R1", exact: true }).click();
  await page.keyboard.press("Delete");
  await expect(
    page.getByRole("button", { name: "Add circuit R1", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Add circuit R1", exact: true })
    .click();
  await expect(page.getByLabel("Resistance · Ω", { exact: true })).toHaveValue(
    "1.5",
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a copy" }).click();
  expect((await download).suggestedFilename()).toBe("project.avow.json");
  // Hold an old response while the workspace revision changes.
  await page.route("**/api/v1/analyze/avow", async (route) => {
    const body = route.request().postDataJSON();
    await new Promise((r) => setTimeout(r, 450));
    await route.fulfill({
      json: {
        revision: body.revision,
        passed: true,
        failed_check: null,
        issues: [],
      },
    });
  });
  await page.getByRole("button", { name: "Check AVOW", exact: true }).click();
  await page
    .getByRole("button", { name: "Add circuit R4", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Check AVOW", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("heading", { name: "Your diagrams agree." }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("unknown resistance agrees between the circuit and property field until explicitly edited", async ({
  page,
}) => {
  await boot(page);
  await page.getByRole("button", { name: "New", exact: true }).click();
  const field = page.getByLabel("Resistance · Ω", { exact: true });
  const unknown = page.getByLabel("Resistance unknown", { exact: true });
  for (let i = 2; i <= 9; i++) {
    await page
      .getByRole("button", { name: `Add circuit R${i}`, exact: true })
      .click();
    const component = page.getByRole("button", {
      name: `Component ${i === 9 ? "Ri" : `R${i}`}`,
      exact: true,
    });
    await expect(component).toContainText("? Ω");
    await expect(field).toHaveValue("");
    await expect(field).toHaveAttribute("placeholder", "Unknown");
    await expect(unknown).toBeChecked();
    await field.click();
    await field.press("Tab");
    await expect(component).toContainText("? Ω");
    await expect(field).toHaveValue("");
  }
  await field.fill("2.5");
  await field.press("Tab");
  await expect(
    page.getByRole("button", { name: "Component Ri", exact: true }),
  ).toContainText("2.5 Ω");
  await expect(unknown).not.toBeChecked();
  await page.getByRole("button", { name: "Component R2", exact: true }).click();
  await expect(field).toHaveValue("");
  await expect(unknown).toBeChecked();
  await page.getByRole("button", { name: "Component Ri", exact: true }).click();
  await expect(field).toHaveValue("2.5");
  await unknown.check();
  await expect(field).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Component Ri", exact: true }),
  ).toContainText("? Ω");
  // An explicit request for a known value retains the existing default of 5 ohms.
  await unknown.uncheck();
  await expect(field).toHaveValue("5");
  await expect(
    page.getByRole("button", { name: "Component Ri", exact: true }),
  ).toContainText("5 Ω");
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  await page.reload();
  await page.getByRole("button", { name: "Component R2", exact: true }).click();
  await expect(field).toHaveValue("");
  await expect(unknown).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Component R2", exact: true }),
  ).toContainText("? Ω");
  await page.getByRole("button", { name: "Component Ri", exact: true }).click();
  await expect(field).toHaveValue("5");
  await expect(unknown).not.toBeChecked();
  await page.getByRole("button", { name: "Component R2", exact: true }).click();
  await page.screenshot({
    path: "docs/unknown-resistance.png",
    fullPage: false,
  });
});

test("delete selected circuit items and AVOW boxes without clearing other items", async ({
  page,
}) => {
  await boot(page);
  const circuitDelete = page.getByRole("button", {
    name: "Delete selected circuit item",
    exact: true,
  });
  const avowDelete = page.getByRole("button", {
    name: "Delete selected AVOW box",
    exact: true,
  });
  await expect(circuitDelete).toBeDisabled();
  await expect(avowDelete).toBeDisabled();
  await page.getByRole("button", { name: "Component R1", exact: true }).click();
  await expect(circuitDelete).toBeEnabled();
  await expect(avowDelete).toBeDisabled();
  await page.screenshot({ path: "docs/editor-controls.png", fullPage: false });
  await circuitDelete.click();
  await expect(
    page.getByRole("button", { name: "Component R1", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Component R2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Component R3", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add circuit R1", exact: true }),
  ).toBeEnabled();
  const draft = await page.evaluate(
    () => JSON.parse(localStorage.getItem("avow-draft")!) as Project,
  );
  expect(
    draft.circuit.wires.every(
      (w) => w.a.component !== "R1" && w.b.component !== "R1",
    ),
  ).toBe(true);
  // Deleting a circuit component leaves its AVOW representation editable.
  await page.getByRole("button", { name: "AVOW box R1", exact: true }).click();
  await expect(circuitDelete).toBeDisabled();
  await expect(avowDelete).toBeEnabled();
  await avowDelete.click();
  await expect(
    page.getByRole("button", { name: "AVOW box R1", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "AVOW box R2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "AVOW box R3", exact: true }),
  ).toBeVisible();
  const wireCount = await page.locator(".wire").count();
  await page.locator(".wire").first().focus();
  await circuitDelete.click();
  await expect(page.locator(".wire")).toHaveCount(wireCount - 1);
  const junctionCount = await page.locator(".junction").count();
  await page.getByRole("button", { name: "Junction", exact: true }).click();
  await expect(page.locator(".junction")).toHaveCount(junctionCount + 1);
  await circuitDelete.click();
  await expect(page.locator(".junction")).toHaveCount(junctionCount);
  await page
    .getByRole("button", { name: "Circuit source", exact: true })
    .focus();
  await expect(circuitDelete).toBeDisabled();
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Component R1", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "AVOW box R1", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Component R2", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Learn", exact: true }).click();
  await page
    .getByRole("button", { name: "Start tutorial", exact: true })
    .click();
  await page.getByRole("button", { name: "Component R1", exact: true }).click();
  await expect(circuitDelete).toBeDisabled();
  // The AVOW panel remains editable for this exercise, including at a touch-sized viewport.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Add AVOW R1", exact: true }).click();
  await expect(avowDelete).toBeEnabled();
  await avowDelete.tap();
  await expect(
    page.getByRole("button", { name: "AVOW box R1", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("header mode switcher stays in place through saving and offline status changes", async ({
  page,
}) => {
  await boot(page);
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  const nav = page.getByRole("navigation", { name: "Workspace mode" });
  for (const width of [1440, 1024, 780, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    const original = (await nav.boundingBox())!;
    let finishSave!: () => void;
    const saving = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    await page.route("**/api/v1/projects/*", async (route) => {
      await saving;
      await route.fulfill({ json: route.request().postDataJSON() });
    });
    await page.getByLabel("Project name").fill(`Layout at ${width}`);
    await expect(page.locator(".save-status")).toHaveText("Unsaved changes");
    expect((await nav.boundingBox())!.x).toBe(original.x);
    await expect(page.locator(".save-status")).toHaveText("Saving…");
    expect((await nav.boundingBox())!.x).toBe(original.x);
    finishSave();
    await expect(page.locator(".save-status")).toHaveText("Saved locally");
    expect(await nav.boundingBox()).toEqual(original);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.unroute("**/api/v1/projects/*");
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  const original = await nav.boundingBox();
  await page.route("**/api/**", (route) => route.abort());
  await page.getByLabel("Project name").fill("Offline layout");
  await expect(page.locator(".save-status")).toHaveText("Browser draft only");
  expect(await nav.boundingBox()).toEqual(original);
});

test("switch freely between modes and resume a tutorial without losing progress", async ({
  page,
  request,
}) => {
  await boot(page);
  const modeButton = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await modeButton("Learn").click();
  await modeButton("Explore").click();
  await modeButton("Author").click();
  await expect(page.getByLabel("Question", { exact: true })).toBeEditable();
  await modeButton("Learn").click();
  await modeButton("Start tutorial").click();
  await page.getByRole("button", { name: /Show hint/ }).click();
  await expect(page.locator(".score")).toHaveText("9/10");
  await fillBox(page, "R1", 354, 224);
  // Switch before the debounce completes: the student's diagram must still be saved.
  await modeButton("Explore").click();
  await expect(modeButton("Add circuit R2")).toBeEnabled();
  await expect(modeButton("Resume tutorial")).toBeVisible();
  await expect(modeButton("AVOW box R1")).toHaveCount(0);
  await modeButton("Add circuit R2").click();
  await modeButton("Learn").click();
  await expect(page.locator(".score")).toHaveText("9/10");
  await expect(modeButton("AVOW box R1")).toBeVisible();
  await expect(modeButton("Add circuit R2")).toBeDisabled();
  await modeButton("Explore").click();
  await expect(modeButton("Component R2")).toBeVisible();
  await modeButton("Author").click();
  const question = page.getByLabel("Question", { exact: true });
  await question.fill("My revised question");
  // Author changes should autosave even if Learn is resumed immediately.
  await modeButton("Learn").click();
  await expect(page.locator(".score")).toHaveText("9/10");
  await expect(
    page.getByText("My revised question", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  const projectId = await page.evaluate(
    () => JSON.parse(localStorage.getItem("avow-draft")!).id,
  );
  const saved = await request.get(`/api/v1/projects/${projectId}`);
  expect((await saved.json()).tutorial.exercises[0].question).toBe(
    "My revised question",
  );
  await modeButton("Explore").click();
  await page.reload();
  await expect(modeButton("Resume tutorial")).toBeVisible();
  await expect(modeButton("Check AVOW")).toBeEnabled();
  await modeButton("Author").click();
  await expect(question).toHaveValue("My revised question");
  await modeButton("Learn").click();
  await expect(page.locator(".score")).toHaveText("9/10");
  await expect(modeButton("AVOW box R1")).toBeVisible();
  await modeButton("Submit answer").click();
  await expect(modeButton("Continue")).toBeVisible();
});

test("complete all eight lessons using the editors, including hint and refresh recovery", async ({
  page,
}) => {
  await boot(page);
  await page.getByRole("button", { name: "Learn", exact: true }).click();
  await page
    .getByRole("button", { name: "Start tutorial", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Add circuit R2", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await expect(page.locator(".score")).toHaveText("8/10");
  await page.getByRole("button", { name: /Show hint/ }).click();
  await expect(page.locator(".score")).toHaveText("7/10");
  await fillBox(page, "R1", 354, 224);
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  await page.reload();
  await expect(page.locator(".score")).toHaveText("7/10");
  await expect(
    page.getByRole("button", { name: "AVOW box R1", exact: true }),
  ).toBeVisible();
  let completed = 0;
  async function assertOrthogonalWires() {
    const lines = await page.locator(".wire line:nth-of-type(2)").evaluateAll(
      (els) =>
        els.map((el) => ({
          x1: Number(el.getAttribute("x1")),
          y1: Number(el.getAttribute("y1")),
          x2: Number(el.getAttribute("x2")),
          y2: Number(el.getAttribute("y2")),
        })),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect((l.x1 === l.x2) !== (l.y1 === l.y2)).toBe(true);
    }
  }
  async function advance() {
    await assertOrthogonalWires();
    await page
      .getByRole("button", { name: "Submit answer", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Your diagrams agree." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    completed++;
    if (completed < 8)
      await expect(
        page.getByRole("button", { name: "Submit answer", exact: true }),
      ).toBeEnabled();
  }
  await advance();
  await fillBox(page, "R1", 354, 112, 0, 112);
  await fillBox(page, "R2", 354, 112);
  await advance();
  await fillBox(page, "R1", 177, 224);
  await fillBox(page, "R2", 177, 224, 177);
  await advance();
  await fillBox(page, "R1", 354, 112, 0, 112);
  await fillBox(page, "R2", 177, 112);
  await fillBox(page, "R3", 177, 112, 177);
  await advance();
  await page.getByLabel("Source type").selectOption("current");
  await fillBox(page, "R1", 354, 224);
  await advance();
  await fillBox(page, "R1", 354, 224);
  await page.getByLabel("Hold a property").selectOption("power");
  await expect(page.getByLabel("Held value")).toHaveValue("12");
  await advance();
  await fillBox(page, "R1", 177, 224);
  await advance();
  await expect(
    page.getByRole("button", { name: "Add AVOW R2", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Your answer").fill("3");
  await advance();
  await expect(
    page.getByRole("heading", { name: "Tutorial results", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".results tbody tr")).toHaveCount(8);
  await expect(page.locator(".results tbody tr").first()).toContainText("7/10");
  await expect(page.locator(".results tbody tr")).toContainText([
    "passed",
    "passed",
    "passed",
    "passed",
    "passed",
    "passed",
    "passed",
    "passed",
  ]);
});

test("author a text lesson, capture its diagrams, preview, and protect authored state", async ({
  page,
}) => {
  await boot(page);
  await page.getByRole("button", { name: "Author", exact: true }).click();
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  await page.getByLabel("Exercise name").fill("My first lesson");
  await page.getByLabel("Question", { exact: true }).fill("What is 1 plus 1?");
  for (const name of [
    "Complete rectangle",
    "Matching components",
    "Resistance values",
    "Matching connections",
  ])
    await page.getByLabel(name, { exact: true }).uncheck();
  await page.getByLabel("Text answer", { exact: true }).check();
  await page.getByLabel("Accepted answers").fill("2 two");
  await page.getByLabel("Allow circuit editing").uncheck();
  await page.getByLabel("Allow AVOW editing").uncheck();
  await page.getByRole("button", { name: "Capture starting diagrams" }).click();
  await page.getByRole("button", { name: "Preview this exercise" }).click();
  await page.getByLabel("Your answer").fill("two");
  await page
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.locator(".results tbody")).toContainText("My first lesson");
  await page.getByRole("button", { name: "Back to exploration" }).click();
  await page.getByRole("button", { name: "Author", exact: true }).click();
  await page.getByLabel("Selected exercise").selectOption("8");
  await expect(page.getByLabel("Question", { exact: true })).toHaveValue(
    "What is 1 plus 1?",
  );
  await expect(page.getByLabel("Allow AVOW editing")).not.toBeChecked();
});

test("legacy ZIP export/import and malformed import preserve the current project", async ({
  page,
}) => {
  await boot(page);
  const download = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("legacy");
  const result = await download;
  const path = await result.path();
  expect(result.suggestedFilename()).toBe("avow-tutorial.zip");
  expect(path).toBeTruthy();
  await page.locator("input[type=file]").setInputFiles({
    name: result.suggestedFilename(),
    mimeType: "application/zip",
    buffer: await readFile(path!),
  });
  await expect(page.getByRole("status")).toContainText("Imported successfully");
  await page.getByRole("button", { name: "Learn", exact: true }).click();
  await expect(page.locator(".lesson-list button")).toHaveCount(8);
  const name = await page.getByLabel("Project name").inputValue();
  await page.locator("input[type=file]").setInputFiles({
    name: "bad.avo",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("not an AVOW file"),
  });
  await expect(page.getByRole("status")).toContainText("Expected an .avo file");
  await expect(page.getByLabel("Project name")).toHaveValue(name);
  await expect(page.locator(".lesson-list button")).toHaveCount(8);
});

test("offline editing keeps drafts and does not change tutorial scores", async ({
  page,
}) => {
  await boot(page);
  await page.getByRole("button", { name: "Learn", exact: true }).click();
  await page
    .getByRole("button", { name: "Start tutorial", exact: true })
    .click();
  await page.route("**/api/**", (route) => route.abort());
  await page.getByRole("button", { name: "Show hint", exact: false }).click();
  await expect(
    page.getByRole("button", { name: "Submit answer", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".score")).toHaveText("10/10");
  await fillBox(page, "R1", 354, 224);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "AVOW box R1", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".score")).toHaveText("10/10");
  await page.unroute("**/api/**");
  await expect(
    page.getByRole("button", { name: "Submit answer", exact: true }),
  ).toBeEnabled({ timeout: 12000 });
  await page
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeVisible();
});

test("desktop and narrow layouts keep logical dimensions and support pointer resizing", async ({
  page,
}) => {
  await boot(page);
  await page
    .getByRole("button", { name: "Clear AVOW diagram", exact: true })
    .click();
  await fillBox(page, "R1", 100, 80);
  const diagram = page.getByRole("group", { name: "AVOW editor", exact: true });
  const shape = page.getByRole("button", { name: "AVOW box R1", exact: true });
  const original = await shape.boundingBox();
  expect(original).toBeTruthy();
  const corner = page.locator(".resize-handle.se");
  await corner.scrollIntoViewIfNeeded();
  const bounds = await corner.boundingBox();
  expect(bounds).toBeTruthy();
  const before = Number(await page.getByLabel("Box width").inputValue());
  await page.mouse.move(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds!.x + bounds!.width / 2 + 25,
    bounds!.y + bounds!.height / 2 + 20,
  );
  await page.mouse.up();
  expect(Number(await page.getByLabel("Box width").inputValue())).not.toBe(
    before,
  );
  const logicalWidth = await page.getByLabel("Box width").inputValue();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel("Box width")).toHaveValue(logicalWidth);
  await expect(diagram).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await expect(page.locator(".mobile-save-status")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByRole("button", { name: "New", exact: true }).click();
  const starter = (await (
    await page.request.get("/api/v1/starter")
  ).json()) as Project;
  starter.id = crypto.randomUUID();
  await importNative(page, starter);
  await page.getByRole("button", { name: "Check AVOW", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your diagrams agree." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notice" }).click();
  await expect(page.locator(".save-status")).toHaveText("Saved locally");
  await page.screenshot({ path: "docs/avow-web-preview.png", fullPage: true });
});

test("touch dragging, keyboard wiring, and recovery after immediately creating another project", async ({
  page,
  context,
}) => {
  await boot(page);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByLabel("Project name").fill("Recent draft to recover");
  await page
    .getByRole("button", { name: "Add circuit R1", exact: true })
    .click();
  for (const label of [
    "Connect source terminal 1",
    "Connect R1 terminal 1",
    "Connect source terminal 2",
    "Connect R1 terminal 2",
  ])
    await page.getByRole("button", { name: label, exact: true }).press("Enter");
  await page
    .getByRole("button", { name: "Check circuit", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your circuit is connected." }),
  ).toBeVisible();
  await fillBox(page, "R1", 100, 80);
  await page.setViewportSize({ width: 390, height: 844 });
  const shape = page
    .getByRole("button", { name: "AVOW box R1", exact: true })
    .locator("rect")
    .first();
  await shape.scrollIntoViewIfNeeded();
  const bounds = (await shape.boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: x + 35, y: y - 35 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  expect(Number(await page.getByLabel("Box x").inputValue())).toBeGreaterThan(
    0,
  );
  expect(Number(await page.getByLabel("Box y").inputValue())).toBeGreaterThan(
    0,
  );
  await page.getByLabel("Project name").fill("Unflushed draft to recover");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page
    .getByRole("button", { name: "Unflushed draft to recover", exact: true })
    .click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Unflushed draft to recover",
  );
  await expect(
    page.getByRole("button", { name: "AVOW box R1", exact: true }),
  ).toBeVisible();
});

test("AVOW parity: composite V/I summary, constraint markings and handles, wiring parity, and legacy no_cct/shared export", async ({
  page,
}) => {
  await boot(page);
  // 1. Composite total V / I bounding lines & summary on full and unheld partial rectangles
  await page.getByRole("button", { name: "Check AVOW", exact: true }).click();
  await expect(page.getByTestId("summary-voltage")).toHaveText("6 V");
  await expect(page.getByTestId("summary-current")).toHaveText("2 A");
  await expect(page.getByTestId("avow-summary")).toContainText(
    "Composite AVOW: 6 V · 2 A · 3 Ω · 12 W",
  );

  // Switch to an unheld partial single-box diagram and check measured totals
  await page.getByRole("button", { name: "Clear circuit", exact: true }).click();
  await page
    .getByRole("button", { name: "Clear AVOW diagram", exact: true })
    .click();
  await page.getByLabel("Hold voltage boundary").uncheck();
  await page.getByLabel("Hold current boundary").uncheck();
  await page
    .getByRole("button", { name: "Add circuit R1", exact: true })
    .click();
  await page.getByLabel("Resistance · Ω", { exact: true }).fill("3");
  await page.getByLabel("Resistance · Ω", { exact: true }).press("Tab");
  for (const label of [
    "Connect source terminal 1",
    "Connect R1 terminal 1",
    "Connect source terminal 2",
    "Connect R1 terminal 2",
  ])
    await page.getByRole("button", { name: label, exact: true }).press("Enter");
  await fillBox(page, "R1", 177, 112, 0, 0);
  await page.getByRole("button", { name: "Check AVOW", exact: true }).click();
  await expect(page.getByTestId("summary-voltage")).toHaveText("3 V");
  await expect(page.getByTestId("summary-current")).toHaveText("1 A");
  await expect(page.getByTestId("avow-summary")).toContainText("3 V · 1 A");

  // Electrical axis ticks & direct Box voltage / Box current inputs
  await expect(page.getByTestId("avow-tick-v")).toHaveText([
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
  ]);
  await expect(page.getByTestId("avow-tick-i")).toHaveText([
    "0.5",
    "1",
    "1.5",
    "2",
  ]);
  await page.getByRole("button", { name: "AVOW box R1", exact: true }).click();
  await numeric(page, "Box voltage · V", 4);
  await numeric(page, "Box current · A", 1.5);
  await expect(page.getByLabel("Box voltage · V", { exact: true })).toHaveValue(
    "4",
  );
  await expect(page.getByLabel("Box current · A", { exact: true })).toHaveValue(
    "1.5",
  );
  await numeric(page, "Box voltage · V", 3);
  await numeric(page, "Box current · A", 1);
  await expect(page.getByLabel("Box width", { exact: true })).toHaveValue(
    "177",
  );
  await expect(page.getByLabel("Box height", { exact: true })).toHaveValue(
    "112",
  );

  // 2. Distinct constraint markings and handle sets on AVOW box
  const r1Box = page.getByRole("button", { name: "AVOW box R1", exact: true });
  await r1Box.click();
  await expect(page.locator(".resize-handle")).toHaveCount(8);

  await page.getByLabel("Hold a property").selectOption("resistance");
  await expect(r1Box).toHaveAttribute("data-constraint", "resistance");
  await expect(page.getByTestId("constraint-mark-resistance")).toBeVisible();
  await expect(page.locator(".resize-handle")).toHaveCount(2);
  await expect(page.locator(".resize-handle.sw")).toBeVisible();
  await expect(page.locator(".resize-handle.ne")).toBeVisible();

  await page.getByLabel("Hold a property").selectOption("voltage");
  await expect(page.getByTestId("constraint-mark-voltage")).toBeAttached();
  await expect(page.locator(".resize-handle")).toHaveCount(2);
  await expect(page.locator(".resize-handle.w")).toBeVisible();
  await expect(page.locator(".resize-handle.e")).toBeVisible();

  await page.getByLabel("Hold a property").selectOption("current");
  await expect(page.getByTestId("constraint-mark-current")).toBeAttached();
  await expect(page.locator(".resize-handle")).toHaveCount(2);
  await expect(page.locator(".resize-handle.n")).toBeVisible();
  await expect(page.locator(".resize-handle.s")).toBeVisible();

  await page.getByLabel("Hold a property").selectOption("power");
  await expect(page.getByTestId("constraint-mark-power")).toBeVisible();
  await expect(page.locator(".resize-handle")).toHaveCount(4);

  // 3. Interactive wiring: block short circuit, tap onto wire to insert junction, detach & re-attach wire end
  const wiresBefore = await page.locator(".wire").count();
  await page
    .getByRole("button", { name: "Connect R1 terminal 1", exact: true })
    .press("Enter");
  await page
    .getByRole("button", { name: "Connect R1 terminal 2", exact: true })
    .press("Enter");
  await expect(page.locator(".board-caption.warning")).toContainText("Short!");
  await expect(page.locator(".wire")).toHaveCount(wiresBefore);

  // Tap R2 terminal 1 onto existing wire -> auto-inserts a junction
  await page
    .getByRole("button", { name: "Add circuit R2", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Connect R2 terminal 1", exact: true })
    .press("Enter");
  await page.locator(".wire").first().click();
  await expect(page.locator(".junction")).toHaveCount(1);
  await expect(page.locator(".wire")).toHaveCount(wiresBefore + 2);

  // Select the tapped wire (R2:1 -> J:1), detach end 1 (R2:1), and re-attach J:1 to R2:2
  const wireCountAfterTap = await page.locator(".wire").count();
  await page.locator(".wire").last().focus();
  await expect(
    page.getByRole("button", { name: "Detach wire end 1", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Detach wire end 1", exact: true })
    .press("Enter");
  await expect(page.locator(".wire")).toHaveCount(wireCountAfterTap - 1);
  await page
    .getByRole("button", { name: "Connect R2 terminal 2", exact: true })
    .press("Enter");
  await expect(page.locator(".wire")).toHaveCount(wireCountAfterTap);

  // 4. Author no_cct / no_avow toggle & shared-label legacy ZIP round-trip
  await page.getByRole("button", { name: "Author", exact: true }).click();
  await page.getByRole("button", { name: "New tutorial", exact: true }).click();
  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  await page.getByLabel("Exercise name").fill("SharedEx");
  await page.getByLabel("Question", { exact: true }).fill("First shared Q");
  await page.getByLabel("Omit circuit in legacy export (no_cct)").check();
  await expect(
    page.getByLabel("Omit circuit in legacy export (no_cct)"),
  ).toBeChecked();

  await page.getByRole("button", { name: "Add exercise", exact: true }).click();
  await page.getByLabel("Exercise name").fill("SharedEx");
  await page.getByLabel("Question", { exact: true }).fill("Second shared Q");
  await page.getByLabel("Omit circuit in legacy export (no_cct)").check();

  const download = page.waitForEvent("download");
  await page.getByLabel("Export format").selectOption("legacy");
  const result = await download;
  const path = await result.path();
  await page.locator("input[type=file]").setInputFiles({
    name: result.suggestedFilename(),
    mimeType: "application/zip",
    buffer: await readFile(path!),
  });
  await expect(page.getByRole("status")).toContainText("Imported successfully");
  await page.getByRole("button", { name: "Author", exact: true }).click();
  await expect(page.getByLabel("Selected exercise").locator("option")).toHaveCount(2);
  await expect(page.getByLabel("Exercise name")).toHaveValue("SharedEx");
  await expect(
    page.getByLabel("Omit circuit in legacy export (no_cct)"),
  ).toBeChecked();
});
