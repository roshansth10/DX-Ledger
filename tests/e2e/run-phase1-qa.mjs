import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { chromium } from '@playwright/test';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD;
const ADMIN_PASSWORD = process.env.PLATFORM_ADMIN_SEED_PASSWORD;
const SHOT_DIR =
  'C:\\Users\\TSB\\.gemini\\antigravity\\brain\\735bb927-90ad-4ea9-a45d-bfb1342ac428\\screenshots';

if (!DEMO_PASSWORD || !ADMIN_PASSWORD) {
  throw new Error('DEMO_SEED_PASSWORD or PLATFORM_ADMIN_SEED_PASSWORD missing in .env.local');
}

fs.mkdirSync(SHOT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`QA ASSERTION FAILED: ${msg}`);
  }
}

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) {
        const json = await res.json();
        if (json.status === 'ok' && json.database === 'connected') {
          console.log('[qa] Server healthy & PostgreSQL connected.');
          return;
        }
      }
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('Server did not become healthy within 60s');
}

async function checkNoOverflow(page, label) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(
    scrollWidth <= clientWidth + 1,
    `Horizontal overflow on ${label}: scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`,
  );
  console.log(`[qa] Overflow OK (${label}): ${scrollWidth}/${clientWidth}`);
}

async function login(page, email, password) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#email', email);
  await page.fill('#password', password);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/login')),
    page.click('button[type="submit"]'),
  ]);
}

