import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/App'
import { MenuDrawer } from '../../src/components/MenuDrawer'
import { Header } from '../../src/components/Header'
import { MurrabiAccountability } from '../../src/components/MurrabiAccountability'
import { PrivacyFooter } from '../../src/components/PrivacyFooter'
import { state } from '../fixtures'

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
  it('closes the settings drawer and delegates navigation', async () => {
    const close = vi.fn(), navigate = vi.fn()
    render(<MenuDrawer isOpen onClose={close} onNavigateToCustomize={navigate} isDark={false}
      onToggleTheme={vi.fn()} goalDay={1} goalMaxDays={40} onOpenEditGoal={vi.fn()} />)
    await userEvent.click(screen.getByText('Customize Maamulat'))
    expect(close).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledOnce()
  })
  it('renders privacy information', () => {
    const { container } = render(<PrivacyFooter />)
    expect(container.textContent?.length).toBeGreaterThan(0)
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
  it('opens and closes the mentor explanation', async () => {
    render(<MurrabiAccountability state={state()} onUpdateMurrabiContact={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Why a Murrabi?' }))
    await userEvent.click(screen.getByLabelText('Close modal'))
    expect(screen.getByRole('button', { name: 'Why a Murrabi?' })).toBeInTheDocument()
  })
})
