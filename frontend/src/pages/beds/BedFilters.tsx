import React from 'react'
import { Search } from 'lucide-react'
import { Input, Select } from '@/components/ui/Input'
import { BED_CATEGORIES } from '@/lib/constants'

interface BedFiltersProps {
  search: string
  onSearchChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
}

/** Recherche et filtre par service de « Trouver un lit ». */
export const BedFilters: React.FC<BedFiltersProps> = ({
  search,
  onSearchChange,
  category,
  onCategoryChange,
}) => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <div className="relative">
      <Input
        label="Recherche"
        type="search"
        placeholder="Hôpital, ville, service…"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        className="pl-7"
      />
      <Search className="pointer-events-none absolute bottom-2.5 left-2.5 h-3.5 w-3.5 text-subtle" aria-hidden="true" />
    </div>
    <Select label="Service" value={category} onChange={(e) => onCategoryChange(e.target.value)}>
      <option value="">Tous</option>
      {BED_CATEGORIES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
          {c.vital ? ' — vital' : ''}
        </option>
      ))}
    </Select>
  </div>
)
