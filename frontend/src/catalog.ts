import { createContext, useContext } from 'react'
import type { ChapterCard } from './api'
import { useRequest } from './shared'

export const CatalogContext = createContext<ReturnType<typeof useRequest<ChapterCard[]>>>({
  value: undefined, error: undefined, retry: () => {},
})
export const useCatalog = () => useContext(CatalogContext)
