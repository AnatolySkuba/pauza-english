import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const usb = vi.hoisted(() => ({
  evaluate: vi.fn(), close: vi.fn(), read: vi.fn(), write: vi.fn(), rename: vi.fn(), remove: vi.fn(),
}))
vi.mock('../tools/device/cdp.mjs', () => ({
  ROOT: '/mock', APP_URL: 'about:blank', appSession: async () => usb, closeTab: vi.fn(),
}))
vi.mock('node:fs', () => ({
  readFileSync: usb.read, writeFileSync: usb.write, existsSync: () => true, mkdirSync: vi.fn(),
  renameSync: usb.rename, rmSync: usb.remove,
}))

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(process.stdout, 'write').mockReturnValue(true)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.resetModules()
})

it.each([true, false])('uploads bounded batches and only activates verified packs (complete = %s)', async (complete) => {
  const pack = { id: 'demo', phrases: [{ id: 'demo.p01', en: 'Good day', uk: 'Добрий день' }] }
  usb.read.mockReturnValueOnce(JSON.stringify(pack)).mockReturnValue(Buffer.alloc(600000))
  const calls: string[] = []
  usb.evaluate.mockImplementation(async (expression: string) => {
    const method = expression.split('(')[0].split('.')[2]
    calls.push(method)
    if (method === 'putAudio') {
      expect(Buffer.byteLength(expression)).toBeLessThanOrEqual(1_500_000)
      return { ok: true, added: 1 }
    }
    if (method === 'missingAudio') return complete ? [] : ['missing']
    if (method === 'importPack') return { ok: true, id: 'demo' }
    return {}
  })
  if (complete) await import('../tools/device/push.mjs')
  else await expect(import('../tools/device/push.mjs')).rejects.toThrow(/missing/)
  expect(calls).toEqual(['putAudio', 'putAudio', 'putAudio', 'missingAudio', ...(complete ? ['importPack', 'summary'] : [])])
  expect(usb.close).toHaveBeenCalledOnce()
})

it('writes uniquely named snapshots and atomically replaces latest, even with a large event list', async () => {
  usb.evaluate.mockResolvedValue({ app: 'pauza', events: Array(150000).fill({ t: 42 }), srs: [] })
  for (let i = 0; i < 2; i++) {
    await import('../tools/device/pull.mjs')
    vi.resetModules()
  }
  expect(usb.write.mock.calls[0][0]).not.toBe(usb.write.mock.calls[2][0])
  expect(usb.write.mock.calls[0][0]).toMatch(/progress-\d{4}(-\d{2}){5}/)
  expect(usb.rename).toHaveBeenCalledWith(usb.write.mock.calls[1][0], '/mock/data/latest.json')
  expect(usb.write.mock.calls.every(([file]) => !file.endsWith('latest.json'))).toBe(true)
})
