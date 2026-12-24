import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskCustomizerScreen } from '../../src/components/TaskCustomizerScreen'
import { MenuDrawer } from '../../src/components/MenuDrawer'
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
