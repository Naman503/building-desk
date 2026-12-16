import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

const PASSWORD = 'BuildingDesk!2026';

/** The tenant side, as the mobile app calls it. */
async function tenantSession(request: APIRequestContext) {
  const res = await request.post('/v1/auth/login', {
    data: { email: 'ben.tenant@example.com', password: PASSWORD, client: 'mobile' },
  });
  expect(res.ok()).toBe(true);
  const { accessToken } = await res.json();
  return { authorization: `Bearer ${accessToken}` };
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Staff land on their dashboard; the steps below work from the request list.
  await expect(
    page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Requests', exact: true }).click();
  await expect(page).toHaveURL(/\/requests$/);
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test('a tenant raises a request, the manager assigns it, the technician fixes it, the tenant sees it', async ({
  page,
  request,
}) => {
  const title = `Bathroom fan rattles ${Date.now()}`;
  const headers = await tenantSession(request);

  // 1. Tenant raises a request (with a retry using the same Idempotency-Key).
  const key = crypto.randomUUID();
  const body = {
    title,
    description: 'The extractor fan in the bathroom rattles loudly when it runs.',
    category: 'electrical',
    urgency: 'medium',
  };
  const created = await request.post('/v1/requests', {
    headers: { ...headers, 'idempotency-key': key },
    data: body,
  });
  expect(created.status()).toBe(201);
  const retried = await request.post('/v1/requests', {
    headers: { ...headers, 'idempotency-key': key },
    data: body,
  });
  expect(retried.status()).toBe(200);
  const { id, ref } = await created.json();

  // 2. Manager finds it and assigns Priya.
  await signIn(page, 'maya.manager@example.com');
  await page.getByRole('searchbox', { name: 'Search requests' }).fill(ref);
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  // The label also shows her current workload, which other runs change; pick her by name.
  const technician = page.getByRole('combobox', { name: 'Technician' });
  const priya = await technician.locator('option', { hasText: 'Priya Nair' }).getAttribute('value');
  await technician.selectOption(priya ?? '');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('assigned it to Priya Nair')).toBeVisible();
  await signOut(page);

  // 3. Priya starts and resolves it with a note.
  await signIn(page, 'priya.tech@example.com');
  await page.getByRole('link', { name: title }).click();
  await page.getByRole('button', { name: 'Start work' }).click();
  await expect(page.getByText('moved it to In progress')).toBeVisible();
  await page.getByPlaceholder('Optional note').fill('Tightened the fan housing.');
  await page.getByRole('button', { name: 'Mark resolved' }).click();
  await expect(page.getByText('“Tightened the fan housing.”')).toBeVisible();
  await signOut(page);

  // 4. The tenant sees the change and the whole timeline.
  const seen = await request.get(`/v1/requests/${id}`, { headers });
  const detail = await seen.json();
  expect(detail.status).toBe('resolved');
  expect(detail.assignee.name).toBe('Priya Nair');
  expect(detail.allowedTransitions).toEqual(['in_progress', 'closed']);
});

test('tenants cannot use the staff portal', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('ana.tenant@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Tenants use the Building Desk mobile app');
  await expect(page).toHaveURL(/\/login$/);
});

test('a technician cannot open the tenants page', async ({ page }) => {
  await signIn(page, 'tom.tech@example.com');
  await expect(page.getByRole('link', { name: 'Tenants' })).toHaveCount(0);
  await page.goto('/tenants');
  await expect(page).toHaveURL(/\/$/);
});

test('a wrong password shows a clear error', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('maya.manager@example.com');
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect');
});
