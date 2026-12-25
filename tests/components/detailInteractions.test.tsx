import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MaamulatTaskRow } from '../../src/components/MaamulatTaskRow'
import { SleepWakeCard } from '../../src/components/SleepWakeCard'
import { Header } from '../../src/components/Header'
import { MurrabiAccountability } from '../../src/components/MurrabiAccountability'
import { state, task } from '../fixtures'

vi.mock('canvas-confetti', () => ({ default: vi.fn() }))

describe('task detail actions', () => {
  it('opens the measure editor and updates without toggling the task', async () => {
    const update = vi.fn(), toggle = vi.fn()
    render(<MaamulatTaskRow task={task({ id: 'tilawat_paao', customMeasure: 'ایک پاؤ',
      linkUrl: 'https://example.com/guide', linkLabel: 'Guide' })}
      onToggle={toggle} onUpdateMeasure={update} showPop hasanatMultiplier={70} />)
    expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.getByTitle(/Ramadan 70/)).toBeInTheDocument()
    await userEvent.click(screen.getByTitle(/Change Tilawat measure/))
    const dialog = screen.getByRole('dialog', { name: 'Set Tilawat Measure' })
    await userEvent.click(within(dialog).getByRole('button', { name: /1 Juz/ }))
    expect(update).toHaveBeenCalledWith('tilawat_paao', '1 پارہ')
    expect(toggle).not.toHaveBeenCalled()
  })
  it('closes guidance without changing completion via button or Escape', async () => {
    const toggle = vi.fn()
    render(<MaamulatTaskRow task={task({ infoTooltip: 'Read carefully' })} onToggle={toggle} showPop={false} />)
    await userEvent.click(screen.getByLabelText('Guidance info'))
    await userEvent.click(screen.getByLabelText('Close tooltip'))
    expect(screen.queryByText('Read carefully')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Guidance info'))
    expect(screen.getByText('Read carefully')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByText('Read carefully')).not.toBeInTheDocument()
    expect(toggle).not.toHaveBeenCalled()
  })
})

describe('schedule controls', () => {
  it('selects time parts and closes the picker on Escape or period selection', async () => {
    const sleep = vi.fn()
    render(<SleepWakeCard sleepTime="11:30 PM" wakeTime="05:00 AM"
      onSleepTimeChange={sleep} onWakeTimeChange={vi.fn()} />)
    await userEvent.click(screen.getByLabelText('Sleep: time selector'))
    let dialog = screen.getByRole('dialog', { name: 'Sleep: time picker menu' })
    await userEvent.click(within(dialog).getByRole('button', { name: ':45' }))
    expect(sleep).toHaveBeenCalledWith('11:45 PM')
    await userEvent.click(within(dialog).getByRole('button', { name: 'AM' }))
    expect(sleep).toHaveBeenCalledWith('11:30 AM')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Sleep: time selector'))
    dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  it('selects a sleep preset', async () => {
    const sleep = vi.fn()
    render(<SleepWakeCard sleepTime="11:30 PM" wakeTime="05:00 AM"
      onSleepTimeChange={sleep} onWakeTimeChange={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: '09:00 PM' }))
    expect(sleep).toHaveBeenCalledWith('09:00 PM')
  })
  it('shows -- on selector buttons for unset missed-day times and uses fallback when picking', async () => {
    const wake = vi.fn()
    render(<SleepWakeCard sleepTime="--" wakeTime="--" defaultWakeTime="04:00 AM"
      onSleepTimeChange={vi.fn()} onWakeTimeChange={wake} />)
    expect(screen.getByLabelText('Sleep: time selector')).toHaveTextContent('--')
    expect(screen.getByLabelText('Wake: time selector')).toHaveTextContent('--')
    await userEvent.click(screen.getByLabelText('Wake: time selector'))
    const dialog = screen.getByRole('dialog', { name: 'Wake: time picker menu' })
    await userEvent.click(within(dialog).getByRole('button', { name: ':15' }))
    expect(wake).toHaveBeenCalledWith('04:15 AM')
  })
})

describe('goal and mentor controls', () => {
  it('offers a reset when the goal is reached', async () => {
    const day = vi.fn()
    render(<Header todayDate="2026-06-02" goalDay={40} goalMaxDays={40} isDark={false}
      onUpdateGoalDay={day} onUpdateGoalMaxDays={vi.fn()} onToggleTheme={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: 'Goal Reached Celebration' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset Goal to Day 1' }))
    expect(day).toHaveBeenCalledWith(1)
  })
  it('saves a mentor contact and previews a report with a note', async () => {
    const update = vi.fn()
    render(<MurrabiAccountability state={state()} onUpdateMurrabiContact={update} />)
    await userEvent.click(screen.getByRole('button', { name: /Set Contact Number/ }))
    await userEvent.type(screen.getByPlaceholderText('e.g. +92 300 1234567'), '+92123')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(update).toHaveBeenCalledWith('+92123')
    await userEvent.type(screen.getByPlaceholderText(/Need special du/), 'Please pray')
    await userEvent.click(screen.getByRole('button', { name: /Preview/ }))
    expect(screen.getByText(/Please pray/)).toBeInTheDocument()
  })
})

describe('encouragement rotation', () => {
  it('advances the quote after the fade delay', async () => {
    const { StreakAndHasanat } = await import('../../src/components/StreakAndHasanat')
    const { ENCOURAGEMENT_QUOTES } = await import('../../src/utils/defaultTasks')
    vi.useFakeTimers()
    render(<StreakAndHasanat currentStreak={2} highestStreak={3} totalHasanat={100} todayHasanat={10} />)
    expect(screen.getByText(ENCOURAGEMENT_QUOTES[0].quote, { exact: false })).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(12180))
    expect(screen.getByText(ENCOURAGEMENT_QUOTES[1].quote, { exact: false })).toBeInTheDocument()
  })
})
