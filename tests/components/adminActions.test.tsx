import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BroadcastTab } from '../../src/components/admin/modules/notifications/BroadcastTab'
import { RemindersTab } from '../../src/components/admin/modules/notifications/RemindersTab'

const reminders = [
  { id: 'a', title: 'First', body: 'First body', isDefault: true },
  { id: 'b', title: 'Second', body: 'Second body', url: '/second' },
]
const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockResolvedValue({ ok: true, text: async () => '{"sentCount":2,"failedCount":0,"prunedCount":1}' })
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(window, 'alert').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals() })
function lastBody() {
  return JSON.parse(fetchMock.mock.calls.at(-1)![1].body)
}

describe('broadcast controls', () => {
  it('confirms and sends a message, then clears the body', async () => {
    const refresh = vi.fn()
    render(<BroadcastTab adminData={null} pin="1234" onRefresh={refresh} />)
    const body = screen.getByPlaceholderText(/Type your message here/)
    const send = screen.getByRole('button', { name: /Broadcast to All/ })
    expect(send).toBeDisabled()
    await userEvent.type(body, 'Daily reminder')
    await userEvent.click(send)
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastBody()).toMatchObject({ action: 'broadcast', pin: '1234', body: 'Daily reminder' })
    expect(body).toHaveValue('')
    expect(screen.getByText(/Sent to 2 device/)).toBeInTheDocument()
  })
  it('does not send when confirmation is cancelled', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    render(<BroadcastTab adminData={null} pin="1234" onRefresh={vi.fn()} />)
    await userEvent.type(screen.getByPlaceholderText(/Type your message here/), 'Hello')
    await userEvent.click(screen.getByRole('button', { name: /Broadcast to All/ }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('shows backend and network errors', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, text: async () => '{"error":"Denied"}' })
      .mockRejectedValueOnce(new Error('offline'))
    render(<BroadcastTab adminData={null} pin="1234" onRefresh={vi.fn()} />)
    await userEvent.type(screen.getByPlaceholderText(/Type your message here/), 'Hello')
    const send = screen.getByRole('button', { name: /Broadcast to All/ })
    await userEvent.click(send)
    expect(await screen.findByText(/Error: Denied/)).toBeInTheDocument()
    await userEvent.click(send)
    expect(await screen.findByText(/Network Error: offline/)).toBeInTheDocument()
  })
})

describe('reminder management', () => {
  it('adds a trimmed reminder with schedule settings and refreshes', async () => {
    const refresh = vi.fn()
    render(<RemindersTab remindersList={reminders} subscriberCount={2} pin="1234" onRefresh={refresh} />)
    const add = screen.getByRole('button', { name: 'Add to Cloud Rotation' })
    expect(add).toBeDisabled()
    await userEvent.type(screen.getByPlaceholderText(/Title \(e.g./), ' New ')
    await userEvent.type(screen.getByPlaceholderText(/Body \(Dua/), ' Text ')
    await userEvent.click(screen.getByLabelText('Auto-schedule this reminder'))
    await userEvent.click(add)
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastBody()).toMatchObject({
      action: 'add-reminder',
      reminder: { title: 'New', body: 'Text', scheduleEnabled: true, scheduleTimePkt: '21:00' },
    })
    expect(add).toBeDisabled()
  })
  it('toggles a reminder auto-schedule directly from the card', async () => {
    const refresh = vi.fn()
    render(<RemindersTab remindersList={reminders} subscriberCount={2} pin="1234" onRefresh={refresh} />)
    await userEvent.click(screen.getAllByTitle('Click to enable automatic schedule')[0])
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastBody()).toMatchObject({
      action: 'update-reminder',
      index: 0,
      reminder: { id: 'a', scheduleEnabled: true },
    })
  })
  it('edits and saves an existing reminder', async () => {
    const refresh = vi.fn()
    render(<RemindersTab remindersList={reminders} subscriberCount={2} pin="1234" onRefresh={refresh} />)
    await userEvent.click(screen.getAllByTitle('Edit this reminder')[0])
    const input = screen.getByDisplayValue('First')
    await userEvent.clear(input)
    await userEvent.type(input, 'Edited')
    await userEvent.click(screen.getByRole('button', { name: 'Save to Cloud' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastBody()).toMatchObject({ action: 'update-reminder', index: 0, reminder: { id: 'a', title: 'Edited' } })
    expect(screen.queryByText('Edit Reminder #1')).not.toBeInTheDocument()
  })
  it('sets a default, deletes and sends a reminder', async () => {
    const refresh = vi.fn()
    render(<RemindersTab remindersList={reminders} subscriberCount={2} pin="1234" onRefresh={refresh} />)
    await userEvent.click(screen.getByRole('button', { name: 'Set as Default' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(lastBody()).toMatchObject({ action: 'set-default-reminder', id: 'b' })
    await userEvent.click(screen.getAllByTitle('Delete reminder')[1])
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
    expect(lastBody()).toMatchObject({ action: 'delete-reminder', id: 'b' })
    await userEvent.click(screen.getAllByRole('button', { name: 'Send Now' })[0])
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(3))
    expect(lastBody()).toMatchObject({ action: 'broadcast', title: 'First', body: 'First body' })
  })
  it('protects the final reminder and respects reset cancellation', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    render(<RemindersTab remindersList={[reminders[0]]} subscriberCount={0} pin="1234" onRefresh={vi.fn()} />)
    await userEvent.click(screen.getByTitle('Delete reminder'))
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('at least one'))
    await userEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('admin navigation and scheduled delivery', () => {
  it('triggers the scheduled reminder and reports delivery counts', async () => {
    const { NotificationsModule } = await import('../../src/components/admin/modules/NotificationsModule')
    const refresh = vi.fn()
    render(<NotificationsModule adminData={null} pin="1234" onRefresh={refresh} />)
    await userEvent.click(screen.getByRole('button', { name: /Trigger Today’s Reminder Now/ }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastBody()).toEqual({ action: 'trigger-cron', pin: '1234' })
    expect(screen.getByText(/Delivered to 2 device/)).toBeInTheDocument()
  })
  it('switches modules, refreshes storage and locks the portal', async () => {
    const { AdminDashboard } = await import('../../src/components/admin/AdminDashboard')
    const data = {
      env: { redisConfigured: true, vapidConfigured: true, cronSecretConfigured: true, customPinSet: true },
      subscriberCount: 0, subscribersSample: [], isUsingCustomReminders: true,
      reminders: [], lastCronLog: null, lastBroadcastLog: null,
      scheduleConfig: { timePkt: '9:00 PM', cronExpression: '0 16 * * *', enabled: true },
    }
    fetchMock.mockResolvedValue({ ok: true, text: async () => JSON.stringify(data) })
    render(<AdminDashboard onBack={vi.fn()} />)
    await userEvent.type(screen.getByPlaceholderText('Enter your PIN'), '1234')
    await userEvent.click(screen.getByRole('button', { name: /Unlock Dashboard/ }))
    await userEvent.click(await screen.findByRole('button', { name: /Database & Redis/ }))
    expect(screen.getByText('Upstash Redis Cloud Storage')).toBeInTheDocument()
    await userEvent.click(screen.getByTitle('Refresh database stats'))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByRole('button', { name: /System & Security/ }))
    expect(screen.getByText('Environment & Security Status')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Lock Admin Portal' }))
    expect(screen.getByPlaceholderText('Enter your PIN')).toBeInTheDocument()
    expect(localStorage.getItem('maamulat_admin_pin')).toBeNull()
    expect(sessionStorage.getItem('maamulat_admin_pin')).toBeNull()
  })
})
