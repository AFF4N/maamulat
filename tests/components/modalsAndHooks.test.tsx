import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { GoalEditorModal } from '../../src/components/GoalEditorModal'
import { TilawatMeasureModal } from '../../src/components/TilawatMeasureModal'
import { DatePickerModal } from '../../src/components/DatePickerModal'
import { ResetConfirmModal, SaveActionButton, SaveSuccessToast } from '../../src/components/TaskCustomizerScreen'
import { PwaInstallGuideModal } from '../../src/components/PwaInstallGuideModal'
import { useBodyScrollLock, useModalTransition } from '../../src/hooks/useModalTransition'
import { parseCurrentRoute, useRouter } from '../../src/routes/useRouter'

describe('edit dialogs', () => {
  it('saves goal presets and current day', async () => {
    const save = vi.fn(), close = vi.fn()
    render(<GoalEditorModal isOpen goalDay={4} goalMaxDays={40} onSave={save} onClose={close} />)
    await userEvent.click(screen.getByRole('button', { name: '21d' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reset to Day 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Goal' }))
    expect(save).toHaveBeenCalledWith(21, 1)
    expect(close).toHaveBeenCalled()
  })
  it('selects a Tilawat preset or custom measure', async () => {
    const select = vi.fn(), close = vi.fn()
    render(<TilawatMeasureModal isOpen currentMeasure="ایک پاؤ" onClose={close} onSelectMeasure={select} />)
    await userEvent.click(screen.getByRole('button', { name: /2 Juz/ }))
    expect(select).toHaveBeenCalledWith('2 پارے')
    const input = screen.getByPlaceholderText(/مثلاً/)
    await userEvent.clear(input)
    await userEvent.type(input, '5 pages')
    await userEvent.click(screen.getByRole('button', { name: 'محفوظ کریں' }))
    expect(select).toHaveBeenLastCalledWith('5 pages')
    expect(close).toHaveBeenCalledTimes(2)
  })
  it('navigates calendar months and permits only recorded dates', async () => {
    const select = vi.fn(), close = vi.fn()
    render(<DatePickerModal isOpen selectedDate="2026-03-02" availableDates={['2026-03-02', '2026-02-28']}
      onSelectDate={select} onClose={close} dateStatusMap={{ '2026-02-28': 'passed' }} />)
    expect(screen.getByTitle('2026-03-01 (No record available)')).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Previous month'))
    await userEvent.click(screen.getByTitle('2026-02-28 (Click to view)'))
    expect(select).toHaveBeenCalledWith('2026-02-28')
    expect(close).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByLabelText('Next month'))
    expect(screen.getByText('March 2026')).toBeInTheDocument()
  })
  it('confirms resets and disables saved actions', async () => {
    const confirm = vi.fn(), cancel = vi.fn(), save = vi.fn()
    const { rerender } = render(<ResetConfirmModal isOpen onCancel={cancel} onConfirm={confirm} />)
    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }))
    expect(cancel).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByRole('button', { name: /Reset/i }))
    expect(confirm).toHaveBeenCalledOnce()
    rerender(<SaveActionButton onSave={save} isSaved />)
    expect(screen.getByRole('button')).toBeDisabled()
    rerender(<SaveActionButton onSave={save} isSaved={false} />)
    await userEvent.click(screen.getByRole('button'))
    expect(save).toHaveBeenCalledOnce()
    rerender(<SaveSuccessToast message="Saved locally" />)
    expect(screen.getByText('Saved locally')).toBeInTheDocument()
  })
  it('switches PWA guide platforms', async () => {
    const close = vi.fn()
    render(<PwaInstallGuideModal isOpen onClose={close} isPushSupported={false} />)
    await userEvent.click(screen.getByRole('button', { name: /iPhone/ }))
    expect(screen.getByText(/Open this page in/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Android/ }))
    await userEvent.click(screen.getByLabelText('Close modal'))
    expect(close).toHaveBeenCalledOnce()
  })
})

describe('modal lifecycle', () => {
  it('keeps the modal mounted and scroll locked through the exit transition', () => {
    vi.useFakeTimers()
    const { result, rerender, unmount } = renderHook(({ open }) => useModalTransition(open, 200),
      { initialProps: { open: true } })
    expect(document.body.style.overflow).toBe('hidden')
    rerender({ open: false })
    expect(result.current).toEqual({ shouldRender: true, isClosing: true })
    act(() => vi.advanceTimersByTime(200))
    expect(result.current).toEqual({ shouldRender: false, isClosing: false })
    expect(document.body.style.overflow).toBe('')
    unmount()
  })
  it('retains the lock until all nested consumers release it', () => {
    const outer = renderHook(() => useBodyScrollLock(true))
    const inner = renderHook(() => useBodyScrollLock(true))
    inner.unmount()
    expect(document.body.style.overflow).toBe('hidden')
    outer.unmount()
    expect(document.body.style.overflow).toBe('')
  })
  it('cancels a pending close when reopened', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(({ open }) => useModalTransition(open), { initialProps: { open: true } })
    rerender({ open: false })
    rerender({ open: true })
    act(() => vi.advanceTimersByTime(500))
    expect(result.current).toEqual({ shouldRender: true, isClosing: false })
  })
})

describe('routing', () => {
  it.each([['/admin', '/admin'], ['/customize', '/customize'], ['/?admin=1', '/admin'],
    ['/#customize', '/customize'], ['/unknown', '/']])('parses %s', (path, route) => {
    window.history.replaceState({}, '', path)
    expect(parseCurrentRoute()).toBe(route)
  })
  it('navigates and responds to browser history events', () => {
    const { result, unmount } = renderHook(() => useRouter())
    act(() => result.current.navigateTo('/customize'))
    expect(result.current.currentRoute).toBe('/customize')
    window.history.replaceState({}, '', '/admin')
    fireEvent.popState(window)
    expect(result.current.currentRoute).toBe('/admin')
    unmount()
  })
})