async function main() {
  await waitForHealth();

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    // 1. Desktop flow: Login + Everest Banquets Owner + Workspace Switch + Settings
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultNavigationTimeout(60000);
    page.setDefaultTimeout(30000);
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected 401/403/404 network error logs & Chrome autofill caret-color hydration diff
        if (!/status of (401|403|404)/.test(text) && !/caret-color/.test(text)) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Unauthenticated / redirects to /login
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    assert(page.url().includes('/login'), `Expected redirect to /login, got ${page.url()}`);
    await checkNoOverflow(page, 'login-desktop');
    await page.screenshot({ path: path.join(SHOT_DIR, '01-login-desktop.png'), fullPage: true });
    console.log('[qa] Unauthenticated redirect & login screenshot OK.');

    // Invalid credentials show error banner
    await login(page, 'owner@everestbanquets.demo', 'DefinitelyWrongPassword!');
    await page.waitForSelector('text=Invalid email or password', { timeout: 5000 });
    console.log('[qa] Invalid credentials error banner OK.');

    // Valid Everest Banquets Owner login
    await page.fill('#email', 'owner@everestbanquets.demo');
    await page.fill('#password', DEMO_PASSWORD);
    await Promise.all([
      page.waitForURL((url) => url.pathname === '/'),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800); // let Recharts render bars cleanly

    const bodyText = await page.textContent('body');
    assert(bodyText.includes('Everest Banquets'), 'Everest Banquets name missing on dashboard');
    assert(bodyText.includes('DEMO-2083/84-000001'), 'Seeded invoice missing on dashboard');
    assert(bodyText.includes('Venue Operations'), 'Venue Operations missing for Everest Banquets');
    assert(bodyText.includes('Venue Management'), 'Venue Management nav missing for Everest Banquets');
    await checkNoOverflow(page, 'everest-dashboard-desktop');
    await page.screenshot({
      path: path.join(SHOT_DIR, '02-everest-dashboard-desktop.png'),
      fullPage: true,
    });
    console.log('[qa] Everest Banquets Owner dashboard (light) OK.');

    // Date filter toggle hits /api/dashboard
    const [todayRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/dashboard?range=today')),
      page.getByRole('button', { name: 'Today', exact: true }).click(),
    ]);
    assert(todayRes.ok(), 'Dashboard Today range request failed');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/dashboard?range=fy')),
      page.getByRole('button', { name: 'Fiscal Year', exact: true }).click(),
    ]);
    console.log('[qa] Dashboard date filter toggle OK.');

    // Dark mode toggle & screenshot
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await page.waitForTimeout(300);
    const hasDarkClass = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    assert(hasDarkClass, 'Dark mode class not toggled');
    await page.screenshot({
      path: path.join(SHOT_DIR, '03-everest-dashboard-dark-desktop.png'),
      fullPage: true,
    });
    // Switch back to light
    await page.getByRole('button', { name: 'Toggle color theme' }).click();
    await page.waitForTimeout(200);
    console.log('[qa] Dark mode toggle OK.');

    // Tablet & Mobile responsive screenshots for Everest Dashboard
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(400);
    await checkNoOverflow(page, 'everest-dashboard-tablet');
    await page.screenshot({
      path: path.join(SHOT_DIR, '07-everest-dashboard-tablet.png'),
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await checkNoOverflow(page, 'everest-dashboard-mobile');
    await page.screenshot({
      path: path.join(SHOT_DIR, '08-everest-dashboard-mobile.png'),
      fullPage: true,
    });

    // Restore desktop viewport
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    // /settings/business: persist INTERNATIONAL then restore SOUTH_ASIA
    await page.goto(`${BASE_URL}/settings/business`, { waitUntil: 'networkidle' });
    await checkNoOverflow(page, 'business-settings-desktop');
    await page.screenshot({
      path: path.join(SHOT_DIR, '05-business-settings-desktop.png'),
      fullPage: true,
    });
    await page.selectOption('#numberFormat', 'INTERNATIONAL');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/settings/business') && r.request().method() === 'PATCH'),
      page.getByRole('button', { name: 'Save changes' }).click(),
    ]);
    await page.waitForSelector('text=Business settings saved');
    await page.reload({ waitUntil: 'networkidle' });
    const persistedFormat = await page.inputValue('#numberFormat');
    assert(persistedFormat === 'INTERNATIONAL', `Expected INTERNATIONAL persisted, got ${persistedFormat}`);
    // Restore SOUTH_ASIA
    await page.selectOption('#numberFormat', 'SOUTH_ASIA');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/settings/business') && r.request().method() === 'PATCH'),
      page.getByRole('button', { name: 'Save changes' }).click(),
    ]);
    await page.waitForSelector('text=Business settings saved');
    console.log('[qa] Business Settings persistence OK.');

    // /settings/audit-logs contains our BUSINESS_SETTINGS_UPDATED event
    await page.goto(`${BASE_URL}/settings/audit-logs`, { waitUntil: 'networkidle' });
    const auditText = await page.textContent('body');
    assert(auditText.includes('BUSINESS_SETTINGS_UPDATED'), 'Audit log missing BUSINESS_SETTINGS_UPDATED');
    console.log('[qa] Audit logs page OK.');

    // /settings/users lists all 4 Everest Banquets members
    await page.goto(`${BASE_URL}/settings/users`, { waitUntil: 'networkidle' });
    const usersText = await page.textContent('body');
    assert(usersText.includes('owner@everestbanquets.demo'), 'Everest owner missing in users list');
    assert(usersText.includes('manager@everestbanquets.demo'), 'Everest manager missing');
    assert(usersText.includes('cashier@everestbanquets.demo'), 'Everest cashier missing');
    assert(usersText.includes('kitchen@everestbanquets.demo'), 'Everest kitchen staff missing');
    console.log('[qa] Users & Permissions page OK.');

    // /settings/security displays MFA setup controls
    await page.goto(`${BASE_URL}/settings/security`, { waitUntil: 'networkidle' });
    const secText = await page.textContent('body');
    assert(secText.includes('Authenticator App (TOTP)'), 'MFA section missing');
    console.log('[qa] Security & MFA page OK.');

    // /customers shows Everest customers only
    await page.goto(`${BASE_URL}/customers`, { waitUntil: 'networkidle' });
    const ebCustText = await page.textContent('body');
    assert(ebCustText.includes('Anisha & Suman Shrestha'), 'Everest customer missing');
    assert(!ebCustText.includes('Kathmandu Hydro Energy Ltd.'), 'Cross-tenant leak detected on /customers!');
    console.log('[qa] Tenant-isolated /customers OK.');

    // Switch Workspace -> Himalaya Advisory Services (venue_banquet disabled)
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Everest Banquets/ }).click();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/workspace/switch-tenant')),
      page.getByRole('button', { name: /Himalaya Advisory Services/ }).click(),
    ]);
    await page.waitForTimeout(800);
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    const himalayaText = await page.textContent('body');
    assert(himalayaText.includes('Himalaya Advisory Services'), 'Workspace did not switch to Himalaya');
    assert(himalayaText.includes('Kathmandu Hydro Energy Ltd.'), 'Himalaya invoice missing');
    assert(!himalayaText.includes('Anisha & Suman Shrestha'), 'Everest data leaked into Himalaya dashboard!');
    assert(!himalayaText.includes('Venue Operations'), 'Venue Operations MUST be hidden for Himalaya!');
    assert(!himalayaText.includes('Venue Management'), 'Venue Management nav MUST be hidden for Himalaya!');
    await checkNoOverflow(page, 'himalaya-dashboard-desktop');
    await page.screenshot({
      path: path.join(SHOT_DIR, '04-himalaya-dashboard-desktop.png'),
      fullPage: true,
    });

    // Disabled module direct URL -> 404; API -> 403
    const venuePageRes = await page.goto(`${BASE_URL}/venue/calendar`, { waitUntil: 'networkidle' });
    assert(venuePageRes.status() === 404, `Expected 404 for /venue/calendar, got ${venuePageRes.status()}`);
    const venueApiRes = await page.request.get(`${BASE_URL}/api/venue/overview`);
    assert(venueApiRes.status() === 403, `Expected 403 for /api/venue/overview, got ${venueApiRes.status()}`);
    console.log('[qa] Himalaya workspace & disabled module gating (404/403) OK.');

    await ctx.close();

    // 2. Kitchen / Event Staff RBAC Isolation
    const kitchenCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const kPage = await kitchenCtx.newPage();
    await login(kPage, 'kitchen@everestbanquets.demo', DEMO_PASSWORD);
    await kPage.waitForURL((url) => url.pathname === '/');
    await kPage.waitForLoadState('networkidle');
    const kText = await kPage.textContent('body');
    assert(kText.includes('Venue Operations'), 'Kitchen staff should see Venue Operations');
    assert(!kText.includes('Invoiced Sales'), 'Kitchen staff MUST NOT see Invoiced Sales');
    assert(!kText.includes('Collected Payments'), 'Kitchen staff MUST NOT see Collected Payments');
    assert(!kText.includes('Recorded Expenses'), 'Kitchen staff MUST NOT see Recorded Expenses');
    const kSettingsRes = await kPage.request.get(`${BASE_URL}/api/settings/business`);
    assert(kSettingsRes.status() === 403, `Expected 403 for kitchen settings API, got ${kSettingsRes.status()}`);
    console.log('[qa] Kitchen staff RBAC & financial redaction OK.');
    await kitchenCtx.close();

    // 3. Platform Administrator Console
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const aPage = await adminCtx.newPage();
    await login(aPage, 'admin@dxcreativestudio.com', ADMIN_PASSWORD);
    await aPage.waitForURL((url) => url.pathname === '/platform-admin');
    await aPage.waitForLoadState('networkidle');
    const aText = await aPage.textContent('body');
    assert(aText.includes('Everest Banquets'), 'Platform admin missing Everest Banquets');
    assert(aText.includes('Himalaya Advisory Services'), 'Platform admin missing Himalaya Advisory Services');
    assert(aText.includes('Strict financial isolation enforced'), 'Isolation notice missing');
    await checkNoOverflow(aPage, 'platform-admin-desktop');
    await aPage.screenshot({
      path: path.join(SHOT_DIR, '06-platform-admin-desktop.png'),
      fullPage: true,
    });
    const adminDashRes = await aPage.request.get(`${BASE_URL}/api/dashboard`);
    assert(adminDashRes.status() === 403, `Expected 403 for platform admin /api/dashboard, got ${adminDashRes.status()}`);
    console.log('[qa] Platform Admin console & zero financial access OK.');
    await adminCtx.close();

    assert(consoleErrors.length === 0, `Unexpected console errors: ${consoleErrors.join(' | ')}`);
    assert(pageErrors.length === 0, `Unexpected page errors: ${pageErrors.join(' | ')}`);
    console.log('[qa] ALL PHASE 1 LIVE BROWSER QA CHECKS PASSED!');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[qa] FAILED:', err);
  process.exit(1);
});
