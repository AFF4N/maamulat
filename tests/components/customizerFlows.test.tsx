import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskCustomizerScreen } from '../../src/components/TaskCustomizerScreen'
import { MenuDrawer } from '../../src/components/MenuDrawer'
import { DEFAULT_CATEGORIES, DEFAULT_TASKS } from '../../src/utils/defaultTasks'
import { category, state, task } from '../fixtures'

afterEach(() => vi.unstubAllGlobals())

describe('customizer flows', () => {
  it('creates a countable task and saves its calculated reward', async () => {
    const save = vi.fn()
    render(<TaskCustomizerScreen initialCategories={[category()]} initialTasks={[]}
      onSave={save} onResetToDefault={vi.fn()} onBackToHome={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /Add Custom Task to/ }))
    await userEvent.type(screen.getByPlaceholderText('Task Name (English)'), 'Reading')
    await userEvent.type(screen.getByPlaceholderText('ٹاسک کا نام (اردو)'), 'مطالعہ')
    await userEvent.click(screen.getByTitle('Enable repetition count (×) for this task'))
    const count = screen.getByTitle('Target repetition count')
    fireEvent.change(count, { target: { value: '12' } })
    await userEvent.click(screen.getByRole('button', { name: 'Add Task' }))
    await userEvent.click(screen.getAllByRole('button', { name: /Save Changes/ })[0])
    expect(save).toHaveBeenCalledWith(expect.any(Array), [expect.objectContaining({
      englishTitle: 'Reading', urduTitle: 'مطالعہ', category: 'salah',
      baseHasanat: 10, targetCount: 12, hasanat: 120, completed: false,
    })])
  })
  it('reorders sections and saves the new order', async () => {
    const save = vi.fn()
    render(<TaskCustomizerScreen initialCategories={[category(), category({ id: 'study', english: 'Study' })]}
      initialTasks={[task()]} onSave={save} onResetToDefault={vi.fn()} onBackToHome={vi.fn()} />)
    expect(screen.getAllByTitle('Move section up')[0]).toBeDisabled()
    await userEvent.click(screen.getAllByTitle('Move section down')[0])
    await userEvent.click(screen.getAllByRole('button', { name: /Save Changes/ })[0])
    expect(save.mock.calls[0][0].map((c: { id: string }) => c.id)).toEqual(['study', 'salah'])
  })
  it('requires confirmation before resetting defaults', async () => {
    const reset = vi.fn(), back = vi.fn()
    render(<TaskCustomizerScreen initialCategories={[category()]} initialTasks={[task()]}
      onSave={vi.fn()} onResetToDefault={reset} onBackToHome={back} />)
    await userEvent.click(screen.getByTitle('Reset all tasks and sections to original defaults'))
    expect(screen.getByRole('dialog', { name: 'Confirm Reset' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Cancel/ }))
    expect(reset).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTitle('Reset all tasks and sections to original defaults'))
    await userEvent.click(screen.getByRole('button', { name: /Yes|Reset to Defaults|Confirm Reset/ }))
    expect(reset).toHaveBeenCalledOnce()
    expect(back).toHaveBeenCalledOnce()
  })
  it('offers one-click restore in Add New Section only for deleted default sections', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const save = vi.fn()
    const customCat = category({ id: 'cat_custom', english: 'My Custom', urdu: 'ذاتی' })
    const initialTasks = DEFAULT_TASKS.map(t =>
      t.id === 'fajr_jamaat' ? { ...t, completed: true, completedAt: '2026-06-02T05:00:00Z' } : t
    )
    render(
      <TaskCustomizerScreen
        initialCategories={[...DEFAULT_CATEGORIES, customCat]}
        initialTasks={initialTasks}
        onSave={save}
        onResetToDefault={vi.fn()}
        onBackToHome={vi.fn()}
      />
    )
    // Nothing to restore while all default sections are present
    expect(screen.queryByText(/Restore Default Sections/)).not.toBeInTheDocument()

    // Delete 5 Daily Prayers (first default) and the custom section (last)
    const deleteButtons = screen.getAllByTitle('Delete Section')
    await userEvent.click(deleteButtons[0])
    const remainingDeleteButtons = screen.getAllByTitle('Delete Section')
    await userEvent.click(remainingDeleteButtons[remainingDeleteButtons.length - 1])

    // Only the default section appears for one-click restore, not the deleted custom section
    expect(screen.getByText(/Restore Default Sections/)).toBeInTheDocument()
    const restoreBtn = screen.getByRole('button', { name: /5 Daily Prayers/ })
    expect(screen.queryByRole('button', { name: /My Custom/ })).not.toBeInTheDocument()

    // One click restores it back at index 0 with its 5 default prayers and preserves Fajr completion
    await userEvent.click(restoreBtn)
    expect(screen.queryByText(/Restore Default Sections/)).not.toBeInTheDocument()

    await userEvent.click(screen.getAllByRole('button', { name: /Save Changes/ })[0])
    const [savedCategories, savedTasks] = save.mock.calls[0]
    expect(savedCategories[0].id).toBe('salah')
    const restoredSalahTasks = savedTasks.filter((t: { category: string }) => t.category === 'salah')
    expect(restoredSalahTasks).toHaveLength(5)
    expect(restoredSalahTasks.find((t: { id: string }) => t.id === 'fajr_jamaat')).toMatchObject({
      completed: true,
      completedAt: '2026-06-02T05:00:00Z',
    })
  })
  it('customizes default Sleep & Wake times and supports removing and restoring the section', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const save = vi.fn()
    render(
      <TaskCustomizerScreen
        initialCategories={DEFAULT_CATEGORIES}
        initialTasks={DEFAULT_TASKS}
        initialSleepWake={{ enabled: true, defaultSleepTime: '09:00 PM', defaultWakeTime: '03:00 AM' }}
        onSave={save}
        onResetToDefault={vi.fn()}
        onBackToHome={vi.fn()}
      />
    )
    // Remove Sleep & Wake section -> appears under Restore Default Sections
    await userEvent.click(screen.getByRole('button', { name: 'Remove Sleep & Wake Section' }))
    const restoreBtn = screen.getByRole('button', { name: /Sleep & Wake Schedule/ })
    await userEvent.click(restoreBtn)

    // Pick custom default times (10:30 PM & 04:30 AM) and save
    await userEvent.click(screen.getByRole('button', { name: '10:30 PM' }))
    await userEvent.click(screen.getByRole('button', { name: '04:30 AM' }))
    await userEvent.click(screen.getAllByRole('button', { name: /Save Changes/ })[0])
    expect(save).toHaveBeenCalledWith(
      expect.any(Array),
      expect.any(Array),
      { enabled: true, defaultSleepTime: '10:30 PM', defaultWakeTime: '04:30 AM' }
    )
  })
})

