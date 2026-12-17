import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('./api', () => ({ api }))

import { FULL_PAGE_SIZE, fetchAllPages } from './pagination'

describe('fetchAllPages', () => {
  beforeEach(() => api.get.mockReset())

  it('suit `next` et réunit toutes les pages', async () => {
    api.get
      .mockResolvedValueOnce({ count: 3, next: '/api/x/?page=2', previous: null, results: [1, 2] })
      .mockResolvedValueOnce({ count: 3, next: null, previous: '/api/x/', results: [3] })
    await expect(fetchAllPages<number>('/api/x/', { region: 'dakar' })).resolves.toEqual([1, 2, 3])
    expect(api.get).toHaveBeenNthCalledWith(1, '/api/x/', { region: 'dakar', page_size: FULL_PAGE_SIZE }, undefined)
    expect(api.get).toHaveBeenNthCalledWith(
      2,
      '/api/x/',
      { region: 'dakar', page_size: FULL_PAGE_SIZE, page: 2 },
      undefined
    )
  })

  it('s’arrête à maxPages', async () => {
    api.get.mockResolvedValue({ count: 99, next: '/suite', previous: null, results: ['a'] })
    await expect(fetchAllPages('/api/x/', {}, { maxPages: 3 })).resolves.toEqual(['a', 'a', 'a'])
    expect(api.get).toHaveBeenCalledTimes(3)
  })

  it('accepte une réponse non paginée ou vide', async () => {
    api.get.mockResolvedValueOnce(['x', 'y'])
    await expect(fetchAllPages('/api/x/')).resolves.toEqual(['x', 'y'])
    api.get.mockResolvedValueOnce(undefined)
    await expect(fetchAllPages('/api/x/')).resolves.toEqual([])
  })
})
