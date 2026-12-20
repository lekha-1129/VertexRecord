import { expect, test } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:4179";

const primaryAdmin = {
  id: 1,
  full_name: "Primary Administrator",
  email: "primary@example.com",
  role: "super_admin",
  is_active: true,
  is_primary: true,
  permissions: ["*"],
};

async function mockAdminApi(page, admin = primaryAdmin, healthOverrides = {}, administratorOverrides = {}) {
  let invitation = null;
  const emailDeliveryConfigured = administratorOverrides.email_delivery_configured ?? true;
  await page.addInitScript(() => {
    localStorage.setItem("vc_admin_token", "playwright-test-token");
  });
  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    const corsHeaders = {
      "access-control-allow-origin": apiOrigin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };

    if (method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    let status = 200;
    let body = {};
    if (pathname === "/api/admin/auth/me") {
      body = admin;
    } else if (pathname === "/api/admin/dashboard/overview") {
      body = { summary: {}, daily_users: [], daily_recordings: [] };
    } else if (pathname === "/api/admin/settings") {
      body = {
        admin,
        platform: {
          active_user_window_minutes: 15,
          max_upload_mb: 500,
          admin_token_expire_minutes: 60,
          supabase_configured: false,
          smtp_email_configured: true,
        },
      };
    } else if (pathname === "/api/admin/administrators" && method === "GET") {
      body = {
        administrators: [],
        invitations: invitation ? [invitation] : [],
        email_delivery_configured: emailDeliveryConfigured,
        ...administratorOverrides,
      };
    } else if (pathname === "/api/admin/administrators/invitations" && method === "POST") {
      invitation = {
        id: 1,
        email: "invited@example.com",
        full_name: "Invited Administrator",
        role: "analyst",
        status: "pending",
        email_delivery_status: emailDeliveryConfigured ? "sent" : "not_configured",
      };
      status = 201;
      body = {
        ...invitation,
        activation_url: "http://127.0.0.1:4179/admin/activate#token=test-token",
        email_sent: emailDeliveryConfigured,
        email_delivery_error: emailDeliveryConfigured ? null : "Email delivery is not configured.",
      };
    } else if (pathname === "/api/admin/system/health") {
      body = {
        api_status: "operational",
        api_latency_ms: 14,
        last_successful_at: "2025-01-01T00:00:00Z",
        database_status: "connected",
        database_latency_ms: 5,
        storage_status: "available",
        storage_provider: "Local server storage",
        disk_total_bytes: 1000000,
        disk_used_bytes: 500000,
        disk_free_bytes: 500000,
        upscaler_storage_status: "available",
        upscaler_storage_backend: "local",
        worker: null,
        total_recordings: 0,
        recordings_storage_bytes: 0,
        ai_services: [{ name: "Gemini API", status: "configured_unverified" }],
        error_trends: [],
        recent_errors: [{
          id: 1,
          type: "HTTP 500",
          service: "Backend API",
          severity: "critical",
          description: "An unexpected server error was recorded.",
          created_at: "2025-01-01T00:00:00Z",
        }],
        ...healthOverrides,
      };
    }

    await route.fulfill({
      status,
      contentType: "application/json",
      headers: corsHeaders,
      body: JSON.stringify(body),
    });
  });
}

test("admin login supports password visibility and announces authentication errors", async ({ page }) => {
  await page.route("**/api/admin/auth/login", async (route) => {
    const corsHeaders = {
      "access-control-allow-origin": apiOrigin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      headers: corsHeaders,
      body: JSON.stringify({ detail: "Invalid administrator credentials" }),
    });
  });
  await page.goto("/admin/login");

  await page.getByLabel("Administrator Email").fill("admin@example.com");
  const password = page.getByRole("textbox", { name: "Password" });
  await password.fill("wrong-password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Sign in to Admin Console" }).click();
  await expect(page.getByRole("alert")).toContainText("Invalid administrator credentials");
});

test("temporary session verification failure preserves the token and supports retry", async ({ page }) => {
  let authChecks = 0;
  let sessionRetryEnabled = false;
  await page.addInitScript(() => {
    localStorage.setItem("vc_admin_token", "playwright-test-token");
  });
  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const corsHeaders = {
      "access-control-allow-origin": apiOrigin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (pathname === "/api/admin/auth/me") {
      authChecks += 1;
      if (!sessionRetryEnabled) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          headers: corsHeaders,
          body: JSON.stringify({ detail: "private server exception" }),
        });
      } else {
        await route.fulfill({ status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify(primaryAdmin) });
      }
      return;
    }
    if (pathname === "/api/admin/system/health") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: corsHeaders,
        body: JSON.stringify({
          api_status: "operational",
          api_latency_ms: 10,
          last_successful_at: "2025-01-01T00:00:00Z",
          database_status: "connected",
          database_latency_ms: 5,
          storage_status: "available",
          ai_services: [],
          recent_errors: [],
          worker: null,
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", headers: corsHeaders, body: JSON.stringify({}) });
  });

  await page.goto("/admin/system-activity");
  await expect(page.getByRole("button", { name: "Retry session check" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("server could not complete");
  expect(await page.evaluate(() => localStorage.getItem("vc_admin_token"))).toBe("playwright-test-token");

  sessionRetryEnabled = true;
  await page.getByRole("button", { name: "Retry session check" }).click();
  await expect(page).toHaveURL(/\/admin\/system-activity$/);
  await expect(page.getByRole("main").getByRole("heading", { name: "System Activity" })).toBeVisible();
  expect(authChecks).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => localStorage.getItem("vc_admin_token"))).toBe("playwright-test-token");
});