describe('settings actions', () => {
  it('updates calendar adjustment and streak sync and closes on Escape', async () => {
    const close = vi.fn(), adjustment = vi.fn(), sync = vi.fn()
    render(<MenuDrawer isOpen onClose={close} onNavigateToCustomize={vi.fn()} isDark={false}
      onToggleTheme={vi.fn()} goalDay={1} goalMaxDays={40} onOpenEditGoal={vi.fn()}
      state={state({ hijriAdjustment: 2 })} onUpdateHijriAdjustment={adjustment}
      onUpdateSyncGoalWithStreak={sync} />)
    await userEvent.click(screen.getByLabelText('Increase Hijri date by 1 day'))
    expect(adjustment).toHaveBeenCalledWith(3)
    await userEvent.click(screen.getByLabelText('Sync spiritual goal with daily streak'))
    expect(sync).toHaveBeenCalledWith(true)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(close).toHaveBeenCalledOnce()
  })
  it('restores a valid uploaded backup after confirmation', async () => {
    const restore = vi.fn()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MenuDrawer isOpen onClose={vi.fn()} onNavigateToCustomize={vi.fn()} isDark={false}
      onToggleTheme={vi.fn()} goalDay={1} goalMaxDays={40} onOpenEditGoal={vi.fn()} onRestoreBackup={restore} />)
    const backup = state()
    const file = new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' })
    fireEvent.change(screen.getByLabelText('Upload backup JSON file'), { target: { files: [file] } })
    await waitFor(() => expect(restore).toHaveBeenCalledWith(backup))
    expect(window.confirm).toHaveBeenCalledOnce()
  })
  it('requires confirmation before resetting today', async () => {
    const reset = vi.fn(), close = vi.fn()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<MenuDrawer isOpen onClose={close} onNavigateToCustomize={vi.fn()} isDark={false}
      onToggleTheme={vi.fn()} goalDay={1} goalMaxDays={40} onOpenEditGoal={vi.fn()} onResetToday={reset} />)
    await userEvent.click(screen.getByText("Reset Today's Checks"))
    expect(reset).not.toHaveBeenCalled()
    await userEvent.click(screen.getByText("Reset Today's Checks"))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(reset).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })
})
