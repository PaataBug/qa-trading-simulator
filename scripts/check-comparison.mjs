import assert from 'node:assert/strict'
export async function compareRuns(
  browser,
  { open, button, title, capture, fits, ledger, report },
) {
  const p = await open(browser, 'hidden')
  const run = () => p.locator('.run code').getAttribute('title')
  const calls = []
  p.on('request', (r) => {
    if (r.method() === 'POST') calls.push(r.url().split('/').pop())
  })
  const submit = async (action, heading) => {
    await button(p, 'Submit order').click()
    await title(p, 'Confirmation missing')
    await button(p, action).click()
    await title(p, heading)
    await button(p, 'QA inspection').click()
    await p.locator('.proof.verified').waitFor()
  }
  try {
    const hidden = await run()
    await submit('Retry order', 'Order accepted')
    assert(await button(p, 'Compare runs').isDisabled())
    await capture(p, 'repeat')
    calls.length = 0
    await button(p, 'Repeat with corrected').press('Enter')
    await title(p, 'Ready to submit')
    assert.deepEqual(calls, ['finish', 'exercises'])
    const corrected = await run()
    assert.notEqual(corrected, hidden)
    assert.equal(ledger('corrected', corrected).orders.length, 0)
    await button(p, 'QA inspection').click()
    await button(p, 'Previous runs').click()
    await p.locator('.archived .proof.verified').waitFor()
    assert.equal(await p.locator('.matrix').count(), 0)
    await button(p, 'Back to desk').click()
    assert.deepEqual(calls, ['finish', 'exercises'])
    const previous = ledger('hidden', hidden)
    assert(previous.archived)
    await submit('Retry order', 'Order confirmed')
    const now = ledger('corrected', corrected)
    assert.equal(previous.orders[0].id, now.orders[0].id)
    calls.length = 0
    await button(p, 'Compare runs').press('Enter')
    await title(p, 'Same position. Different risk.')
    assert.equal(
      await p
        .locator('.comparison h1')
        .evaluate((h) => document.activeElement === h),
      true,
    )
    assert.match(await p.locator('.divergence').innerText(), /New order/)
    assert.match(
      await p.locator('.divergence').innerText(),
      /Original returned/,
    )
    assert.deepEqual(
      await p
        .locator('.matrix [role=row]')
        .last()
        .locator('[role=cell]')
        .allTextContents(),
      ['Hold release', 'Retry case passed'],
    )
    await fits(p)
    await capture(p, 'comparison')
    for (const width of [320, 390, 820]) {
      await p.setViewportSize({ width, height: 844 })
      await fits(p)
      if (width === 390) await capture(p, 'comparison-phone')
    }
    await p.setViewportSize({ width: 1366, height: 900 })
    await p.getByRole('button', { name: /Inspect archived run/ }).press('Enter')
    await p
      .locator('.archived .step')
      .filter({ hasText: 'Second order accepted' })
      .press('Enter')
    assert.match(await p.locator('.archived .detail').innerText(), /Open\s+100/)
    assert.deepEqual(calls, [])
    await p.reload()
    await title(p, 'Order found')
    await button(p, 'QA inspection').click()
    await button(p, 'View comparison').click()
    await title(p, 'Same position. Different risk.')
    assert.deepEqual(calls, [])
    await p.getByRole('button', { name: /Inspect current run/ }).click()
    await p.getByLabel('Repeat scenario').selectOption('defect')
    await button(p, 'Repeat with defect').click()
    await title(p, 'Ready to submit')
    const defect = await run()
    await button(p, 'Sell').click()
    await p.locator('#amount').fill('37')
    await submit('Check status', 'Order found')
    await button(p, 'Compare runs').click()
    await title(p, 'Different tests.')
    await p.getByRole('button', { name: /Inspect current run/ }).click()
    calls.length = 0
    await button(p, 'Repeat with corrected').dblclick()
    await title(p, 'Ready to submit')
    assert.deepEqual(calls, ['finish', 'exercises'])
    assert.equal(await p.locator('#amount').inputValue(), '37')
    assert.equal(await button(p, 'Sell').getAttribute('aria-pressed'), 'true')
    await p.reload()
    await title(p, 'Ready to submit')
    assert.equal(await p.locator('#amount').inputValue(), '37')
    await submit('Retry order', 'Order confirmed')
    calls.length = 0
    await button(p, 'Compare runs').click()
    await title(p, 'Different tests.')
    const picker = p.getByRole('combobox', { name: 'Previous run' })
    assert.equal(await picker.inputValue(), defect)
    await p.route(
      '**/runs/' + hidden + '/inspection',
      async (r) => {
        await new Promise((done) => setTimeout(done, 500))
        await r.continue().catch(() => {})
      },
      { times: 1 },
    )
    const delayed = p.waitForRequest('**/runs/' + hidden + '/inspection')
    await picker.selectOption(hidden)
    await delayed
    await picker.selectOption(corrected)
    await title(p, 'Different tests.')
    await p.waitForTimeout(650)
    assert(
      (await p.locator('.matrixHead').innerText()).includes(
        corrected.slice(0, 8),
      ),
    )
    await p.route('**/runs/' + hidden + '/inspection', (r) => r.abort(), {
      times: 1,
    })
    await picker.selectOption(hidden)
    await p.getByRole('alert').waitFor()
    assert.equal(await p.locator('.matrix').count(), 0)
    await button(p, 'Try again').click()
    await title(p, 'Different tests.')
    assert.deepEqual(calls, [])
    assert.deepEqual(ledger('hidden', hidden), previous)
    // Skip more recent mismatched tests when a prior matching run exists.
    await p.getByRole('button', { name: /Inspect current run/ }).click()
    await button(p, 'Repeat with hidden duplicate').click()
    await title(p, 'Ready to submit')
    await button(p, 'Buy').click()
    await p.locator('#amount').fill('100')
    await submit('Retry order', 'Order accepted')
    await button(p, 'Compare runs').click()
    await title(p, 'Same position. Different risk.')
    assert.equal(await picker.inputValue(), corrected)
    await picker.selectOption(hidden)
    await title(p, 'Same observed outcome.')
    assert.equal(await p.locator('.divergence').count(), 0)
    report.comparison = {
      hidden,
      corrected,
      defect,
      priorLedger: previous,
      currentLedger: now,
      matchingOrderId: now.orders[0].id,
    }
    console.log(
      'Archive, repeat, comparison, mismatched paths, reload, keyboard, phone and stale selections passed',
    )
  } finally {
    await p.close()
  }
}
