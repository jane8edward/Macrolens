import { describe, expect, it } from 'vitest'
import { handleNativeBack, registerBackHandler } from './backNav'

describe('backNav', () => {
  it('首页无子页面时返回 false（交由系统退出）', () => {
    expect(handleNativeBack()).toBe(false)
  })

  it('按后进先出顺序逐层返回上一页', () => {
    const calls: string[] = []
    const offSettings = registerBackHandler(() => calls.push('settings'))
    const offModal = registerBackHandler(() => calls.push('modal'))

    expect(handleNativeBack()).toBe(true)
    expect(calls).toEqual(['modal'])
    offModal()

    expect(handleNativeBack()).toBe(true)
    expect(calls).toEqual(['modal', 'settings'])
    offSettings()

    expect(handleNativeBack()).toBe(false)
  })
})
