import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { session } from '../tools/device/cdp.mjs'

class Socket {
  static current: Socket
  onopen?: () => void
  onmessage?: (msg: { data: string }) => void
  onclose?: () => void
  constructor() {
    Socket.current = this
    Promise.resolve().then(() => this.onopen?.())
  }
  send = vi.fn()
  close = () => this.onclose?.()
  reply(id: number, value: unknown) {
    this.onmessage?.({ data: JSON.stringify({ id, result: { result: { value } } }) })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', Socket)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('clears the deadline on success and rejects all pending sends on disconnect', async () => {
  const s = await session('ws://test')
  const request = s.evaluate('true')
  Socket.current.reply(1, true)
  expect(await request).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
  const a = s.evaluate('1')
  const b = s.send('Runtime.enable')
  Socket.current.close()
  await expect(a).rejects.toThrow(/closed/)
  await expect(b).rejects.toThrow(/closed/)
  await expect(s.send('Runtime.enable')).rejects.toThrow(/closed/)
  expect(vi.getTimerCount()).toBe(0)
})

it('times out a single call, ignores a late response and clears timers on send failure', async () => {
  const s = await session('ws://test')
  const request = s.evaluate('true', { timeoutMs: 10 })
  vi.advanceTimersByTime(10)
  await expect(request).rejects.toThrow(/timeout/)
  Socket.current.reply(1, true)
  Socket.current.send.mockImplementationOnce(() => { throw new Error('offline') })
  await expect(s.send('Runtime.enable')).rejects.toThrow('offline')
  expect(vi.getTimerCount()).toBe(0)
  s.close()
})
