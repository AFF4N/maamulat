import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { Toaster } from '../../src/components/ui/sonner'
import { BroadcastTab } from '../../src/components/admin/modules/notifications/BroadcastTab'
import { RemindersTab } from '../../src/components/admin/modules/notifications/RemindersTab'

const reminders = [
  { id: 'a', title: 'First', body: 'First body', isDefault: true },
  { id: 'b', title: 'Second', body: 'Second body', url: '/second' },
]
const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, text: async () => '{"sentCount":2,"failedCount":0,"prunedCount":1}' })
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(window, 'alert').mockImplementation(() => {})
})
afterEach(() => { toast.dismiss(); vi.unstubAllGlobals() })
function lastBody() {
  return JSON.parse(fetchMock.mock.calls.at(-1)![1].body)
}
function lastHeaders() {
  return fetchMock.mock.calls.at(-1)![1].headers
}

describe('broadcast controls', () => {
  it('confirms and sends a message, clears the body, and shows a toast', async () => {
    const refresh = vi.fn()
    render(
      <>
        <BroadcastTab adminData={null} pin="1234" onRefresh={refresh} />
        <Toaster />
      </>
    )
    const body = screen.getByPlaceholderText(/Type your message here/)
    const send = screen.getByRole('button', { name: /Broadcast to All/ })
    expect(send).toBeDisabled()
    await userEvent.type(body, 'Daily reminder')
    await userEvent.click(send)
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastHeaders()).toMatchObject({ 'x-admin-pin': '1234' })
    expect(lastBody()).toMatchObject({ action: 'broadcast', body: 'Daily reminder' })
    expect(lastBody()).not.toHaveProperty('pin')
    expect(body).toHaveValue('')
    expect(await screen.findByText('Broadcast sent')).toBeInTheDocument()
    expect(screen.getByText(/Delivered to 2 device/)).toBeInTheDocument()
  })
  it('does not send when confirmation is cancelled', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    render(<BroadcastTab adminData={null} pin="1234" onRefresh={vi.fn()} />)
    await userEvent.type(screen.getByPlaceholderText(/Type your message here/), 'Hello')
    await userEvent.click(screen.getByRole('button', { name: /Broadcast to All/ }))
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('shows backend and network errors as toasts', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, text: async () => '{"error":"Denied"}' })
      .mockRejectedValueOnce(new Error('offline'))
    render(
      <>
        <BroadcastTab adminData={null} pin="1234" onRefresh={vi.fn()} />
        <Toaster />
      </>
    )
    await userEvent.type(screen.getByPlaceholderText(/Type your message here/), 'Hello')
    const send = screen.getByRole('button', { name: /Broadcast to All/ })
    await userEvent.click(send)
    expect(await screen.findByText('Denied')).toBeInTheDocument()
    await userEvent.click(send)
    expect(await screen.findByText('offline')).toBeInTheDocument()
  })
})

describe('reminder management', () => {
  it('adds a trimmed reminder with schedule settings and updates UI immediately', async () => {
    const refresh = vi.fn()
    const onRemindersUpdated = vi.fn()
    const updatedList = [...reminders, { id: 'c', title: 'New', body: 'Text', scheduleEnabled: true, scheduleTimePkt: '21:00' }]
    fetchMock.mockResolvedValueOnce({ ok: true, text: async () => JSON.stringify({ success: true, reminders: updatedList }) })
    render(
      <>
        <RemindersTab remindersList={reminders} subscriberCount={2} pin="1234" onRefresh={refresh} onRemindersUpdated={onRemindersUpdated} />
        <Toaster />
      </>
    )
    const add = screen.getByRole('button', { name: 'Add to Cloud Rotation' })
    expect(add).toBeDisabled()
    await userEvent.type(screen.getByPlaceholderText(/Title \(e.g./), ' New ')
    await userEvent.type(screen.getByPlaceholderText(/Body \(Dua/), ' Text ')
    await userEvent.click(screen.getByLabelText('Auto-schedule this reminder'))
    await userEvent.click(add)
    await waitFor(() => expect(onRemindersUpdated).toHaveBeenCalledWith(updatedList))
    expect(refresh).not.toHaveBeenCalled()
    expect(await screen.findByText('Reminder added')).toBeInTheDocument()
    expect(lastBody()).toMatchObject({
      action: 'add-reminder',
      reminder: { title: 'New', body: 'Text', scheduleEnabled: true, scheduleTimePkt: '21:00' },
    })
    expect(add).toBeDisabled()
  })
  it('disables other reminder mutations while a toggle request is in flight', async () => {
    let resolveFetch!: (val: any) => void
    fetchMock.mockImplementationOnce(() => new Promise((r) => { resolveFetch = r }))
    const onRemindersUpdated = vi.fn()
    render(
      <RemindersTab
        remindersList={reminders}
        subscriberCount={2}
        pin="1234"
        onRefresh={vi.fn()}
        onRemindersUpdated={onRemindersUpdated}
      />
    )
    const toggles = screen.getAllByTitle('Click to enable automatic schedule')
    await userEvent.click(toggles[0])
    expect(toggles[1]).toBeDisabled()
    resolveFetch({ ok: true, text: async () => JSON.stringify({ success: true, reminders }) })
    await waitFor(() => expect(toggles[1]).not.toBeDisabled())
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
  it('deletes and sends a reminder', async () => {
    const refresh = vi.fn()
    render(<RemindersTab remindersList={reminders} subscriberCount={2} pin="1234" onRefresh={refresh} />)
    expect(screen.queryByRole('button', { name: 'Set as Default' })).not.toBeInTheDocument()
    await userEvent.click(screen.getAllByTitle('Delete reminder')[1])
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(lastBody()).toMatchObject({ action: 'delete-reminder', id: 'b' })
    await userEvent.click(screen.getAllByRole('button', { name: 'Send Now' })[0])
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
    expect(lastBody()).toMatchObject({ action: 'broadcast', title: 'First', body: 'First body' })
  })
  it('protects the final reminder with an error toast and hides the legacy reset button', async () => {
    render(
      <>
        <RemindersTab remindersList={[reminders[0]]} subscriberCount={0} pin="1234" onRefresh={vi.fn()} />
        <Toaster />
      </>
    )
    await userEvent.click(screen.getByTitle('Delete reminder'))
    expect(await screen.findByText('Cannot delete last reminder')).toBeInTheDocument()
    expect(screen.getByText(/at least one reminder/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset to Defaults' })).not.toBeInTheDocument()
  })
})

describe('admin navigation and scheduled delivery', () => {
  it('triggers the scheduled reminder and reports delivery counts via toast', async () => {
    const { NotificationsModule } = await import('../../src/components/admin/modules/NotificationsModule')
    const refresh = vi.fn()
    render(
      <>
        <NotificationsModule adminData={null} pin="1234" onRefresh={refresh} />
        <Toaster />
      </>
    )
    await userEvent.click(screen.getByRole('button', { name: /Trigger Scheduled Reminder Now/ }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(lastHeaders()).toMatchObject({ 'x-admin-pin': '1234' })
    expect(lastBody()).toEqual({ action: 'trigger-cron' })
    expect(await screen.findByText(/Delivered to 2 device/)).toBeInTheDocument()
  })
  it('switches modules, refreshes storage and locks the portal', async () => {
    const { AdminDashboard } = await import('../../src/components/admin/AdminDashboard')
    const data = {
      env: { redisConfigured: true, vapidConfigured: true, cronSecretConfigured: true, customPinSet: true },
      subscriberCount: 0, subscribersSample: [], isUsingCustomReminders: true,
      reminders: [], lastCronLog: null, lastBroadcastLog: null,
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
