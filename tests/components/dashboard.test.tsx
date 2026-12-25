import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MaamulatTaskRow } from '../../src/components/MaamulatTaskRow'
import { MaamulatCategoryCard } from '../../src/components/MaamulatCategoryCard'
import { DailyProgressBar } from '../../src/components/DailyProgressBar'
import { TakbeerOolaStepper } from '../../src/components/TakbeerOolaStepper'
import { DailyHistoryTimeline } from '../../src/components/DailyHistoryTimeline'
import { StreakAndHasanat } from '../../src/components/StreakAndHasanat'
import { SleepWakeCard } from '../../src/components/SleepWakeCard'
import { ScrollToTop } from '../../src/components/ScrollToTop'
import { Tooltip } from '../../src/components/Tooltip'
import { category, record, task } from '../fixtures'

describe('daily task controls', () => {
  it('toggles a task with click and keyboard and exposes checked state', async () => {
    const toggle = vi.fn()
    const { rerender } = render(<MaamulatTaskRow task={task()} onToggle={toggle} showPop={false} />)
    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(checkbox)
    fireEvent.keyDown(checkbox, { key: 'Enter' })
    fireEvent.keyDown(checkbox, { key: ' ' })
    fireEvent.keyDown(checkbox, { key: 'Escape' })
    expect(toggle).toHaveBeenCalledTimes(3)
    expect(toggle).toHaveBeenCalledWith('task-1')
    rerender(<MaamulatTaskRow task={task({ completed: true })} onToggle={toggle} showPop />)
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true')
  })
  it('opens guidance without toggling the task', async () => {
    const toggle = vi.fn()
    render(<MaamulatTaskRow task={task({ infoTooltip: 'Guidance text' })} onToggle={toggle} showPop={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Guidance info' }))
    expect(screen.getByText('Guidance text')).toBeInTheDocument()
    expect(toggle).not.toHaveBeenCalled()
  })
  it('renders only visible tasks in a category', () => {
    const props = { category: 'salah', categoryConfig: category(), onToggleTask: vi.fn(),
      recentHasanatPopId: null }
    const { rerender, container } = render(<MaamulatCategoryCard {...props} tasks={[task({ hidden: true })]} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<MaamulatCategoryCard {...props} tasks={[task(), task({ id: 'hidden', hidden: true })]} />)
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })
  it('bounds the stepper controls and emits deltas', async () => {
    const change = vi.fn()
    const { rerender } = render(<TakbeerOolaStepper value={0} onChange={change} />)
    expect(screen.getByLabelText('Decrease Takbeer-e-Oola count')).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Increase Takbeer-e-Oola count'))
    expect(change).toHaveBeenCalledWith(1)
    rerender(<TakbeerOolaStepper value={5} onChange={change} />)
    expect(screen.getByLabelText('Increase Takbeer-e-Oola count')).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Decrease Takbeer-e-Oola count'))
    expect(change).toHaveBeenLastCalledWith(-1)
  })
  it('shows progress and historical labels', () => {
    render(<DailyProgressBar completedCount={3} totalCount={5} percentage={60} todayHasanat={1200}
      isViewingPastDay dateLabel="Monday" isRamadan hasanatMultiplier={70} />)
    expect(screen.getByText("Monday's Progress")).toBeInTheDocument()
    expect(screen.getByText(/60%/)).toBeInTheDocument()
  })
  it('blocks unsafe javascript: linkUrl values while rendering valid https links', () => {
    const { rerender } = render(
      <MaamulatTaskRow task={task({ linkUrl: 'javascript:alert(1)', linkLabel: 'Evil' })} onToggle={vi.fn()} showPop={false} />
    )
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    rerender(
      <MaamulatTaskRow task={task({ linkUrl: 'https://example.com/dua.pdf', linkLabel: 'PDF' })} onToggle={vi.fn()} showPop={false} />
    )
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute('href', 'https://example.com/dua.pdf')
  })
})

describe('dashboard widgets', () => {
  it('selects a historical date from the timeline', async () => {
    const select = vi.fn()
    render(<DailyHistoryTimeline history={[record()]} todayDate="2026-03-02" completedTodayCount={1}
      selectedDate="2026-03-02" onSelectDate={select} />)
    const day = screen.getByTitle(/2026-03-01/)
    await userEvent.click(day)
    expect(select).toHaveBeenCalledWith('2026-03-01')
  })
  it('renders streak totals', async () => {
    render(<StreakAndHasanat currentStreak={3} highestStreak={7} totalHasanat={1000}
      todayHasanat={100} isTodayQualified />)
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('7 days')).toBeInTheDocument()
  })
  it('changes sleep and wake times with step controls', async () => {
    const sleep = vi.fn(), wake = vi.fn()
    render(<SleepWakeCard sleepTime="11:30 PM" wakeTime="05:00 AM"
      onSleepTimeChange={sleep} onWakeTimeChange={wake} />)
    await userEvent.click(screen.getByLabelText('Increase Sleep: time by 15 minutes'))
    await userEvent.click(screen.getByLabelText('Decrease Wake: time by 15 minutes'))
    expect(sleep).toHaveBeenCalledWith('11:45 PM')
    expect(wake).toHaveBeenCalledWith('04:45 AM')
  })
  it('shows scroll control after threshold and scrolls smoothly', async () => {
    render(<ScrollToTop threshold={100} />)
    const button = screen.getByLabelText('Scroll back to top')
    expect(button).toHaveClass('pointer-events-none')
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(101)
    fireEvent.scroll(window)
    expect(button).toHaveClass('pointer-events-auto')
    await userEvent.click(button)
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
  })
  it('renders tooltip content and invokes close', async () => {
    const close = vi.fn()
    render(<Tooltip isOpen onClose={close} showCloseButton><span>Explanation</span></Tooltip>)
    expect(screen.getByText('Explanation')).toBeInTheDocument()
    const button = screen.getByRole('button')
    await userEvent.click(button)
    expect(close).toHaveBeenCalled()
  })
})
