import {test, expect} from '@playwright/test';

const challenge = 'a'.repeat(64) + '.' + 'b'.repeat(64);
test.beforeEach(async ({context}) => {
  await context.route('**/*', r => /googletagmanager|google-analytics|analytics.google|doubleclick|connect.facebook|clarity.ms|hotjar/.test(r.request().url()) ? r.abort() : r.continue());
});
for (const width of [1440, 375]) {
  test(`password 2FA sends challenge and keeps the existing form at ${width}`, async ({page, context}, testInfo) => {
    await page.setViewportSize({width, height:900});
    await context.route('**/api/auth/login', r => r.fulfill({json:{status:'requires_2fa',data:{challenge_token:challenge,auth_method:'email'}}}));
    let submitted: any;
    await context.route('**/api/auth/2fa/verify', r => {
      submitted=r.request().postDataJSON();
      return r.fulfill({status:429,json:{status:'error',code:'invalid_2fa_code'}});
    });
    await page.goto('/en/login');
    await page.locator('input[type=email]').fill('qa@example.com');
    await page.locator('input[type=password]').fill('test-password');
    await page.locator('button[type=submit]').click();
    const input=page.getByPlaceholder('000000');
    await expect(input).toBeVisible();
    await input.fill('123456');
    await page.locator('button[type=submit]').click();
    await expect.poll(()=>submitted?.challenge_token).toBe(challenge);
    expect(submitted.user_id).toBeUndefined();
    await expect(page.locator('input[type=password]')).toHaveCount(0);
    await page.screenshot({path:testInfo.outputPath(`password-2fa-${width}.png`),fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
  test(`social handoff removes fragment and submits challenge at ${width}`, async ({page, context}, testInfo) => {
    await page.setViewportSize({width,height:900});
    let submitted:any;
    await context.route('**/api/auth/2fa/verify', r=>{submitted=r.request().postDataJSON();return r.fulfill({status:400,json:{status:'error',code:'invalid_2fa_code'}})});
    await page.goto(`/en/auth/2fa?auth_method=google#challenge_token=${challenge}`);
    await expect(page.locator('input')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
    await page.locator('input').fill('123456');
    await page.locator('button[type=submit]').click();
    await expect.poll(()=>submitted?.challenge_token).toBe(challenge);
    expect(submitted.user_id).toBeUndefined();
    await page.screenshot({path:testInfo.outputPath(`social-2fa-${width}.png`),fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
}
test('bare user_id cannot open a verification session',async({page})=>{
  await page.goto('/en/auth/2fa?user_id=1');
  await expect(page.locator('input[type=password]')).toBeVisible();
});
test('Apple exchanges PKCE once then sends the shared challenge',async({page,context})=>{
  await page.addInitScript(()=>sessionStorage.setItem('kimlik.apple.pkce',JSON.stringify({verifier:'v'.repeat(43),expires:Date.now()+60000})));
  let exchanges=0,submitted:any;
  await context.route('**/api/auth/apple/exchange',r=>{exchanges++;return r.fulfill({json:{status:'requires_2fa',data:{challenge_token:challenge}}})});
  await context.route('**/api/auth/2fa/verify',r=>{submitted=r.request().postDataJSON();return r.fulfill({status:400,json:{code:'invalid_2fa_code'}})});
  await page.goto('/en/auth/apple#code='+'c'.repeat(64));
  await expect(page.locator('#apple-otp')).toBeVisible();
  await page.locator('#apple-otp').fill('123456');
  await page.locator('button[type=submit], form button').click();
  await expect.poll(()=>submitted?.challenge_token).toBe(challenge);
  expect(exchanges).toBe(1);
});
