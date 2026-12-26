import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/App'
import { MenuDrawer } from '../../src/components/MenuDrawer'
import { Header } from '../../src/components/Header'
import { MurrabiAccountability } from '../../src/components/MurrabiAccountability'
import { PrivacyFooter } from '../../src/components/PrivacyFooter'
import { state, task } from '../fixtures'

vi.mock('canvas-confetti', () => ({ default: vi.fn() }))
afterEach(() => {
  document.documentElement.classList.remove('dark', 'standalone')
  vi.unstubAllGlobals()
})

describe('settings and application shell', () => {
  it('opens settings, changes theme and navigates to customization', async () => {
    render(<App />)
    await userEvent.click(screen.getAllByLabelText('Open settings and navigation menu')[0])
    expect(screen.getByRole('dialog', { name: 'Navigation & Settings Menu' })).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Set dark mode'))
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('maamulat_theme')).toBe('dark')
    await userEvent.click(screen.getByText('Customize Maamulat'))
    expect(window.location.pathname).toBe('/customize')
  })
  it('opens goal editor from the header', async () => {
    const props = { todayDate: '2026-06-02', goalDay: 3, goalMaxDays: 40, isDark: false,
      onUpdateGoalDay: vi.fn(), onUpdateGoalMaxDays: vi.fn(), onToggleTheme: vi.fn() }
    render(<Header {...props} />)
    await userEvent.click(screen.getByTitle('Set custom goal'))
    expect(screen.getByRole('dialog', { name: 'Customize Goal' })).toBeInTheDocument()
  })
  it('closes the settings drawer and hides it from accessibility tree when closed', async () => {
    const close = vi.fn(), navigate = vi.fn()
    const { rerender } = render(<MenuDrawer isOpen onClose={close} onNavigateToCustomize={navigate} isDark={false}
      onToggleTheme={vi.fn()} goalDay={1} goalMaxDays={40} onOpenEditGoal={vi.fn()} />)
    await userEvent.click(screen.getByText('Customize Maamulat'))
    expect(close).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledOnce()
    rerender(<MenuDrawer isOpen={false} onClose={close} onNavigateToCustomize={navigate} isDark={false}
      onToggleTheme={vi.fn()} goalDay={1} goalMaxDays={40} onOpenEditGoal={vi.fn()} />)
    expect(screen.queryByRole('dialog', { name: 'Navigation & Settings Menu' })).not.toBeInTheDocument()
  })
  it('renders privacy information', () => {
    const { container } = render(<PrivacyFooter />)
    expect(container.textContent?.length).toBeGreaterThan(0)
  })
  it('shows the install prompt once for a new browser user and stays dismissed afterwards', async () => {
    const { unmount } = render(<App />)
    const dialogName = 'App Installation & Offline Notifications Guide'
    expect(screen.getByRole('dialog', { name: dialogName })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument())
    expect(localStorage.getItem('maamulat_install_prompt_dismissed')).toBe('1')
    unmount()

    render(<App />)
    expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument()
  })
  it('skips the first-visit install prompt when already running in standalone PWA mode', () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(display-mode: standalone)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })))
    render(<App />)
    expect(
      screen.queryByRole('dialog', { name: 'App Installation & Offline Notifications Guide' })
    ).not.toBeInTheDocument()
  })
})

describe('mentor report', () => {
  it('copies a report with an optional note', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
    render(<MurrabiAccountability state={state()} onUpdateMurrabiContact={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /Copy Formatted Report/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    expect(writeText.mock.calls[0][0]).toContain('3/40')
    expect(screen.getByText('Copied to Clipboard!')).toBeInTheDocument()
  })
  it('opens the mentor explanation as an accessible dialog without raw markdown and closes on Escape', async () => {
    render(<MurrabiAccountability state={state()} onUpdateMurrabiContact={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Why a Murrabi?' }))
    const dialog = screen.getByRole('dialog', { name: 'Why Involve an Accountability Partner?' })
    expect(dialog).not.toHaveTextContent('*Istiqaamah*')
    expect(dialog).not.toHaveTextContent('*ghaflah*')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('notification banner, hijri controls and goal overflow', () => {
  it('shows pending and completed states for the missing-reports query action and cleans the URL', async () => {
    const today = new Date()
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    localStorage.setItem('maamulat_state_v2', JSON.stringify(state({
      todayDate: todayStr,
      tasks: [task({ completed: false, urduTitle: 'فجر باجماعت' })],
    })))
    window.history.replaceState({}, '', '/?action=missing-reports')
    const { unmount } = render(<App />)
    expect(screen.getByText('Missing Daily Reports')).toBeInTheDocument()
    expect(screen.getByText('1 Pending')).toBeInTheDocument()
    expect(window.location.search).toBe('')
    await userEvent.click(screen.getByRole('button', { name: /Complete Now/ }))
    expect(screen.queryByText('Missing Daily Reports')).not.toBeInTheDocument()
    unmount()

    localStorage.setItem('maamulat_state_v2', JSON.stringify(state({
      todayDate: todayStr,
      tasks: [task({ completed: true })],
    })))
    window.history.replaceState({}, '', '/?action=missing-reports')
    render(<App />)
    expect(screen.getByText(/All Reports Complete!/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByText(/All Reports Complete!/)).not.toBeInTheDocument()
  })
  it('adjusts Hijri moon offset and toggles goal streak sync in MenuDrawer', async () => {
    const onHijri = vi.fn(), onSync = vi.fn()
    render(
      <MenuDrawer
        isOpen
        onClose={vi.fn()}
        onNavigateToCustomize={vi.fn()}
        isDark={false}
        onToggleTheme={vi.fn()}
        goalDay={3}
        goalMaxDays={40}
        onOpenEditGoal={vi.fn()}
        state={state({ hijriAdjustment: 1, syncGoalWithStreak: false })}
        onUpdateHijriAdjustment={onHijri}
        onUpdateSyncGoalWithStreak={onSync}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: '+2' }))
    expect(onHijri).toHaveBeenCalledWith(2)
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(onHijri).toHaveBeenCalledWith(0)
    await userEvent.click(screen.getByRole('switch', { name: 'Sync spiritual goal with daily streak' }))
    expect(onSync).toHaveBeenCalledWith(true)
  })
  it('renders goal overflow cleanly and lets the user reset from the inline celebration banner', async () => {
    const onDay = vi.fn()
    localStorage.setItem('maamulat_goal_greeted_2026-06-02_45_40', '1')
    render(
      <Header
        todayDate="2026-06-02"
        goalDay={45}
        goalMaxDays={40}
        isDark={false}
        onUpdateGoalDay={onDay}
        onUpdateGoalMaxDays={vi.fn()}
        onToggleTheme={vi.fn()}
      />
    )
    expect(screen.getByText('45 / 40')).toBeInTheDocument()
    expect(screen.getByText(/40-Day Goal Reached/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(onDay).toHaveBeenCalledWith(1)
  })
})
