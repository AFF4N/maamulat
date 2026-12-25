import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskCustomizerScreen } from '../../src/components/TaskCustomizerScreen'
import { CustomizerTaskRow } from '../../src/components/customizer/CustomizerTaskRow'
import { NewCategoryCard } from '../../src/components/customizer/NewCategoryCard'
import { AdminDashboard } from '../../src/components/admin/AdminDashboard'
import { DatabaseModule } from '../../src/components/admin/modules/DatabaseModule'
import { SystemModule } from '../../src/components/admin/modules/SystemModule'
import { NotificationsModule } from '../../src/components/admin/modules/NotificationsModule'
import type { AdminState } from '../../src/components/admin/types'
import { category, task } from '../fixtures'

const adminData: AdminState = {
  env: { redisConfigured: true, vapidConfigured: true, cronSecretConfigured: true, customPinSet: true },
  subscriberCount: 2, subscribersSample: [], isUsingCustomReminders: true,
  reminders: [{
    id: 'r1', title: 'Reminder', body: 'Body', isDefault: true,
    scheduleEnabled: true, scheduleTimePkt: '21:00', scheduleDays: [0, 1, 2, 3, 4, 5, 6],
  }],
  lastCronLog: null, lastBroadcastLog: null,
}
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear() })

describe('customization', () => {
  it('hides a task and saves the edited copy without mutating inputs', async () => {
    const save = vi.fn()
    const initialTasks = [task()]
    render(<TaskCustomizerScreen initialCategories={[category()]} initialTasks={initialTasks}
      onSave={save} onResetToDefault={vi.fn()} onBackToHome={vi.fn()} />)
    await userEvent.click(screen.getByTitle('Hide Task from Sheet'))
    await userEvent.click(screen.getAllByRole('button', { name: /Save Changes/ })[0])
    expect(save).toHaveBeenCalledWith(expect.any(Array), [expect.objectContaining({ hidden: true })])
    expect(initialTasks[0].hidden).toBeUndefined()
  })
  it('updates countable task settings and report visibility', async () => {
    const update = vi.fn()
    render(<CustomizerTaskRow task={task()} isDetailsOpen={false} onToggleDetails={vi.fn()}
      onUpdate={update} onToggleVisibility={vi.fn()} onDelete={vi.fn()} />)
    await userEvent.click(screen.getByLabelText('Toggle repetition count'))
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ baseHasanat: expect.any(Number), targetCount: 100 }))
    await userEvent.click(screen.getByLabelText('Exclude task from report'))
    expect(update).toHaveBeenCalledWith({ excludeFromReport: true })
  })
  it('creates a section from a preset or custom text', async () => {
    const create = vi.fn()
    render(<NewCategoryCard onCreateCategory={create} />)
    await userEvent.click(screen.getByRole('button', { name: /Book Reading/ }))
    expect(create).toHaveBeenCalledWith('Book Reading & Study', expect.any(String), '📚')
    await userEvent.click(screen.getByRole('button', { name: /Create Section/ }))
    await userEvent.type(screen.getByPlaceholderText(/Section title in English/), 'Study')
    await userEvent.click(screen.getByRole('button', { name: /Add Section|Create Section/ }))
    expect(create).toHaveBeenLastCalledWith('Study', 'Study', '✨')
  })
})

describe('admin UI', () => {
  it('rejects invalid login, authenticates via header only, and stays logged in on transient refresh 500', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 401, text: async () => '{"error":"Invalid PIN"}' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify(adminData) })
      .mockResolvedValueOnce({ ok: false, status: 500, text: async () => '{"error":"Redis down"}' })
      .mockResolvedValueOnce({ ok: false, status: 401, text: async () => '{"error":"Unauthorized"}' })
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDashboard onBack={vi.fn()} />)
    const input = screen.getByPlaceholderText('Enter your PIN')
    expect(screen.getByRole('button', { name: /Unlock Dashboard/ })).toBeDisabled()
    await userEvent.type(input, '1234')
    await userEvent.click(screen.getByRole('button', { name: /Unlock Dashboard/ }))
    expect(await screen.findByText('Invalid PIN')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Unlock Dashboard/ }))
    await waitFor(() => expect(localStorage.getItem('maamulat_admin_pin')).toBe('1234'))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin', { headers: { 'x-admin-pin': '1234' }, cache: 'no-store' })

    // A transient 500 during refresh should NOT kick the user back to the login screen
    await userEvent.click(screen.getByTitle('Refresh module stats'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(screen.queryByPlaceholderText('Enter your PIN')).not.toBeInTheDocument()

    // A 401 on refresh logs out and clears cached PINs
    await userEvent.click(screen.getByTitle('Refresh module stats'))
    expect(await screen.findByPlaceholderText('Enter your PIN')).toBeInTheDocument()
    expect(localStorage.getItem('maamulat_admin_pin')).toBeNull()
    expect(sessionStorage.getItem('maamulat_admin_pin')).toBeNull()
  })
  it('does not persist PIN to localStorage on refresh when Remember PIN is unchecked', async () => {
    localStorage.clear()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(adminData) })
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDashboard onBack={vi.fn()} />)
    await userEvent.click(screen.getByLabelText(/Remember PIN on this browser/i))
    await userEvent.type(screen.getByPlaceholderText('Enter your PIN'), '1234')
    await userEvent.click(screen.getByRole('button', { name: /Unlock Dashboard/ }))
    await waitFor(() => expect(sessionStorage.getItem('maamulat_admin_pin')).toBe('1234'))
    expect(localStorage.getItem('maamulat_admin_pin')).toBeNull()
    await userEvent.click(screen.getByTitle('Refresh module stats'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(localStorage.getItem('maamulat_admin_pin')).toBeNull()
  })
  it('renders storage and security diagnostics', () => {
    const { rerender } = render(<DatabaseModule adminData={adminData} onRefresh={vi.fn()} loading={false} />)
    expect(screen.getByText('Upstash Redis Cloud Storage')).toBeInTheDocument()
    rerender(<SystemModule adminData={adminData} />)
    expect(screen.getByText('Environment & Security Status')).toBeInTheDocument()
  })
  it('switches notification management tabs', async () => {
    render(<NotificationsModule adminData={adminData} pin="1234" onRefresh={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /Reminders/ }))
    expect(screen.getByText('Reminder')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Schedule & Logs/ }))
    expect(screen.getByText('Daily Automated Cron (cron-job.org)')).toBeInTheDocument()
  })
})
