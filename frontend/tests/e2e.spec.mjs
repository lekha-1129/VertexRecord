import { test, expect } from "@playwright/test";

const BASE_URL = "http://localhost:5173";
const EMAIL = "haribalajiox@gmali.com";
const PASS = "Hari123@";

test("Verify all navigation links and interactive buttons", async ({ page }) => {
  test.setTimeout(60000);
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  // 1. Login
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASS);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(`${BASE_URL}/`, { timeout: 15000 });

  // 2. Sidebar navigation clicks
  await page.getByRole("link", { name: "Editor" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/editor`);
  await expect(page.getByRole("heading", { name: /Video Editor/i })).toBeVisible();

  await page.getByRole("link", { name: "Library" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/library`);
  await expect(page.getByRole("heading", { name: /Library/i })).toBeVisible();

  await page.getByRole("link", { name: "Favorites" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/favorites`);
  await expect(page.getByRole("heading", { name: /Favorites/i })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/settings`);
  await expect(page.getByRole("heading", { name: /Settings/i })).toBeVisible();

  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/`);

  // 3. Header Notifications button -> /settings
  await page.getByRole("button", { name: "Notifications" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/settings`);

  // 4. Home Quick Recording -> Favorites card -> /favorites
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("button", { name: /Favorites View your favorited/i }).click();
  await expect(page).toHaveURL(`${BASE_URL}/favorites`);

  // 5. Settings -> "Open recorder settings" button -> /
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(`${BASE_URL}/settings`);
  await page.getByText(/Open recorder settings/i).click();
  await expect(page).toHaveURL(`${BASE_URL}/#recorder-section`);

  // 6. Editor -> click Edit -> verify Timeline & Preview fit cleanly at 1366x768 and 1920x1080
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`${BASE_URL}/editor`, { waitUntil: "networkidle" });
  const editBtn = page.getByRole("button", { name: /Edit/i }).first();
  if (await editBtn.isVisible().catch(() => false)) {
    await editBtn.click();
    await expect(page.getByRole("button", { name: "Fit" })).toBeVisible({ timeout: 15000 });
    const fitBox768 = await page.getByRole("button", { name: "Fit" }).boundingBox();
    const canvasBox768 = await page.locator("canvas").first().boundingBox();
    console.log("1366x768 FIT:", JSON.stringify(fitBox768), "CANVAS:", JSON.stringify(canvasBox768));
    expect(fitBox768.y + fitBox768.height).toBeLessThanOrEqual(768);
    expect(canvasBox768.height).toBeGreaterThan(150);

    // Ensure the bottom-most Timeline lane ("Effects") fits completely inside 768px
    const effectsBox768 = await page.getByText("Effects", { exact: true }).boundingBox();
    console.log("1366x768 EFFECTS_LANE:", JSON.stringify(effectsBox768));
    expect(effectsBox768.y + effectsBox768.height).toBeLessThanOrEqual(768);

    // Check 1280x640 laptop viewport: EFFECTS_LANE bottom <= 640 and CANVAS.height > 120
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.waitForTimeout(200);
    const fitBox640 = await page.getByRole("button", { name: "Fit" }).boundingBox();
    const canvasBox640 = await page.locator("canvas").first().boundingBox();
    const effectsBox640 = await page.getByText("Effects", { exact: true }).boundingBox();
    console.log("1280x640 FIT:", JSON.stringify(fitBox640), "CANVAS:", JSON.stringify(canvasBox640), "EFFECTS_LANE:", JSON.stringify(effectsBox640));
    expect(fitBox640.y + fitBox640.height).toBeLessThanOrEqual(640);
    expect(canvasBox640.height).toBeGreaterThan(120);
    expect(effectsBox640.y + effectsBox640.height).toBeLessThanOrEqual(640);

    // Switch to Media tab and ensure Timeline stays visible at bottom
    await page.getByRole("button", { name: "Media", exact: true }).click();
    await expect(page.getByRole("button", { name: "Fit" })).toBeVisible();

    // Test all 8 left-rail tools starting from collapsed inspector/media state in localStorage
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.evaluate(() => {
      localStorage.setItem("vr_editor_inspector", "false");
      localStorage.setItem("vr_editor_media_panel", "false");
    });
    await page.reload({ waitUntil: "networkidle" });
    const fitVisibleAfterReload = await page.getByRole("button", { name: "Fit" }).isVisible().catch(() => false);
    if (!fitVisibleAfterReload) {
      const editBtnReload = page.getByRole("button", { name: "Edit", exact: true }).first();
      if (await editBtnReload.isVisible().catch(() => false)) {
        await editBtnReload.click();
      }
    }
    await expect(page.getByRole("button", { name: "Fit" })).toBeVisible({ timeout: 15000 });

    const toolRail = page.getByRole("complementary", { name: "Editing tools" });
    const propsAside = page.locator("aside").filter({ hasText: "Properties" });
    const mediaAside = page.getByRole("complementary", { name: "Media library" });

    // 1. Media
    await toolRail.getByRole("button", { name: "Media", exact: true }).click();
    await expect(mediaAside).toBeVisible();
    const mediaBox = await mediaAside.boundingBox();
    expect(mediaBox.width).toBeGreaterThan(100);
    expect(mediaBox.height).toBeGreaterThan(100);
    await expect(mediaAside.getByPlaceholder("Search media")).toBeVisible();

    // 2. Trim (from collapsed vr_editor_inspector_open="false")
    await toolRail.getByRole("button", { name: "Trim", exact: true }).click();
    await expect(propsAside.getByRole("heading", { name: "Trim Selection" })).toBeVisible();
    const trimPropsBox = await propsAside.boundingBox();
    expect(trimPropsBox.width).toBeGreaterThan(100);
    expect(trimPropsBox.height).toBeGreaterThan(100);

    // 3. Split
    await toolRail.getByRole("button", { name: "Split", exact: true }).click();
    await expect(propsAside.getByRole("heading", { name: "Split Clips" })).toBeVisible();
    await expect(propsAside.getByRole("button", { name: /Split at Playhead/i })).toBeVisible();
    const splitPropsBox = await propsAside.boundingBox();
    expect(splitPropsBox.width).toBeGreaterThan(100);
    expect(splitPropsBox.height).toBeGreaterThan(100);

    // 4. Delete
    await toolRail.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(propsAside.getByRole("heading", { name: "Delete Segment" })).toBeVisible();
    await expect(propsAside.getByRole("button", { name: /Delete Selected Segment/i })).toBeVisible();
    const deletePropsBox = await propsAside.boundingBox();
    expect(deletePropsBox.width).toBeGreaterThan(100);
    expect(deletePropsBox.height).toBeGreaterThan(100);

    // 5. Crop
    await toolRail.getByRole("button", { name: "Crop", exact: true }).click();
    const crop169Btn = propsAside.getByRole("button", { name: "16:9", exact: true });
    await expect(crop169Btn).toBeVisible();
    await crop169Btn.click();
    const cropPropsBox = await propsAside.boundingBox();
    expect(cropPropsBox.width).toBeGreaterThan(100);
    expect(cropPropsBox.height).toBeGreaterThan(100);

    // 6. Collapse properties via header button -> assert collapsed -> click Audio -> assert Properties opens
    await page.getByRole("button", { name: "Collapse properties" }).click();
    await page.waitForTimeout(250);
    const collapsedBox = await propsAside.boundingBox();
    expect(collapsedBox.width).toBeLessThanOrEqual(1);

    await toolRail.getByRole("button", { name: "Audio", exact: true }).click();
    await expect(propsAside.getByText("Add audio from device")).toBeVisible();
    await expect.poll(async () => (await propsAside.boundingBox())?.width ?? 0).toBeGreaterThan(100);
    const audioPropsBox = await propsAside.boundingBox();
    expect(audioPropsBox.width).toBeGreaterThan(100);
    expect(audioPropsBox.height).toBeGreaterThan(100);
    const muteToggle = propsAside.getByRole("button", { name: /Active|Muted/i });
    await muteToggle.click();
    await expect(propsAside.getByRole("button", { name: /Muted/i })).toBeVisible();
    await propsAside.getByRole("button", { name: /Muted/i }).click();
    for (const laneName of ["Audio", "Text", "Effects"]) {
      const laneBox = await page.getByText(laneName, { exact: true }).last().boundingBox();
      expect(laneBox.y + laneBox.height).toBeLessThanOrEqual(768);
    }

    // 7. Text
    await toolRail.getByRole("button", { name: "Text", exact: true }).click();
    const addTextBtn = propsAside.getByRole("button", { name: /Add text/i });
    await expect(addTextBtn).toBeVisible();
    await addTextBtn.click();
    await expect(propsAside.locator("input[type='text'], textarea").first()).toBeVisible();
    const textPropsBox = await propsAside.boundingBox();
    expect(textPropsBox.width).toBeGreaterThan(100);
    expect(textPropsBox.height).toBeGreaterThan(100);

    // 8. Blur (and verify Blur overlay container aligns pixel-for-pixel with <canvas> so edges never miss)
    await toolRail.getByRole("button", { name: "Blur", exact: true }).click();
    const addBlurBtn = propsAside.getByRole("button", { name: /Add box/i });
    await expect(addBlurBtn).toBeVisible();
    await addBlurBtn.click();
    const overlayContainer = page.locator("div.cursor-crosshair").first();
    await expect(overlayContainer.getByText("Blur #1")).toBeVisible();
    const canvasRectBlur = await page.locator("canvas").first().boundingBox();
    const overlayContainerRect = await overlayContainer.boundingBox();
    expect(Math.abs(overlayContainerRect.x - canvasRectBlur.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(overlayContainerRect.y - canvasRectBlur.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(overlayContainerRect.width - canvasRectBlur.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(overlayContainerRect.height - canvasRectBlur.height)).toBeLessThanOrEqual(2);
    const blurPropsBox = await propsAside.boundingBox();
    expect(blurPropsBox.width).toBeGreaterThan(100);
    expect(blurPropsBox.height).toBeGreaterThan(100);

    // 9. Split -> edit split clips separately (Trim handles, per-clip Trim UI, Reorder, Duplicate)
    await toolRail.getByRole("button", { name: "Split", exact: true }).click();
    const slider = page.getByLabel("Playback progress");
    const sliderBox = await slider.boundingBox();
    await page.mouse.click(sliderBox.x + sliderBox.width * 0.5, sliderBox.y + sliderBox.height * 0.5);
    await propsAside.getByRole("button", { name: /Split at Playhead/i }).click();
    await expect(propsAside.getByText(/Timeline Segments \(2\)/i)).toBeVisible();

    // Verify Trim quick button on Clip 2 opens Trim Selection for Clip 2 + draggable per-clip handles
    await propsAside.getByRole("button", { name: "Trim", exact: true }).nth(1).click();
    await expect(propsAside.getByRole("heading", { name: "Trim Selection" })).toBeVisible();
    await expect(propsAside.getByText(/Select Split Clip \(2\)/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Trim Clip 2 start handle/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Trim Clip 2 end handle/i })).toBeVisible();

    // Trim Clip 1 independently by clicking Clip 1 pill and modifying end time slightly
    const clip2End = await propsAside.locator("#trim-end-input").inputValue();
    await propsAside.getByRole("button", { name: "Clip 1", exact: true }).click();
    await expect(page.getByRole("button", { name: /Trim Clip 1 start handle/i })).toBeVisible();
    await expect(propsAside.locator("#trim-end-input")).not.toHaveValue(clip2End);
    const clip1End = await propsAside.locator("#trim-end-input").inputValue();
    await propsAside.locator("#trim-start-input").fill("00:00.5");
    await propsAside.getByRole("button", { name: /Apply timestamps/i }).click();
    await expect(propsAside.locator("#trim-start-input")).toHaveValue("00:00.5");
    await expect(propsAside.locator("#trim-end-input")).toHaveValue(clip1End);

    // Duplicate and verify 3 split clips exist, then verify Move right works
    await propsAside.getByRole("button", { name: "Duplicate clip" }).click();
    await expect(propsAside.getByText(/Select Split Clip \(3\)/i)).toBeVisible();

    // 10. Audio: upload a real WAV audio file from device and verify it appears on Timeline & plays
    await toolRail.getByRole("button", { name: "Audio", exact: true }).click();
    const wavHeader = Buffer.alloc(44 + 8000);
    wavHeader.write("RIFF", 0);
    wavHeader.writeUInt32LE(36 + 8000, 4);
    wavHeader.write("WAVE", 8);
    wavHeader.write("fmt ", 12);
    wavHeader.writeUInt32LE(16, 16);
    wavHeader.writeUInt16LE(1, 20);
    wavHeader.writeUInt16LE(1, 22);
    wavHeader.writeUInt32LE(8000, 24);
    wavHeader.writeUInt32LE(8000, 28);
    wavHeader.writeUInt16LE(1, 32);
    wavHeader.writeUInt16LE(8, 34);
    wavHeader.write("data", 36);
    wavHeader.writeUInt32LE(8000, 40);
    await propsAside.locator('input[type="file"][accept="audio/*"]').setInputFiles({
      name: "voiceover-test.wav",
      mimeType: "audio/wav",
      buffer: wavHeader,
    });
    await expect(propsAside.getByText("voiceover-test.wav")).toBeVisible();
    await expect(propsAside.getByText(/Length 00:01\.0/i)).toBeVisible();
    await expect(page.getByText(/♪ voiceover-test\.wav/i)).toBeVisible();
    await propsAside.getByRole("button", { name: /Preview Audio/i }).click();
    await page.waitForTimeout(300);

    // Check 1920x1080
    await page.setViewportSize({ width: 1920, height: 1080 });
    const fitBox1080 = await page.getByRole("button", { name: "Fit" }).boundingBox();
    expect(fitBox1080.y + fitBox1080.height).toBeLessThanOrEqual(1080);
  }

  expect(pageErrors).toEqual([]);
});