test("only the primary administrator sees administrator-management controls", async ({ page }) => {
  const administrator = {
    ...primaryAdmin,
    role: "admin",
    is_primary: false,
    permissions: ["settings:read"],
  };
  await mockAdminApi(page, administrator);
  await page.goto("/admin/settings");

  await expect(page.getByRole("heading", { name: "Administrator Access" })).toBeVisible();
  await expect(page.getByText(/Contact the primary Super Admin to request an access change/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Administrator" })).toHaveCount(0);
});

test("primary administrator can create an invitation and see its delivery result", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("/admin/settings");

  await page.getByRole("button", { name: "Add Administrator" }).click();
  await expect(page.getByRole("dialog", { name: "Add Administrator" })).toBeVisible();
  await page.getByLabel("Full name").fill("Invited Administrator");
  await page.getByLabel("Email address").fill("invited@example.com");
  await page.getByLabel("Role").selectOption("analyst");
  await page.getByRole("button", { name: "Send Invitation" }).click();

  await expect(page.getByText("Invitation email sent successfully.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("One-time administrator activation link")).toHaveValue(/admin\/activate#token=test-token/);
});

test("administrator can create a manual activation link when email delivery is unconfigured", async ({ page }) => {
  await mockAdminApi(page, primaryAdmin, {}, { email_delivery_configured: false });
  await page.goto("/admin/settings");

  await page.getByRole("button", { name: "Add Administrator" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("does not send an email");
  await page.getByLabel("Full name").fill("Invited Administrator");
  await page.getByLabel("Email address").fill("invited@example.com");
  await page.getByRole("button", { name: "Create activation link" }).click();

  await expect(page.locator("#admin-console").getByText("Email delivery is not configured.", { exact: true })).toBeVisible();
  await expect(page.getByText("One-time activation link · not emailed", { exact: true })).toBeVisible();
  await expect(page.getByText("Invitation email sent successfully.", { exact: true })).toHaveCount(0);
});

test("System Activity reports essential health data and hides worker metrics when unconfigured", async ({ page }) => {
  await mockAdminApi(page, primaryAdmin, {
    recent_errors: [{
      id: 1,
      type: "HTTP 500",
      service: "Backend API",
      severity: "critical",
      description: "An unexpected server error was recorded.",
      created_at: "2025-01-01T00:00:00Z",
    }],
  });
  await page.goto("/admin/system-activity");
  await expect.poll(async () => page.locator("#admin-console main p").first().evaluate(
    (paragraph) => getComputedStyle(paragraph).fontSize,
  )).toBe("16px");

  await expect(page.getByRole("heading", { name: "Backend API Health" })).toBeVisible();
  await expect(page.getByText("14 ms", { exact: true })).toBeVisible();
  await expect(page.getByText("Gemini API", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Background Worker" })).toHaveCount(0);
  await expect(page.getByText("An unexpected server error was recorded.", { exact: true })).toBeVisible();
  await expect(page.getByText(/private server exception|\/api\/admin\/users/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh system health" })).toBeVisible();
});

test("System Activity identifies unavailable error history when the database is disconnected", async ({ page }) => {
  await mockAdminApi(page, primaryAdmin, {
    database_status: "disconnected",
    database_error: "Database is unavailable.",
    error_trends: [],
    recent_errors: [],
  });
  await page.goto("/admin/system-activity");

  await expect(page.getByText("Error history is unavailable", { exact: true })).toBeVisible();
  await expect(page.getByText("The database is disconnected, so saved error history cannot be checked.", { exact: true })).toBeVisible();
});

test("configured background worker metrics are displayed", async ({ page }) => {
  await mockAdminApi(page, primaryAdmin, {
    worker: {
      status: "configured_unverified",
      heartbeat_monitored: false,
      queued_jobs: 2,
      processing_jobs: 1,
      failed_jobs: 3,
    },
  });
  await page.goto("/admin/system-activity");

  await expect(page.getByRole("heading", { name: "Background Worker" })).toBeVisible();
  await expect(page.getByText("Pending jobs", { exact: true })).toBeVisible();
  await expect(page.getByText("2", { exact: true })).toBeVisible();
  await expect(page.getByText("The worker is configured, but its process heartbeat is not monitored.", { exact: true })).toBeVisible();
});

test("User Management navigation works on mobile without horizontal overflow or runtime errors", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await mockAdminApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/dashboard");

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Toggle User Management navigation" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Toggle Recording Management navigation" }).click();
  await expect(page).toHaveURL(/\/admin\/recordings$/);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(pageErrors).toEqual([]);
});
