import { beforeEach, describe, expect, it } from 'vitest'
import { createProject } from '../../core/factories'
import { moveFrame } from '../../core/geometry'
import * as cmd from '../../core/commands'
import { addFrameAction, addPageAction, deletePageAction, goToPage, openProjectInEditor, redoAction, undoAction } from './actions'
import { resetEditorStore, useEditorStore } from './editorStore'
import { beginGesture, canRedo, canUndo, endGesture, getProject, loadProjectIntoStore, updateGesture, useProjectStore } from './projectStore'

const pastCount = () => useProjectStore.temporal.getState().pastStates.length

beforeEach(() => {
  resetEditorStore()
  const p = createProject()
  loadProjectIntoStore(p)
  openProjectInEditor(p)
})

describe('project store history', () => {
  it('starts with empty history after load', () => {
    expect(canUndo()).toBe(false)
    expect(canRedo()).toBe(false)
  })

  it('a frame drag is exactly one undo step', () => {
    addFrameAction()
    const pageId = useEditorStore.getState().currentPageId!
    const frameId = useEditorStore.getState().selectedFrameId!
    const before = getProject()
    const start = before.pages[0].frames[0]
    expect(pastCount()).toBe(1)

    beginGesture()
    for (let i = 1; i <= 20; i++) updateGesture(cmd.updateFrame(before, pageId, moveFrame(start, i * 5, i * 3)))
    endGesture(pageId)

    expect(pastCount()).toBe(2)
    expect(getProject().pages[0].frames[0].bounds.x).toBe(start.bounds.x + 100)
    undoAction()
    expect(getProject().pages[0].frames[0].bounds).toEqual(start.bounds)
    expect(getProject().pages[0].frames[0].id).toBe(frameId)
    redoAction()
    expect(getProject().pages[0].frames[0].bounds.x).toBe(start.bounds.x + 100)
  })

  it('a gesture without movement records nothing', () => {
    addFrameAction()
    beginGesture()
    endGesture(null)
    expect(pastCount()).toBe(1)
  })

  it('undo of a deleted page restores it in place and navigates to it', () => {
    addPageAction('spread')
    addPageAction('single')
    const ids = getProject().pages.map((p) => p.id)
    expect(ids).toHaveLength(3)
    deletePageAction(ids[1])
    expect(getProject().pages.map((p) => p.id)).toEqual([ids[0], ids[2]])
    goToPage(ids[0])
    undoAction()
    expect(getProject().pages.map((p) => p.id)).toEqual(ids)
    expect(useEditorStore.getState().currentPageId).toBe(ids[1])
  })

  it('undo of a change on another page navigates there', () => {
    const first = getProject().pages[0].id
    addFrameAction() // on page 1
    addPageAction('single')
    const second = useEditorStore.getState().currentPageId
    expect(second).not.toBe(first)
    undoAction() // removes page 2 → back on page 1
    expect(useEditorStore.getState().currentPageId).toBe(first)
    redoAction()
    undoAction()
    undoAction() // removes the frame on page 1
    expect(useEditorStore.getState().currentPageId).toBe(first)
    expect(getProject().pages[0].frames).toHaveLength(0)
  })
})
